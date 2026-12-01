/* ============================================================================
 * installer.c — nullbox-setup.exe
 *
 * A four-step, owner-drawn installer in the same IDE theme as the app:
 *
 *   1  welcome      what gets installed, where
 *   2  options      desktop · start menu · run at login · launch at finish
 *   3  progress     copies the app out of the setup's own resources
 *   4  done         launch now · open install folder
 *
 * Everything is HKCU-scoped, so no UAC prompt is ever shown. The installer
 * carries the whole application inside itself (RCDATA 13), which is why a
 * download of this single EXE is all a machine needs.
 *
 * There are no child controls: all hit-testing is done here against layout
 * rectangles that the paint code and the click code share, so what you see is
 * exactly what you can click.
 * ========================================================================== */
#include "nb.h"
#include <windows.h>
#include <windowsx.h>
#include <stdio.h>
#include <string.h>

/* ============================== palette ================================= */
#define W_BG RGB(0x0d, 0x11, 0x17)
#define W_PANEL RGB(0x11, 0x16, 0x1d)
#define W_PANEL2 RGB(0x16, 0x1c, 0x25)
#define W_PANEL3 RGB(0x21, 0x2a, 0x36)
#define W_BORDER RGB(0x26, 0x30, 0x41)
#define W_FG RGB(0xc9, 0xd1, 0xd9)
#define W_STRONG RGB(0xe6, 0xed, 0xf3)
#define W_MUTED RGB(0x7d, 0x88, 0x96)
#define W_DIM RGB(0x55, 0x60, 0x6e)
#define W_ACCENT RGB(0x39, 0xd3, 0x53)
#define W_ACCENT_DIM RGB(0x1b, 0x3a, 0x24)
#define W_WARN RGB(0xe3, 0xb3, 0x41)

#define WIN_W 640
#define WIN_H 486

typedef struct {
  HWND hwnd;
  int step; /* 0 welcome · 1 options · 2 progress · 3 done */
  int option_desktop;
  int option_startmenu;
  int option_autostart;
  int option_launch;
  int silent;
  int progress;
  int stage;
  int installing;
  int hover; /* 0 none, 1 primary, 2 secondary, 10..13 checkboxes */
  char *install_dir;
  char *exe_target;
  int result_ok;
  wchar_t message[512];
  HFONT f_small, f_body, f_bold, f_h1, f_h2, f_mono;
} Installer;

static Installer g_inst;

/* =============================== drawing ================================ */
static void fill_rect(HDC dc, int x, int y, int w, int h, COLORREF color) {
  HBRUSH brush = CreateSolidBrush(color);
  RECT r = {x, y, x + w, y + h};
  FillRect(dc, &r, brush);
  DeleteObject(brush);
}

static void stroke_rect(HDC dc, int x, int y, int w, int h, COLORREF color) {
  fill_rect(dc, x, y, w, 1, color);
  fill_rect(dc, x, y + h - 1, w, 1, color);
  fill_rect(dc, x, y, 1, h, color);
  fill_rect(dc, x + w - 1, y, 1, h, color);
}

static void draw(HDC dc, const wchar_t *text, int x, int y, COLORREF color, HFONT font) {
  HGDIOBJ old = SelectObject(dc, font);
  SetBkMode(dc, TRANSPARENT);
  SetTextColor(dc, color);
  TextOutW(dc, x, y, text, (int)wcslen(text));
  SelectObject(dc, old);
}

static void wrap_text(HDC dc, const wchar_t *text, int x, int y, int width, COLORREF color, HFONT font, int line_height,
                      int max_lines) {
  HGDIOBJ old = SelectObject(dc, font);
  SIZE size;
  GetTextExtentPoint32W(dc, L"M", 1, &size);
  int per_line = width / (size.cx > 0 ? size.cx : 7);
  if (per_line < 8) per_line = 8;
  int drawn = 0;
  const wchar_t *p = text;
  while (*p && drawn < max_lines) {
    int take = 0;
    while (p[take] && p[take] != L'\n' && take < per_line) take++;
    if (p[take] && p[take] != L'\n') {
      int back = take;
      while (back > 0 && p[back] != L' ') back--;
      if (back > 0) take = back;
    }
    wchar_t line[512];
    wcsncpy(line, p, take);
    line[take] = 0;
    draw(dc, line, x, y + drawn * line_height, color, font);
    drawn++;
    p += take;
    while (*p == L' ') p++;
  }
  SelectObject(dc, old);
}

