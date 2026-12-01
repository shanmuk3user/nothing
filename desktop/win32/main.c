/* ============================================================================
 * main.c — entry point shared by nullbox.exe (app) and nullbox-setup.exe.
 *
 * nullbox.exe
 *   (no args)                → the launcher window
 *   /screensaver | /s | /p   → start directly in a fullscreen screensaver
 *   /portable                → keep settings next to the executable
 *   /uninstall               → confirm and remove the installed app
 *   <url>                    → open the bundled app at that hash route
 *
 * nullbox-setup.exe
 *   (no args)                → the installer window
 *   /S or /silent            → install with the defaults, no questions
 *   /app                     → behave like the app (used after install)
 * ========================================================================== */
#include "nb.h"
#include <shellapi.h>
#include <stdio.h>
#include <string.h>
#include <wchar.h>

#ifndef NB_IS_SETUP
#define NB_IS_SETUP 0
#endif

static int contains_ci(const wchar_t *haystack, const wchar_t *needle) {
  if (!haystack || !needle) return 0;
  size_t n = wcslen(needle);
  for (const wchar_t *p = haystack; *p; p++) {
    size_t i = 0;
    while (i < n) {
      wchar_t a = p[i];
      wchar_t b = needle[i];
      if (a >= L'A' && a <= L'Z') a = (wchar_t)(a + 32);
      if (b >= L'A' && b <= L'Z') b = (wchar_t)(b + 32);
      if (a != b) break;
      i++;
    }
    if (i == n) return 1;
  }
  return 0;
}

static void remove_installation(void) {
  wchar_t question[1024];
  char *install = nb_install_dir();
  wchar_t *wide_install = NULL;
  nb_utf8_to_wide(install ? install : "", -1, &wide_install);
  wsprintfW(question,
            L"Uninstall nullbox:os?\n\nThis removes:\n"
            L"  •  %ls\n"
            L"  •  Desktop and Start menu shortcuts\n"
            L"  •  The 'start with Windows' entry\n\n"
            L"Settings in %%APPDATA%%\\nullbox are kept so a reinstall remembers your preferences.",
            wide_install ? wide_install : L"(install folder)");
  if (MessageBoxW(NULL, question, L"Uninstall nullbox", MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2) != IDYES) {
    nb_free(wide_install);
    nb_free(install);
    return;
  }

  /* shortcuts */
  char path[1024];
  wchar_t wpath[1024];
  char *desktop = nb_desktop_dir();
  char *startmenu = nb_startmenu_dir();
  if (desktop) {
    _snprintf(path, sizeof(path), "%s\\nullbox.lnk", desktop);
    nb_wide_stack(path, wpath, 1024);
    DeleteFileW(wpath);
  }
  if (startmenu) {
    _snprintf(path, sizeof(path), "%s\\nullbox.lnk", startmenu);
    nb_wide_stack(path, wpath, 1024);
    DeleteFileW(wpath);
    _snprintf(path, sizeof(path), "%s\\nullbox - screensaver.lnk", startmenu);
    nb_wide_stack(path, wpath, 1024);
    DeleteFileW(wpath);
  }
  nb_free(desktop);
  nb_free(startmenu);

  nb_set_autostart(0, "", "");
  nb_remove_uninstall_registration();
  nb_refresh_shell();

  MessageBoxW(NULL,
              L"nullbox has been removed.\n\nThanks for giving it a go — the whole thing is one HTML file, "
              L"so you can always save a portable copy and keep it in your pocket.",
              L"nullbox — uninstalled", MB_OK | MB_ICONINFORMATION);

  /* the running executable cannot delete itself, so hand that to a detached shell */
  if (install) {
    char command[2048];
    _snprintf(command, sizeof(command), "/c ping 127.0.0.1 -n 3 > nul & rmdir /s /q \"%s\"", install);
    nb_launch("cmd.exe", command, 0);
    nb_free(install);
  }
  nb_free(wide_install);
}

int WINAPI WinMain(HINSTANCE instance, HINSTANCE previous, LPSTR command_line, int show) {
  (void)previous;
  (void)command_line;
  (void)show;

  int argc = 0;
  LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc);

  int want_uninstall = 0, portable = 0, screensaver = 0, silent = 0, force_app = 0;
  const wchar_t *route = NULL;
  const wchar_t *selftest_dir = NULL;

  for (int i = 1; i < argc; i++) {
    const wchar_t *arg = argv[i];
    if (contains_ci(arg, L"uninstall")) want_uninstall = 1;
    else if (contains_ci(arg, L"portable")) portable = 1;
    else if (contains_ci(arg, L"silent")) silent = 1;
    else if (contains_ci(arg, L"app")) force_app = 1;
    else if (contains_ci(arg, L"screensaver") || !wcscmp(arg, L"/s") || !wcscmp(arg, L"/S") ||
             !wcscmp(arg, L"/p") || !wcscmp(arg, L"/P"))
      screensaver = 1;
    else if (arg[0] == L'#')
      route = arg;
    else if (contains_ci(arg, L"selftest") && i + 1 < argc)
      selftest_dir = argv[i + 1];
  }
  if (argv) LocalFree(argv);

  /* a quick self-check of the installer's file placement, useful in CI and on a
   * machine with no visual harness: `nullbox-setup.exe /selftest C:\temp\box` */
  if (selftest_dir) {
    int ok = nb_selftest(selftest_dir);
    MessageBoxW(NULL, ok ? L"selftest passed — resources extract, files write, links + registry work."
                         : L"selftest FAILED — see the exit code (1 = write, 2 = payload, 3 = registry).",
                L"nullbox selftest", MB_OK | (ok ? MB_ICONINFORMATION : MB_ICONERROR));
    return ok ? 0 : 1;
  }

  nb_prefs_init(portable);

  if (want_uninstall) {
    remove_installation();
    return 0;
  }

#if NB_IS_SETUP
  /* This binary is the setup program: it never hosts the app window itself,
   * it installs it. `/app` is kept for shortcut compatibility and just starts
   * whatever copy is already installed. */
  (void)screensaver;
  (void)route;
  if (force_app) {
    char exe[1024];
    char *dir = nb_install_dir();
    _snprintf(exe, sizeof(exe), "%s\\%ls", dir ? dir : ".", NB_EXE_NAME);
    nb_launch(exe, "", 0);
    nb_free(dir);
    return 0;
  }
  return nb_installer_run(instance, portable, silent);
#else
  (void)silent;
  (void)force_app;
  return nb_app_run(instance, portable, screensaver ? L"/screensaver" : route);
#endif
}
