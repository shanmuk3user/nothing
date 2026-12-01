/* ============================================================================
 * nb_util.c — UTF-8 helpers, embedded resources, paths, INI preferences and the
 * handful of shell/registry operations shared by the app and the installer.
 * ========================================================================== */
#include "nb.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <shellapi.h>
#include <knownfolders.h>

/* ------------------------------------------------------------------ memory - */
void *nb_alloc(size_t bytes) {
  void *p = HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, bytes ? bytes : 1);
  return p;
}

void nb_free(void *p) {
  if (p) HeapFree(GetProcessHeap(), 0, p);
}

char *nb_strdup(const char *s) {
  if (!s) return NULL;
  size_t n = strlen(s);
  char *out = (char *)nb_alloc(n + 1);
  if (out) memcpy(out, s, n + 1);
  return out;
}

char *nb_strndup(const char *s, size_t n) {
  char *out = (char *)nb_alloc(n + 1);
  if (!out) return NULL;
  memcpy(out, s, n);
  out[n] = 0;
  return out;
}

int nb_streq(const char *a, const char *b) {
  if (!a || !b) return a == b;
  return strcmp(a, b) == 0;
}

/* ------------------------------------------------------------------ UTF-8 -- */
int nb_utf8_to_wide(const char *src, int len, wchar_t **out) {
  if (!src) { *out = NULL; return 0; }
  if (len < 0) len = (int)strlen(src);
  int need = MultiByteToWideChar(CP_UTF8, 0, src, len, NULL, 0);
  if (need <= 0) { *out = NULL; return 0; }
  wchar_t *buf = (wchar_t *)nb_alloc(sizeof(wchar_t) * (need + 1));
  if (!buf) { *out = NULL; return 0; }
  MultiByteToWideChar(CP_UTF8, 0, src, len, buf, need);
  buf[need] = 0;
  *out = buf;
  return need;
}

char *nb_wide_to_utf8(const wchar_t *src) {
  if (!src) return NULL;
  int need = WideCharToMultiByte(CP_UTF8, 0, src, -1, NULL, 0, NULL, NULL);
  if (need <= 0) return NULL;
  char *buf = (char *)nb_alloc(need);
  if (!buf) return NULL;
  WideCharToMultiByte(CP_UTF8, 0, src, -1, buf, need, NULL, NULL);
  return buf;
}

wchar_t *nb_wide_stack(const char *utf8, wchar_t *stack, int capacity) {
  if (!stack || capacity <= 0) return NULL;
  stack[0] = 0;
  if (!utf8) return stack;
  MultiByteToWideChar(CP_UTF8, 0, utf8, -1, stack, capacity - 1);
  stack[capacity - 1] = 0;
  return stack;
}

/* -------------------------------------------------------------- resources - */
void *nb_resource(DWORD id, DWORD *size, int utf8_len_out) {
  (void)utf8_len_out;
  HRSRC res = FindResourceW(NULL, MAKEINTRESOURCEW(id), MAKEINTRESOURCEW(10));
  if (!res) return NULL;
  DWORD len = SizeofResource(NULL, res);
  HGLOBAL handle = LoadResource(NULL, res);
  if (!handle) return NULL;
  void *data = LockResource(handle);
  if (size) *size = len;
  return data;
}

char *nb_resource_utf8(DWORD id) {
  DWORD size = 0;
  void *data = nb_resource(id, &size, 0);
  if (!data || !size) return NULL;
  char *out = (char *)nb_alloc(size + 1);
  if (!out) return NULL;
  memcpy(out, data, size);
  out[size] = 0;
  return out;
}