static void paint_logo(HDC dc, int x, int y) {
  HBRUSH body = CreateSolidBrush(W_PANEL2);
  HPEN pen = CreatePen(PS_SOLID, 1, W_BORDER);
  HGDIOBJ ob = SelectObject(dc, body);
  HGDIOBJ op = SelectObject(dc, pen);
  RoundRect(dc, x, y, x + 48, y + 48, 12, 12);
  SelectObject(dc, ob);
  SelectObject(dc, op);
  DeleteObject(body);
  DeleteObject(pen);
  draw(dc, L">_", x + 12, y + 12, W_ACCENT, g_inst.f_h2);
}

static void paint_button(HDC dc, int x, int y, int w, int h, const wchar_t *label, int primary, int hovered) {
  COLORREF fill = primary ? (hovered ? RGB(0x24, 0x4c, 0x2e) : W_ACCENT_DIM) : (hovered ? W_PANEL3 : W_PANEL2);
  COLORREF border = primary ? W_ACCENT : (hovered ? W_MUTED : W_BORDER);
  fill_rect(dc, x, y, w, h, fill);
  stroke_rect(dc, x, y, w, h, border);
  SIZE size = {0, 0};
  HGDIOBJ old = SelectObject(dc, g_inst.f_bold);
  GetTextExtentPoint32W(dc, label, (int)wcslen(label), &size);
  SelectObject(dc, old);
  draw(dc, label, x + (w - size.cx) / 2, y + (h - size.cy) / 2 - 1, primary ? W_ACCENT : W_FG, g_inst.f_bold);
}

static void paint_check(HDC dc, int x, int y, int checked, const wchar_t *label, const wchar_t *hint, int hovered) {
  fill_rect(dc, x, y, 16, 16, checked ? W_ACCENT_DIM : W_PANEL2);
  stroke_rect(dc, x, y, 16, 16, checked ? W_ACCENT : (hovered ? W_MUTED : W_BORDER));
  if (checked) {
    HPEN pen = CreatePen(PS_SOLID, 2, W_ACCENT);
    HGDIOBJ old = SelectObject(dc, pen);
    MoveToEx(dc, x + 3, y + 8, NULL);
    LineTo(dc, x + 7, y + 12);
    LineTo(dc, x + 13, y + 4);
    SelectObject(dc, old);
    DeleteObject(pen);
  }
  draw(dc, label, x + 26, y - 1, checked ? W_STRONG : W_FG, g_inst.f_body);
  if (hint) draw(dc, hint, x + 26, y + 16, W_DIM, g_inst.f_small);
}

/* layout rectangles shared by paint and hit-testing */
static void rect_primary(RECT *r, int width, int height) {
  r->left = width - 22 - 150;
  r->top = height - 46;
  r->right = r->left + 150;
  r->bottom = r->top + 30;
}
static void rect_secondary(RECT *r, int width, int height) {
  r->left = width - 22 - 150 - 10 - 150;
  r->top = height - 46;
  r->right = r->left + 150;
  r->bottom = r->top + 30;
}
static void rect_check(RECT *r, int index, int width) {
  int y = 172 + index * 46;
  r->left = 30;
  r->top = y;
  r->right = width - 30;
  r->bottom = y + 38;
}

