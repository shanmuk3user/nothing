/* ============================================================================
 * nullbox://os — native Windows launcher
 * nb.h — shared declarations for the app, the installer and their helpers.
 *
 * The whole program is three small C files compiled with `zig cc` against the
 * mingw-w64 headers that ship with Zig, so the build needs no Windows SDK.
 * ========================================================================== */
#ifndef NB_H
#define NB_H

#define WIN32_LEAN_AND_MEAN
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0601
#endif
#include <windows.h>

/* ------------------------------------------------------------------ meta -- */
#define NB_PRODUCT L"nullbox"
#define NB_PRODUCT_FULL L"nullbox\\u00a0os"
#define NB_VERSION L"1.0.0"
#define NB_APP_KEY L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\nullbox"
#define NB_EXE_NAME L"nullbox.exe"
#define NB_APP_USERMODEL L"Nullbox.Os"

/* resource ids (see desktop/win32/nullbox.rc) */
#define NB_IDI_ICON 1
#define NB_RC_LOGOTXT 10
#define NB_RC_INDEX 11
#define NB_RC_ASSET 12
#define NB_RC_APPEXE 13
#define NB_RC_NOTES 14

/* menu + control ids */
#define IDM_INSTALL 1000
#define IDM_APP 1001
#define IDM_LAUNCH 1010
#define IDM_INSTALL_DESKTOP 1011
#define IDM_INSTALL_START 1012
#define IDM_UNINSTALL 1013
#define IDM_OPEN_NOTES 1014
#define IDM_OPEN_BROWSER 1015
#define IDM_EXIT 1016
#define IDM_HELP 1017
#define IDM_RELOAD 1018
#define IDM_AUTOSTART 1019
#define IDM_NEWTAB 1020
#define IDM_CLOSETAB 1021
#define IDM_ABOUT 1022
#define IDM_PORTABLE 1023
#define IDM_WEBSITE 1024
#define IDM_INSTALLDIR 1025
#define IDM_SCENE_BASE 1030
#define IDM_LAUNCH_MODULE 1040
#define IDM_RUN_SCENE 1041
#define IDM_COPY_WALL 1042
#define IDM_SAVE_PORTABLE 1043
#define IDM_DASHBOARD 1044
#define IDM_FULLSCREEN 1045
#define IDM_SHOW_HTML 1046
#define IDM_OPEN_FOLDER 1047
#define IDM_README 1048

#define IDC_TABS 2000
#define IDC_PREVIEW 2001
#define IDC_LOG 2002
#define IDC_STATUS 2003
#define IDC_INSTALL_BTN 2004
#define IDC_LAUNCH_BTN 2005
#define IDC_OPT_DESKTOP 2006
#define IDC_OPT_START 2007
#define IDC_OPT_AUTOSTART 2008
#define IDC_OPT_DIR 2009
#define IDC_PATH_LABEL 2010
#define IDC_PROGRESS 2011
#define IDC_OPT_SCREENSAVER 2012
#define IDC_OPT_BROWSER 2013

#define NB_CLASS_APP L"NullboxAppWindow"
#define NB_CLASS_INSTALLER L"NullboxInstallerWindow"
#define NB_CLASS_LAUNCHER L"NullboxLauncherWindow"
#define NB_CLASS_TABS L"NullboxTabBar"

#define NB_TIMER_ANIM 1

/* ------------------------------------------------------------------ util -- */
int nb_utf8_to_wide(const char *src, int len, wchar_t **out);
char *nb_wide_to_utf8(const wchar_t *src);
void nb_free(void *p);
void *nb_alloc(size_t bytes);
char *nb_strdup(const char *s);
char *nb_strndup(const char *s, size_t n);
int nb_streq(const char *a, const char *b);

/* ini-style preferences, stored next to the executable when portable, otherwise
 * under %APPDATA%\nullbox\settings.ini */
void nb_prefs_init(int portable);
char *nb_prefs_get(const char *key, const char *fallback);
void nb_prefs_set(const char *key, const char *value);
void nb_prefs_flush(void);

/* paths (all return freshly allocated UTF-8, caller frees) */
char *nb_exe_path(void);
char *nb_exe_dir(void);
char *nb_appdata_dir(void);
char *nb_install_dir(void);
char *nb_desktop_dir(void);
char *nb_startmenu_dir(void);
int nb_dir_exists(const char *utf8);
int nb_file_exists(const char *utf8);
int nb_write_file_utf8(const char *path, const char *data, size_t len);
int nb_make_dir_utf8(const char *path);
int nb_copy_file(const char *from, const char *to);
int nb_launch(const char *path, const char *args, int as_admin);
int nb_open_url(const char *url);
void nb_show_error(const wchar_t *title, const wchar_t *message);
void nb_show_info(const wchar_t *title, const wchar_t *message);

/* embedded resources */
void *nb_resource(DWORD id, DWORD *size, int utf8_len_out);
char *nb_resource_utf8(DWORD id);
int nb_extract_resource_to_file(DWORD id, const char *path);
void nb_extract_assets(const char *dest_dir);

/* Windows integration */
int nb_is_installed(void);
int nb_create_shortcut(const char *target, const char *link_path, const char *args, const char *description);
int nb_write_uninstall_registration(const char *install_dir);
int nb_remove_uninstall_registration(void);
int nb_set_autostart(int enabled, const char *exe_path, const char *args);
int nb_get_autostart(void);
int nb_open_folder(const char *utf8_path);
void nb_refresh_shell(void);

/* app / installer entry points */
int nb_app_run(_In_ HINSTANCE instance, int portable, const wchar_t *initial_url);
int nb_installer_run(_In_ HINSTANCE instance, int portable_hint, int silent);
int nb_selftest(const wchar_t *wide_dir);

/* wide helpers */
extern wchar_t *nb_wide_stack(const char *utf8, wchar_t *stack, int capacity);

#endif /* NB_H */