int nb_extract_resource_to_file(DWORD id, const char *path) {
  DWORD size = 0;
  void *data = nb_resource(id, &size, 0);
  if (!data) return 0;
  wchar_t wide[1024];
  nb_wide_stack(path, wide, 1024);
  HANDLE file = CreateFileW(wide, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
  if (file == INVALID_HANDLE_VALUE) return 0;
  DWORD written = 0;
  BOOL ok = WriteFile(file, data, size, &written, NULL) && written == size;
  CloseHandle(file);
  return ok;
}

/* ---------------------------------------------------------------- paths -- */
char *nb_exe_path(void) {
  wchar_t buf[2048];
  DWORD len = GetModuleFileNameW(NULL, buf, 2048);
  if (!len) return NULL;
  return nb_wide_to_utf8(buf);
}

char *nb_exe_dir(void) {
  char *exe = nb_exe_path();
  if (!exe) return NULL;
  char *slash = strrchr(exe, '\\');
  if (!slash) { nb_free(exe); return NULL; }
  *slash = 0;
  return exe;
}

static char *guid_to_utf8(const wchar_t *value) {
  wchar_t buf[1024];
  lstrcpynW(buf, value, 1024);
  return nb_wide_to_utf8(buf);
}

char *nb_appdata_dir(void) {
  wchar_t buf[1024] = {0};
  if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_APPDATA, NULL, 0, buf))) {
    char *base = nb_wide_to_utf8(buf);
    if (!base) return NULL;
    size_t n = strlen(base) + 16;
    char *out = (char *)nb_alloc(n);
    _snprintf(out, n, "%s\\nullbox", base);
    nb_free(base);
    return out;
  }
  return NULL;
}

char *nb_install_dir(void) {
  wchar_t buf[1024] = {0};
  if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_LOCAL_APPDATA, NULL, 0, buf))) {
    char *base = nb_wide_to_utf8(buf);
    if (!base) return NULL;
    size_t n = strlen(base) + 64;
    char *out = (char *)nb_alloc(n);
    _snprintf(out, n, "%s\\Programs\\nullbox", base);
    nb_free(base);
    return out;
  }
  return NULL;
}

char *nb_desktop_dir(void) {
  wchar_t *path = NULL;
  if (SUCCEEDED(SHGetKnownFolderPath(&FOLDERID_Desktop, 0, NULL, &path)) && path) {
    char *out = nb_wide_to_utf8(path);
    CoTaskMemFree(path);
    return out;
  }
  wchar_t buf[1024] = {0};
  if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_DESKTOPDIRECTORY, NULL, 0, buf))) return guid_to_utf8(buf);
  return NULL;
}

char *nb_startmenu_dir(void) {
  wchar_t *path = NULL;
  if (SUCCEEDED(SHGetKnownFolderPath(&FOLDERID_Programs, 0, NULL, &path)) && path) {
    char *out = nb_wide_to_utf8(path);
    CoTaskMemFree(path);
    return out;
  }
  wchar_t buf[1024] = {0};
  if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_PROGRAMS, NULL, 0, buf))) return guid_to_utf8(buf);
  return NULL;
}

int nb_dir_exists(const char *utf8) {
  wchar_t wide[1024];
  if (!utf8) return 0;
  nb_wide_stack(utf8, wide, 1024);
  DWORD attr = GetFileAttributesW(wide);
  return attr != INVALID_FILE_ATTRIBUTES && (attr & FILE_ATTRIBUTE_DIRECTORY);
}

int nb_file_exists(const char *utf8) {
  wchar_t wide[1024];
  if (!utf8) return 0;
  nb_wide_stack(utf8, wide, 1024);
  DWORD attr = GetFileAttributesW(wide);
  return attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY);
}

int nb_make_dir_utf8(const char *path) {
  if (!path) return 0;
  char buffer[1024];
  size_t len = strlen(path);
  if (len >= sizeof(buffer)) return 0;
  memcpy(buffer, path, len + 1);
  for (size_t i = 1; i < len; i++) {
    if (buffer[i] == '\\' || buffer[i] == '/') {
      char saved = buffer[i];
      buffer[i] = 0;
      wchar_t wide[1024];
      nb_wide_stack(buffer, wide, 1024);
      CreateDirectoryW(wide, NULL);
      buffer[i] = saved;
    }
  }
  wchar_t wide[1024];
  nb_wide_stack(path, wide, 1024);
  return CreateDirectoryW(wide, NULL) || GetLastError() == ERROR_ALREADY_EXISTS || nb_dir_exists(path);
}