static void paint(HDC dc, int width, int height) {
  fill_rect(dc, 0, 0, width, height, W_BG);

  /* header strip */
  fill_rect(dc, 0, 0, width, 78, W_PANEL);
  fill_rect(dc, 0, 77, width, 1, W_BORDER);
  paint_logo(dc, 22, 15);
  draw(dc, L"nullbox://os", 84, 16, W_STRONG, g_inst.f_h1);
  draw(dc, L"Setup  ·  version " NB_VERSION L"  ·  installs for this user only, no admin prompt", 84, 45, W_DIM,
       g_inst.f_small);

  /* step pills */
  static const wchar_t *steps[] = {L"welcome", L"options", L"install", L"done"};
  for (int i = 0; i < 4; i++) {
    int x = width - 22 - (4 - i) * 74;
    int active = (i <= g_inst.step);
    fill_rect(dc, x, 62, 66, 3, active ? W_ACCENT : W_BORDER);
    draw(dc, steps[i], x, 46, active ? W_MUTED : W_DIM, g_inst.f_small);
  }

  int y = 96;
  int body_w = width - 60;

  if (g_inst.step == 0) {
    draw(dc, L"Install nullbox on this PC", 30, y, W_STRONG, g_inst.f_h2);
    y += 34;
    wrap_text(dc,
              L"A 100% client-side developer IDE and screensaver suite: 18 modules, zero backend, "
              L"zero uploads, ad-free. Every tool runs offline from a single HTML file that this "
              L"installer carries inside itself.",
              30, y, body_w, W_MUTED, g_inst.f_body, 21, 4);
    y += 92;

    draw(dc, L"INSTALLS TO", 30, y, W_DIM, g_inst.f_small);
    y += 18;
    fill_rect(dc, 30, y, body_w, 32, W_PANEL);
    stroke_rect(dc, 30, y, body_w, 32, W_BORDER);
    wchar_t wdir[1024];
    nb_wide_stack(g_inst.install_dir ? g_inst.install_dir : "", wdir, 1024);
    draw(dc, wdir, 40, y + 8, W_ACCENT, g_inst.f_mono);
    y += 46;

    draw(dc, L"INCLUDED", 30, y, W_DIM, g_inst.f_small);
    y += 18;
    static const wchar_t *lines[] = {
        L"✓    all 18 tools and 6 screensavers — the complete app",
        L"✓    a native screensaver window, no browser required",
        L"✓    wallpaper URLs for Lively Wallpaper or Wallpaper Engine",
        L"✓    desktop and Start menu shortcuts, plus an uninstaller",
    };
    for (int i = 0; i < 4; i++) {
      draw(dc, lines[i], 30, y, W_FG, g_inst.f_body);
      y += 23;
    }
  } else if (g_inst.step == 1) {
    draw(dc, L"Choose your shortcuts", 30, y, W_STRONG, g_inst.f_h2);
    y += 32;
    draw(dc, L"All optional — change any of them later from the app's File menu.", 30, y, W_MUTED, g_inst.f_body);
    for (int i = 0; i < 4; i++) {
      int checked = i == 0 ? g_inst.option_desktop : i == 1 ? g_inst.option_startmenu : i == 2 ? g_inst.option_autostart
                                                                                                  : g_inst.option_launch;
      static const wchar_t *labels[] = {L"Desktop shortcut", L"Start menu entry",
                                        L"Start nullbox with Windows", L"Launch nullbox when setup finishes"};
      static const wchar_t *hints[] = {
          L"a nullbox icon on your desktop",
          L"adds nullbox, plus a second shortcut that opens a screensaver",
          L"adds a Run entry under HKCU — nothing runs until you log in",
          L"opens the launcher straight after installing",
      };
      paint_check(dc, 30, 172 + i * 46, checked, labels[i], hints[i], g_inst.hover == 10 + i);
    }
    draw(dc, L"Everything is written under your user profile — setup never asks for administrator rights.",
         30, 372, W_WARN, g_inst.f_small);
  } else if (g_inst.step == 2) {
    draw(dc, g_inst.progress >= 100 ? L"Almost there…" : L"Installing…", 30, y, W_STRONG, g_inst.f_h2);
    y += 40;
    static const wchar_t *stages[] = {L"Creating the install folder", L"Writing nullbox.exe",
                                      L"Writing the bundled web app", L"Creating shortcuts",
                                      L"Registering the uninstaller"};
    for (int i = 0; i < 5; i++) {
      COLORREF color = (i < g_inst.stage) ? W_ACCENT : (i == g_inst.stage ? W_FG : W_DIM);
      const wchar_t *mark = (i < g_inst.stage) ? L"✓" : (i == g_inst.stage ? L"›" : L"·");
      wchar_t line[160];
      wsprintfW(line, L"%ls   %ls", mark, stages[i]);
      draw(dc, line, 30, y, color, g_inst.f_body);
      y += 27;
    }
    y += 12;
    fill_rect(dc, 30, y, body_w, 10, W_PANEL2);
    fill_rect(dc, 30, y, body_w * g_inst.progress / 100, 10, W_ACCENT);
    wchar_t pct[32];
    wsprintfW(pct, L"%d%%", g_inst.progress);
    draw(dc, pct, width - 62, y + 18, W_MUTED, g_inst.f_small);
    if (g_inst.message[0]) draw(dc, g_inst.message, 30, y + 40, W_MUTED, g_inst.f_small);
  } else {
    draw(dc, g_inst.result_ok ? L"nullbox is installed" : L"Setup could not finish",
         30, y, g_inst.result_ok ? W_ACCENT : RGB(0xf8, 0x51, 0x49), g_inst.f_h2);
    y += 36;
    wrap_text(dc,
              g_inst.result_ok
                  ? L"Double-click the nullbox icon on your desktop, or press the Windows key and "
                    L"type \"nullbox\". The launcher opens: choose a module to open it in your browser, "
                    L"or press Ctrl+1 … Ctrl+6 to run a screensaver natively."
                  : L"Something went wrong while writing files. Check that the folder is writable and "
                    L"run setup again — your existing settings, if any, were left untouched.",
              30, y, body_w, W_MUTED, g_inst.f_body, 21, 5);
    y += 108;
    if (g_inst.result_ok) {
      draw(dc, L"TRY THIS", 30, y, W_DIM, g_inst.f_small);
      y += 20;
      draw(dc, L"Ctrl+1 … Ctrl+6    run a screensaver          F11    fullscreen", 30, y, W_FG, g_inst.f_small);
      y += 20;
      draw(dc, L"Ctrl+B    open the full app in your browser", 30, y, W_FG, g_inst.f_small);
      y += 20;
      draw(dc, L"Ctrl+S    save a portable single-file copy", 30, y, W_FG, g_inst.f_small);
    }
  }

  /* footer */
  fill_rect(dc, 0, height - 62, width, 62, W_PANEL);
  fill_rect(dc, 0, height - 62, width, 1, W_BORDER);
  draw(dc, L"nullbox:os  ·  one executable  ·  uninstall from Settings ▸ Apps", 22, height - 40, W_DIM, g_inst.f_small);

  RECT primary, secondary;
  rect_primary(&primary, width, height);
  rect_secondary(&secondary, width, height);
  const wchar_t *primary_label = L"Install";
  if (g_inst.step == 1) primary_label = L"Install nullbox";
  if (g_inst.step == 2) primary_label = g_inst.progress >= 100 ? L"Finish" : L"Working…";
  if (g_inst.step == 3) primary_label = g_inst.result_ok ? L"Launch nullbox" : L"Close";
  paint_button(dc, primary.left, primary.top, primary.right - primary.left, primary.bottom - primary.top, primary_label,
               1, g_inst.hover == 1);
  const wchar_t *secondary_label = g_inst.step == 3 ? L"Open install folder" : (g_inst.step == 0 ? L"Cancel" : L"Back");
  paint_button(dc, secondary.left, secondary.top, secondary.right - secondary.left, secondary.bottom - secondary.top,
               secondary_label, 0, g_inst.hover == 2);
}

static LRESULT CALLBACK install_proc(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam);

/* ============================== install ================================ */
static void stage_message(int stage, int percent) {
  g_inst.stage = stage;
  g_inst.progress = percent;
  InvalidateRect(g_inst.hwnd, NULL, FALSE);
  UpdateWindow(g_inst.hwnd);
}

static void install_files(void) {
  g_inst.installing = 1;
  g_inst.result_ok = 0;
  g_inst.message[0] = 0;
  stage_message(0, 4);
  if (!nb_make_dir_utf8(g_inst.install_dir)) {
    lstrcpynW(g_inst.message, L"Could not create the install folder.", 512);
    g_inst.step = 3;
    InvalidateRect(g_inst.hwnd, NULL, FALSE);
    return;
  }
  Sleep(60);

  /* 1 — the application itself, straight out of this setup's resources */
  stage_message(1, 26);
  DWORD size = 0;
  void *app_image = nb_resource(NB_RC_APPEXE, &size, 0);
  if (!app_image || size < 1024) {
    lstrcpynW(g_inst.message, L"The application payload is missing from this installer.", 512);
    g_inst.step = 3;
    InvalidateRect(g_inst.hwnd, NULL, FALSE);
    return;
  }
  if (!nb_write_file_utf8(g_inst.exe_target, (const char *)app_image, size)) {
    lstrcpynW(g_inst.message, L"Could not write nullbox.exe.", 512);
    g_inst.step = 3;
    InvalidateRect(g_inst.hwnd, NULL, FALSE);
    return;
  }
  Sleep(60);

  /* 2 — web payload + notes next to the exe */
  stage_message(2, 58);
  char path[1024];
  _snprintf(path, sizeof(path), "%s\\nullbox.html", g_inst.install_dir);
  nb_extract_resource_to_file(NB_RC_INDEX, path);
  _snprintf(path, sizeof(path), "%s\\README.txt", g_inst.install_dir);
  nb_extract_resource_to_file(NB_RC_NOTES, path);
  _snprintf(path, sizeof(path), "%s\\logo.txt", g_inst.install_dir);
  nb_extract_resource_to_file(NB_RC_LOGOTXT, path);
  Sleep(60);

  /* 3 — shortcuts */
  stage_message(3, 78);
  char link[1024];
  if (g_inst.option_desktop) {
    char *desktop = nb_desktop_dir();
    if (desktop) {
      _snprintf(link, sizeof(link), "%s\\nullbox.lnk", desktop);
      nb_create_shortcut(g_inst.exe_target, link, "", "nullbox:os — dev IDE & screensaver suite");
      nb_free(desktop);
    }
  }
  if (g_inst.option_startmenu) {
    char *start = nb_startmenu_dir();
    if (start) {
      _snprintf(link, sizeof(link), "%s\\nullbox.lnk", start);
      nb_create_shortcut(g_inst.exe_target, link, "", "nullbox:os — dev IDE & screensaver suite");
      _snprintf(link, sizeof(link), "%s\\nullbox - screensaver.lnk", start);
      nb_create_shortcut(g_inst.exe_target, link, "/screensaver", "Run nullbox as a fullscreen screensaver");
      nb_free(start);
    }
  }
  Sleep(60);

  /* 4 — uninstaller registration, autostart, first-run preferences */
  stage_message(4, 92);
  nb_write_uninstall_registration(g_inst.install_dir);
  nb_set_autostart(g_inst.option_autostart, g_inst.exe_target, "");
  nb_prefs_init(0);
  nb_prefs_set("installed", "1");
  nb_prefs_set("install_dir", g_inst.install_dir);
  nb_prefs_set("autostart", g_inst.option_autostart ? "1" : "0");
  nb_prefs_flush();
  nb_refresh_shell();

  stage_message(5, 100);
  g_inst.result_ok = 1;
  g_inst.step = 3;
  g_inst.installing = 0;
  InvalidateRect(g_inst.hwnd, NULL, FALSE);

  if (g_inst.silent) {
    if (g_inst.option_launch) nb_launch(g_inst.exe_target, "", 0);
    PostMessageW(g_inst.hwnd, WM_CLOSE, 0, 0);
  }
}