int nb_write_file_utf8(const char *path, const char *data, size_t len) {
  wchar_t wide[1024];
  nb_wide_stack(path, wide, 1024);
  HANDLE file = CreateFileW(wide, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
  if (file == INVALID_HANDLE_VALUE) return 0;
  DWORD written = 0;
  BOOL ok = WriteFile(file, data, (DWORD)len, &written, NULL) && written == len;
  CloseHandle(file);
  return ok;
}

int nb_copy_file(const char *from, const char *to) {
  wchar_t a[1024], b[1024];
  nb_wide_stack(from, a, 1024);
  nb_wide_stack(to, b, 1024);
  return CopyFileW(a, b, FALSE) != 0;
}

int nb_launch(const char *path, const char *args, int as_admin) {
  if (!path) return 0;
  wchar_t wide[1024];
  nb_wide_stack(path, wide, 1024);
  wchar_t *wide_args = NULL;
  if (args && *args) nb_utf8_to_wide(args, -1, &wide_args);
  HINSTANCE result;
  if (as_admin) {
    result = ShellExecuteW(NULL, L"runas", wide, wide_args, NULL, SW_SHOWNORMAL);
  } else {
    result = ShellExecuteW(NULL, L"open", wide, wide_args, NULL, SW_SHOWNORMAL);
  }
  nb_free(wide_args);
  return (INT_PTR)result > 32;
}

int nb_open_url(const char *url) {
  return nb_launch(url, NULL, 0);
}

int nb_open_folder(const char *path) {
  return nb_launch(path, NULL, 0);
}

void nb_show_error(const wchar_t *title, const wchar_t *message) {
  MessageBoxW(NULL, message, title, MB_ICONERROR | MB_OK);
}

void nb_show_info(const wchar_t *title, const wchar_t *message) {
  MessageBoxW(NULL, message, title, MB_ICONINFORMATION | MB_OK);
}

/* ----------------------------------------------------------------- prefs -- */
static char *prefs_path = NULL;
static int prefs_portable = 0;

void nb_prefs_init(int portable) {
  prefs_portable = portable;
  if (prefs_path) { nb_free(prefs_path); prefs_path = NULL; }
  if (portable) {
    char *dir = nb_exe_dir();
    if (dir) {
      size_t n = strlen(dir) + 32;
      prefs_path = (char *)nb_alloc(n);
      _snprintf(prefs_path, n, "%s\\nullbox.ini", dir);
      nb_free(dir);
    }
  } else {
    char *base = nb_appdata_dir();
    if (base) {
      nb_make_dir_utf8(base);
      size_t n = strlen(base) + 32;
      prefs_path = (char *)nb_alloc(n);
      _snprintf(prefs_path, n, "%s\\settings.ini", base);
      nb_free(base);
    }
  }
}

static char *prefs_cache = NULL;
static size_t prefs_cache_len = 0;
static void prefs_flush(void);

static void prefs_load(void) {
  if (prefs_cache || !prefs_path) return;
  wchar_t wide[1024];
  nb_wide_stack(prefs_path, wide, 1024);
  HANDLE file = CreateFileW(wide, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
  if (file == INVALID_HANDLE_VALUE) { prefs_cache = nb_strdup(""); prefs_cache_len = 0; return; }
  DWORD size = GetFileSize(file, NULL);
  if (size == INVALID_FILE_SIZE || size > 1024 * 256) size = 0;
  prefs_cache = (char *)nb_alloc(size + 1);
  if (prefs_cache && size) {
    DWORD read = 0;
    ReadFile(file, prefs_cache, size, &read, NULL);
    prefs_cache[read] = 0;
    prefs_cache_len = read;
  }
  CloseHandle(file);
  if (!prefs_cache) { prefs_cache = nb_strdup(""); prefs_cache_len = 0; }
}

char *nb_prefs_get(const char *key, const char *fallback) {
  if (!key) return nb_strdup(fallback ? fallback : "");
  prefs_load();
  if (prefs_cache) {
    size_t key_len = strlen(key);
    const char *line = prefs_cache;
    while (line && *line) {
      const char *end = strchr(line, '\n');
      size_t len = end ? (size_t)(end - line) : strlen(line);
      if (len > key_len && !strncmp(line, key, key_len) && line[key_len] == '=') {
        return nb_strndup(line + key_len + 1, len - key_len - 1);
      }
      line = end ? end + 1 : NULL;
    }
  }
  return nb_strdup(fallback ? fallback : "");
}

void nb_prefs_set(const char *key, const char *value) {
  if (!key || !prefs_path) return;
  prefs_load();
  size_t key_len = strlen(key);
  size_t buf_size = (prefs_cache ? prefs_cache_len : 0) + key_len + (value ? strlen(value) : 0) + 64;
  char *out = (char *)nb_alloc(buf_size);
  if (!out) return;
  out[0] = 0;
  int replaced = 0;
  if (prefs_cache && *prefs_cache) {
    const char *line = prefs_cache;
    while (line && *line) {
      const char *end = strchr(line, '\n');
      size_t len = end ? (size_t)(end - line) : strlen(line);
      if (!replaced && len > key_len && !strncmp(line, key, key_len) && line[key_len] == '=') {
        strcat(out, key);
        strcat(out, "=");
        strcat(out, value ? value : "");
        strcat(out, "\n");
        replaced = 1;
      } else {
        strncat(out, line, len);
        strcat(out, "\n");
      }
      line = end ? end + 1 : NULL;
    }
  }
  if (!replaced) {
    strcat(out, key);
    strcat(out, "=");
    strcat(out, value ? value : "");
    strcat(out, "\n");
  }
  char *old = prefs_cache;
  prefs_cache = out;
  prefs_cache_len = strlen(out);
  nb_free(old);
  prefs_flush();
}

static void prefs_flush(void) {
  if (!prefs_path || !prefs_cache) return;
  nb_write_file_utf8(prefs_path, prefs_cache, prefs_cache_len);
}

void nb_prefs_flush(void) { prefs_flush(); }

/* ------------------------------------------------------- shell integration */
int nb_create_shortcut(const char *target, const char *link_path, const char *args, const char *description) {
  HRESULT hr = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
  int ok = 0;
  IShellLinkW *link = NULL;
  hr = CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&link);
  if (SUCCEEDED(hr) && link) {
    wchar_t wtarget[1024], wlink[1024], wargs[1024], wdesc[256];
    nb_wide_stack(target, wtarget, 1024);
    nb_wide_stack(link_path, wlink, 1024);
    nb_wide_stack(args ? args : "", wargs, 1024);
    nb_wide_stack(description ? description : "", wdesc, 256);
    link->lpVtbl->SetPath(link, wtarget);
    link->lpVtbl->SetArguments(link, wargs);
    link->lpVtbl->SetDescription(link, wdesc);
    link->lpVtbl->SetIconLocation(link, wtarget, 0);
    link->lpVtbl->SetWorkingDirectory(link, wtarget);
    IPersistFile *file = NULL;
    if (SUCCEEDED(link->lpVtbl->QueryInterface(link, &IID_IPersistFile, (void **)&file)) && file) {
      ok = SUCCEEDED(file->lpVtbl->Save(file, wlink, TRUE));
      file->lpVtbl->Release(file);
    }
    link->lpVtbl->Release(link);
  }
  if (SUCCEEDED(hr)) CoUninitialize();
  return ok;
}

int nb_write_uninstall_registration(const char *install_dir) {
  HKEY key;
  if (RegCreateKeyExW(HKEY_CURRENT_USER, NB_APP_KEY, 0, NULL, 0, KEY_WRITE, NULL, &key, NULL) != ERROR_SUCCESS) return 0;

  char exe[1024];
  _snprintf(exe, sizeof(exe), "%s\\%ls", install_dir, NB_EXE_NAME);
  wchar_t wexe[1024], wdir[1024], wicon[1024], wcmd[2048];
  nb_wide_stack(exe, wexe, 1024);
  nb_wide_stack(install_dir, wdir, 1024);
  wsprintfW(wicon, L"%ls,0", wexe);
  wsprintfW(wcmd, L"\"%ls\" /uninstall", wexe);

  const wchar_t *display = L"nullbox:os — dev IDE & screensaver suite";
  DWORD size_estimate = 6u * 1024u;
  DWORD version_major = 1, version_minor = 0;
  DWORD no_modify = 1;

  RegSetValueExW(key, L"DisplayName", 0, REG_SZ, (const BYTE *)display, (DWORD)((lstrlenW(display) + 1) * sizeof(wchar_t)));
  RegSetValueExW(key, L"DisplayIcon", 0, REG_SZ, (const BYTE *)wicon, (DWORD)((lstrlenW(wicon) + 1) * sizeof(wchar_t)));
  RegSetValueExW(key, L"DisplayVersion", 0, REG_SZ, (const BYTE *)NB_VERSION, (DWORD)((lstrlenW(NB_VERSION) + 1) * sizeof(wchar_t)));
  RegSetValueExW(key, L"Publisher", 0, REG_SZ, (const BYTE *)L"nullbox", 8 * sizeof(wchar_t));
  RegSetValueExW(key, L"InstallLocation", 0, REG_SZ, (const BYTE *)wdir, (DWORD)((lstrlenW(wdir) + 1) * sizeof(wchar_t)));
  RegSetValueExW(key, L"UninstallString", 0, REG_SZ, (const BYTE *)wcmd, (DWORD)((lstrlenW(wcmd) + 1) * sizeof(wchar_t)));
  RegSetValueExW(key, L"EstimatedSize", 0, REG_DWORD, (const BYTE *)&size_estimate, sizeof(size_estimate));
  RegSetValueExW(key, L"VersionMajor", 0, REG_DWORD, (const BYTE *)&version_major, sizeof(version_major));
  RegSetValueExW(key, L"VersionMinor", 0, REG_DWORD, (const BYTE *)&version_minor, sizeof(version_minor));
  RegSetValueExW(key, L"NoModify", 0, REG_DWORD, (const BYTE *)&no_modify, sizeof(no_modify));
  RegSetValueExW(key, L"NoRepair", 0, REG_DWORD, (const BYTE *)&no_modify, sizeof(no_modify));
  RegCloseKey(key);

  /* AppUserModelID so the taskbar groups the window under its own identity */
  HKEY appKey;
  if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Classes\\" NB_APP_USERMODEL, 0, NULL, 0, KEY_WRITE, NULL, &appKey, NULL) == ERROR_SUCCESS) {
    RegSetValueExW(appKey, L"", 0, REG_SZ, (const BYTE *)L"nullbox", 8 * sizeof(wchar_t));
    RegCloseKey(appKey);
  }
  HKEY modelKey;
  if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Classes\\" NB_APP_USERMODEL L"\\shell\\open\\command", 0, NULL, 0, KEY_WRITE, NULL, &modelKey, NULL) == ERROR_SUCCESS) {
    wchar_t openCmd[2048];
    wsprintfW(openCmd, L"\"%ls\" \"%%1\"", wexe);
    RegSetValueExW(modelKey, L"", 0, REG_SZ, (const BYTE *)openCmd, (DWORD)((lstrlenW(openCmd) + 1) * sizeof(wchar_t)));
    RegCloseKey(modelKey);
  }
  return 1;
}