static void on_primary(void) {
  if (g_inst.step == 0) {
    g_inst.step = 1;
    InvalidateRect(g_inst.hwnd, NULL, FALSE);
  } else if (g_inst.step == 1) {
    g_inst.step = 2;
    g_inst.progress = 0;
    g_inst.stage = 0;
    InvalidateRect(g_inst.hwnd, NULL, FALSE);
    UpdateWindow(g_inst.hwnd);
    install_files();
  } else if (g_inst.step == 2) {
    /* nothing to do while working */
  } else {
    if (g_inst.result_ok && g_inst.option_launch) {
      char args[64];
      _snprintf(args, sizeof(args), "");
      nb_launch(g_inst.exe_target, args, 0);
    }
    DestroyWindow(g_inst.hwnd);
  }
}

static void on_secondary(void) {
  if (g_inst.step == 3) {
    nb_open_folder(g_inst.install_dir);
    return;
  }
  if (g_inst.step == 1) {
    g_inst.step = 0;
    InvalidateRect(g_inst.hwnd, NULL, FALSE);
    return;
  }
  MessageBoxW(g_inst.hwnd, L"Cancel setup? Nothing has been written to disk yet.", L"nullbox setup",
              MB_YESNO | MB_ICONQUESTION);
  DestroyWindow(g_inst.hwnd);
}