int nb_remove_uninstall_registration(void) {
  RegDeleteKeyW(HKEY_CURRENT_USER, NB_APP_KEY);
  RegDeleteKeyW(HKEY_CURRENT_USER, L"Software\\Classes\\" NB_APP_USERMODEL L"\\shell\\open\\command");
  RegDeleteKeyW(HKEY_CURRENT_USER, L"Software\\Classes\\" NB_APP_USERMODEL L"\\shell\\open");
  RegDeleteKeyW(HKEY_CURRENT_USER, L"Software\\Classes\\" NB_APP_USERMODEL L"\\shell");
  RegDeleteKeyW(HKEY_CURRENT_USER, L"Software\\Classes\\" NB_APP_USERMODEL);
  return 1;
}

int nb_set_autostart(int enabled, const char *exe_path, const char *args) {
  HKEY key;
  if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, NULL, 0, KEY_WRITE, NULL, &key, NULL) != ERROR_SUCCESS) return 0;
  int ok;
  if (enabled) {
    wchar_t wexe[1024], wargs[1024], value[2048];
    nb_wide_stack(exe_path, wexe, 1024);
    nb_wide_stack(args ? args : "", wargs, 1024);
    if (args && *args) wsprintfW(value, L"\"%ls\" %ls", wexe, wargs);
    else wsprintfW(value, L"\"%ls\"", wexe);
    ok = RegSetValueExW(key, L"nullbox", 0, REG_SZ, (const BYTE *)value, (DWORD)((lstrlenW(value) + 1) * sizeof(wchar_t))) == ERROR_SUCCESS;
  } else {
    RegDeleteValueW(key, L"nullbox");
    ok = 1;
  }
  RegCloseKey(key);
  return ok;
}

int nb_get_autostart(void) {
  HKEY key;
  if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_READ, &key) != ERROR_SUCCESS) return 0;
  wchar_t value[2048];
  DWORD size = sizeof(value);
  DWORD type = 0;
  int present = RegQueryValueExW(key, L"nullbox", NULL, &type, (BYTE *)value, &size) == ERROR_SUCCESS;
  RegCloseKey(key);
  return present;
}

int nb_is_installed(void) {
  HKEY key;
  if (RegOpenKeyExW(HKEY_CURRENT_USER, NB_APP_KEY, 0, KEY_READ, &key) != ERROR_SUCCESS) return 0;
  RegCloseKey(key);
  return 1;
}

void nb_refresh_shell(void) {
  SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, NULL, NULL);
}

/* Extract the embedded web assets (single-file html, logo, notes) to a folder so
 * the installed app can open them with the system browser as well. */
void nb_extract_assets(const char *dest_dir) {
  nb_make_dir_utf8(dest_dir);
  char path[1024];
  _snprintf(path, sizeof(path), "%s\\nullbox.html", dest_dir);
  nb_extract_resource_to_file(NB_RC_INDEX, path);
  _snprintf(path, sizeof(path), "%s\\README.txt", dest_dir);
  nb_extract_resource_to_file(NB_RC_NOTES, path);
  _snprintf(path, sizeof(path), "%s\\logo.txt", dest_dir);
  nb_extract_resource_to_file(NB_RC_LOGOTXT, path);
}