/* ============================== window ================================= */
static LRESULT CALLBACK install_proc(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam) {
  switch (message) {
    case WM_CREATE:
      g_inst.hwnd = hwnd;
      return 0;
    case WM_ERASEBKGND:
      return 1;
    case WM_PAINT: {
      PAINTSTRUCT ps;
      HDC dc = BeginPaint(hwnd, &ps);
      RECT rc;
      GetClientRect(hwnd, &rc);
      HDC mem = CreateCompatibleDC(dc);
      HBITMAP bitmap = CreateCompatibleBitmap(dc, rc.right, rc.bottom);
      HGDIOBJ old = SelectObject(mem, bitmap);
      paint(mem, rc.right, rc.bottom);
      BitBlt(dc, 0, 0, rc.right, rc.bottom, mem, 0, 0, SRCCOPY);
      SelectObject(mem, old);
      DeleteObject(bitmap);
      DeleteDC(mem);
      EndPaint(hwnd, &ps);
      return 0;
    }
    case WM_MOUSEMOVE: {
      int x = GET_X_LPARAM(lparam), y = GET_Y_LPARAM(lparam);
      RECT rc;
      GetClientRect(hwnd, &rc);
      RECT primary, secondary;
      rect_primary(&primary, rc.right, rc.bottom);
      rect_secondary(&secondary, rc.right, rc.bottom);
      int hover = 0;
      POINT pt = {x, y};
      if (PtInRect(&primary, pt)) hover = 1;
      else if (PtInRect(&secondary, pt)) hover = 2;
      else if (g_inst.step == 1) {
        for (int i = 0; i < 4; i++) {
          RECT check;
          rect_check(&check, i, rc.right);
          if (PtInRect(&check, pt)) hover = 10 + i;
        }
      }
      if (hover != g_inst.hover) {
        g_inst.hover = hover;
        SetCursor(LoadCursorW(NULL, MAKEINTRESOURCEW((hover == 1 || hover == 2) ? 32649 : 32512)));
        InvalidateRect(hwnd, NULL, FALSE);
      }
      return 0;
    }
    case WM_LBUTTONUP: {
      if (g_inst.step == 2) return 0;
      int x = GET_X_LPARAM(lparam), y = GET_Y_LPARAM(lparam);
      RECT rc;
      GetClientRect(hwnd, &rc);
      POINT pt = {x, y};
      RECT primary, secondary;
      rect_primary(&primary, rc.right, rc.bottom);
      rect_secondary(&secondary, rc.right, rc.bottom);
      if (PtInRect(&primary, pt)) {
        on_primary();
        return 0;
      }
      if (PtInRect(&secondary, pt)) {
        on_secondary();
        return 0;
      }
      if (g_inst.step == 1) {
        for (int i = 0; i < 4; i++) {
          RECT check;
          rect_check(&check, i, rc.right);
          if (PtInRect(&check, pt)) {
            if (i == 0) g_inst.option_desktop = !g_inst.option_desktop;
            if (i == 1) g_inst.option_startmenu = !g_inst.option_startmenu;
            if (i == 2) g_inst.option_autostart = !g_inst.option_autostart;
            if (i == 3) g_inst.option_launch = !g_inst.option_launch;
            InvalidateRect(hwnd, NULL, FALSE);
            return 0;
          }
        }
      }
      return 0;
    }
    case WM_SETCURSOR:
      if (LOWORD(lparam) == HTCLIENT) {
        SetCursor(LoadCursorW(NULL, MAKEINTRESOURCEW((g_inst.hover == 1 || g_inst.hover == 2) ? 32649 : 32512)));
        return TRUE;
      }
      break;
    case WM_CLOSE:
      if (g_inst.step == 2 && g_inst.installing) return 0; /* do not interrupt a write */
      if (g_inst.step == 3) {
        DestroyWindow(hwnd);
        return 0;
      }
      if (MessageBoxW(hwnd, L"Cancel setup? Nothing has been written to disk yet.", L"nullbox setup",
                      MB_YESNO | MB_ICONQUESTION) == IDYES)
        DestroyWindow(hwnd);
      return 0;
    case WM_DESTROY:
      PostQuitMessage(0);
      return 0;
    default:
      break;
  }
  return DefWindowProcW(hwnd, message, wparam, lparam);
}