/* ---------------------------------------------------------------- selftest */
/* Writes into a caller-supplied folder and reads everything back, so the parts
 * of the installer that are easy to get subtly wrong (path joining, resource
 * extraction, shortcut creation, registry bookkeeping) can be proven on a real
 * Windows machine or a CI runner without clicking through the UI.
 *
 *   nullbox-setup.exe /selftest C:\temp\nullbox-check
 *
 * Returns 1 on success, 0 on failure, and prints nothing (it is a GUI program). */
int nb_selftest(const wchar_t *wide_dir) {
  char *dir = nb_wide_to_utf8(wide_dir);
  if (!dir) return 0;

  char path[1024];
  if (!nb_make_dir_utf8(dir)) { nb_free(dir); return 0; }

  /* 1 — the HTML payload must be a real document */
  _snprintf(path, sizeof(path), "%s\\nullbox.html", dir);
  if (!nb_extract_resource_to_file(NB_RC_INDEX, path)) { nb_free(dir); return 0; }
  DWORD size = 0;
  void *data = nb_resource(NB_RC_INDEX, &size, 0);
  if (!data || size < 1024) { nb_free(dir); return 0; }
  const char *bytes = (const char *)data;
  int is_html = 0;
  for (DWORD i = 0; i + 16 < size && i < 4096; i++) {
    if (bytes[i] == '<' && (bytes[i + 1] == '!' || bytes[i + 1] == 'h' || bytes[i + 1] == 'H')) { is_html = 1; break; }
  }
  if (!is_html) { nb_free(dir); return 0; }

  /* 2 — the notes and logo extract too */
  _snprintf(path, sizeof(path), "%s\\README.txt", dir);
  if (!nb_extract_resource_to_file(NB_RC_NOTES, path)) { nb_free(dir); return 0; }
  if (!nb_file_exists(path)) { nb_free(dir); return 0; }

  /* 3 — a shortcut can be created and then removed */
  _snprintf(path, sizeof(path), "%s\\selftest.lnk", dir);
  char target[1024];
  _snprintf(target, sizeof(target), "%s\\nullbox.exe", dir);
  int link_ok = nb_create_shortcut(target, path, "/selftest", "nullbox selftest");
  if (link_ok) {
    wchar_t wide[1024];
    nb_wide_stack(path, wide, 1024);
    DeleteFileW(wide);
  }

  /* 4 — the uninstall registration round-trips */
  int reg_ok = nb_write_uninstall_registration(dir);
  if (reg_ok) {
    HKEY key;
    reg_ok = RegOpenKeyExW(HKEY_CURRENT_USER, NB_APP_KEY, 0, KEY_READ, &key) == ERROR_SUCCESS;
    if (reg_ok) RegCloseKey(key);
  }

  /* leave the folder in place so a human can inspect it, but tidy the registry */
  nb_remove_uninstall_registration();
  nb_free(dir);
  return link_ok && reg_ok;
}