int nb_installer_run(HINSTANCE instance, int portable_hint, int silent) {
  (void)portable_hint;
  ZeroMemory(&g_inst, sizeof(g_inst));
  g_inst.option_desktop = 1;
  g_inst.option_startmenu = 1;
  g_inst.option_launch = 1;
  g_inst.silent = silent;
  g_inst.install_dir = nb_install_dir();
  char exe[1024];
  _snprintf(exe, sizeof(exe), "%s\\%ls", g_inst.install_dir ? g_inst.install_dir : ".", NB_EXE_NAME);
  g_inst.exe_target = nb_strdup(exe);

  g_inst.f_small = CreateFontW(-11, 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET, OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS,
                               CLEARTYPE_QUALITY, FF_MODERN, L"Consolas");
  g_inst.f_mono = CreateFontW(-12, 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET, OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS,
                              CLEARTYPE_QUALITY, FF_MODERN, L"Consolas");
  g_inst.f_body = CreateFontW(-14, 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET, OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS,
                              CLEARTYPE_QUALITY, FF_MODERN, L"Segoe UI");
  g_inst.f_bold = CreateFontW(-14, 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET, OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS,
                              CLEARTYPE_QUALITY, FF_MODERN, L"Segoe UI");
  g_inst.f_h1 = CreateFontW(-24, 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET, OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS,
                            CLEARTYPE_QUALITY, FF_MODERN, L"Segoe UI");
  g_inst.f_h2 = CreateFontW(-22, 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET, OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS,
                            CLEARTYPE_QUALITY, FF_MODERN, L"Segoe UI");

  WNDCLASSEXW wc;
  ZeroMemory(&wc, sizeof(wc));
  wc.cbSize = sizeof(wc);
  wc.style = CS_HREDRAW | CS_VREDRAW | CS_DBLCLKS;
  wc.lpfnWndProc = install_proc;
  wc.hInstance = instance;
  wc.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(NB_IDI_ICON));
  wc.hIconSm = wc.hIcon;
  wc.hCursor = LoadCursorW(NULL, MAKEINTRESOURCEW(32512));
  wc.lpszClassName = NB_CLASS_INSTALLER;
  if (!RegisterClassExW(&wc)) return 1;

  RECT desired = {0, 0, WIN_W, WIN_H};
  DWORD style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX;
  AdjustWindowRectEx(&desired, style, FALSE, 0);
  int w = desired.right - desired.left;
  int h = desired.bottom - desired.top;
  int screen_w = GetSystemMetrics(SM_CXSCREEN);
  int screen_h = GetSystemMetrics(SM_CYSCREEN);

  HWND hwnd = CreateWindowExW(0, NB_CLASS_INSTALLER, L"nullbox:os — setup", style, (screen_w - w) / 2, (screen_h - h) / 2 - 30,
                              w, h, NULL, NULL, instance, NULL);
  if (!hwnd) return 1;
  g_inst.hwnd = hwnd;

  /* an unattended install should not put anything on screen at all */
  ShowWindow(hwnd, silent ? SW_HIDE : SW_SHOW);
  UpdateWindow(hwnd);

  if (silent) {
    /* completely unattended: run the same write path, then exit 0 on success
     * and 1 on failure so a script can tell the difference */
    g_inst.step = 2;
    install_files();
    return g_inst.result_ok ? 0 : 1;
  }

  MSG msg;
  while (GetMessageW(&msg, NULL, 0, 0) > 0) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }
  return 0;
}
