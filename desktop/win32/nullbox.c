/* ============================================================================
 * nullbox.c — the installed application window.
 *
 * Scope, stated honestly: this EXE is a native Win32 launcher, not a browser
 * engine. It ships the entire web app inside itself (single-file HTML), drives
 * it with one click in your default browser, and renders five screensavers
 * natively so a machine with no browser open still gets the full effect.
 *
 *   left   → the 18 modules, grouped by folder, exactly like the web sidebar
 *   right  → description, wallpaper route and the actions for that module
 *   bottom → status bar
 *   menu   → open app · save portable copy · screensavers · fullscreen · help
 *
 * Rendering is double-buffered GDI on a 32-bit DIB section, animated from a
 * 16 ms timer while a screensaver is running.
 * ========================================================================== */
#include "nb.h"
#include <windows.h>
#include <shlwapi.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <commctrl.h>
#include <commdlg.h>
#include <windowsx.h>
#include <shlobj.h>

/* ============================== palette ================================= */
#define C_BG RGB(0x0d, 0x11, 0x17)
#define C_BG_DEEP RGB(0x09, 0x0c, 0x10)
#define C_PANEL RGB(0x11, 0x16, 0x1d)
#define C_PANEL2 RGB(0x16, 0x1c, 0x25)
#define C_PANEL3 RGB(0x1c, 0x24, 0x30)
#define C_BORDER RGB(0x26, 0x30, 0x41)
#define C_BORDER_SOFT RGB(0x1c, 0x25, 0x31)
#define C_FG RGB(0xc9, 0xd1, 0xd9)
#define C_FG_STRONG RGB(0xe6, 0xed, 0xf3)
#define C_MUTED RGB(0x7d, 0x88, 0x96)
#define C_DIM RGB(0x55, 0x60, 0x6e)
#define C_ACCENT RGB(0x39, 0xd3, 0x53)
#define C_BLUE RGB(0x58, 0xa6, 0xff)
#define C_PURPLE RGB(0xd2, 0xa8, 0xff)
#define C_WARN RGB(0xe3, 0xb3, 0x41)
#define C_ERR RGB(0xf8, 0x51, 0x49)

/* ============================ module table ============================== */
typedef struct {
  const char *id;
  const char *name;
  const char *file;
  const char *category;
  const char *summary;
  int has_scene; /* index into SCENES, or -1 */
} Module;

enum { S_MATRIX = 0, S_DVD, S_LIFE, S_LAVA, S_BSOD, S_CLOCK };

static const char *SCENE_NAMES[] = {"Matrix Digital Rain", "Bouncing DVD Logo", "Conway's Game of Life",
                                    "Lava Lamp", "Fake BSOD", "Flip Clock & Orbit"};
static const char *SCENE_ROUTES[] = {"matrix", "dvd", "life", "lava", "bsod", "clock"};
#define SCENE_COUNT 6

static const Module MODULES[] = {
    {"profile",
     "profile.sh",
     "profile.sh",
     "root",
     "System dashboard: neofetch banner, machine specs and pinned apps.",
     -1},
    {"matrix",
     "Matrix Digital Rain",
     "matrix.ts",
     "screensavers",
     "Katakana & hex rain with 5 palettes, speed control, clock overlay and a hidden message mode.",
     0},
    {"dvd",
     "Bouncing DVD Logo",
     "dvd.tsx",
     "screensavers",
     "Never-aging corner-hunting logo with wall/corner counters and custom text.",
     1},
    {"life",
     "Conway's Game of Life",
     "life.ts",
     "screensavers",
     "Interactive cellular automaton with speed control, random seeding and glider-gun / pulsar stamps.",
     2},
    {"lava",
     "Lava Lamp",
     "lava.ts",
     "screensavers",
     "Metaball fluid simulation with editable colour gradients and heat controls.",
     3},
    {"bsod",
     "Fake BSOD & OS Update",
     "bsod.tsx",
     "screensavers",
     "Windows 11 blue screen with a custom stop code, plus Windows and macOS update screens.",
     4},
    {"clock",
     "Flip Clock & Orbit",
     "clock.ts",
     "screensavers",
     "Flip-card, ring and binary clock faces with orbiting planetary rings.",
     5},
    {"visualizer",
     "Audio Reactive Visualizer",
     "visualizer.tsx",
     "media-audio",
     "Spectrum bars, radial waveform and oscilloscope driven by a local file, the mic or a demo loop.",
     -1},
    {"notepad",
     "Multi-Tab Code Notepad",
     "notepad.tsx",
     "security-dev",
     "Tabbed editor with autosave and a sandboxed HTML/CSS/JS runner with console capture.",
     -1},
    {"passwords",
     "Password Generator & Entropy",
     "passwords.ts",
     "security-dev",
     "Crypto-random passwords or passphrases with an entropy meter and crack-time estimates.",
     -1},
    {"email",
     "Email Header & SPF/DMARC Inspector",
     "email.ts",
     "security-dev",
     "Parses Received hops, SPF/DKIM/DMARC verdicts and flags envelope anomalies.",
     -1},
    {"json",
     "JSON, Diff & RegEx Lab",
     "json.tsx",
     "security-dev",
     "Format and validate JSON, line diff with inline highlighting, RegEx tester with groups.",
     -1},
    {"tokens",
     "LLM Token & Cost Counter",
     "tokens.ts",
     "security-dev",
     "Token and cost estimates per model plus a one-click PII scrubber.",
     -1},
    {"synth",
     "Web Audio Synth & Drums",
     "synth.tsx",
     "media-audio",
     "8-step drum machine with BPM and swing plus a playable two-octave synthesizer.",
     -1},
    {"ascii",
     "ASCII & Braille Studio",
     "ascii.tsx",
     "media-audio",
     "Text banners and image-to-ASCII or Braille art with .txt and .png export.",
     -1},
    {"images",
     "Image Compressor & QR Studio",
     "images.tsx",
     "media-audio",
     "Drag-and-drop WebP/JPEG/PNG compression with size deltas plus a QR generator.",
     -1},
    {"observatory",
     "Cosmic Observatory & World Clock",
     "observatory.tsx",
     "space-retro",
     "Live ISS telemetry with an offline cache, Earth and epoch counters, multi-city world clock.",
     -1},
    {"arcade",
     "Retro Arcade",
     "arcade.tsx",
     "space-retro",
     "Snake and Block Drop at 60 fps with persistent high scores.",
     -1},
};
#define MODULE_COUNT ((int)(sizeof(MODULES) / sizeof(MODULES[0])))

/* dashboard layout, shared by paint and hit-testing */
#define LIST_TOP 86
#define LIST_HEAD 30
#define ROW_H 30
#define CATEGORY_H 20
#define CATEGORY_GAP 8

/* ============================== surface ================================= */
typedef struct {
  int width, height;
  HDC dc;
  HBITMAP bitmap;
  HBITMAP old_bitmap;
  BITMAPINFO info;
} Surface;

static void surface_resize(Surface *s, int width, int height) {
  if (width < 1) width = 1;
  if (height < 1) height = 1;
  if (s->dc && s->width == width && s->height == height) return;
  if (s->bitmap) {
    SelectObject(s->dc, s->old_bitmap);
    DeleteObject(s->bitmap);
  }
  if (s->dc) DeleteDC(s->dc);
  HDC screen = GetDC(NULL);
  s->dc = CreateCompatibleDC(screen);
  ReleaseDC(NULL, screen);
  ZeroMemory(&s->info, sizeof(s->info));
  s->info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  s->info.bmiHeader.biWidth = width;
  s->info.bmiHeader.biHeight = -height;
  s->info.bmiHeader.biPlanes = 1;
  s->info.bmiHeader.biBitCount = 32;
  s->info.bmiHeader.biCompression = BI_RGB;
  void *bits = NULL;
  s->bitmap = CreateDIBSection(s->dc, &s->info, DIB_RGB_COLORS, &bits, NULL, 0);
  if (s->bitmap) s->old_bitmap = (HBITMAP)SelectObject(s->dc, s->bitmap);
  s->width = width;
  s->height = height;
}

static void surface_dispose(Surface *s) {
  if (s->bitmap) {
    SelectObject(s->dc, s->old_bitmap);
    DeleteObject(s->bitmap);
  }
  if (s->dc) DeleteDC(s->dc);
  ZeroMemory(s, sizeof(*s));
}

static void fill(Surface *s, int x, int y, int w, int h, COLORREF color) {
  HBRUSH brush = CreateSolidBrush(color);
  RECT r = {x, y, x + w, y + h};
  FillRect(s->dc, &r, brush);
  DeleteObject(brush);
}

static void fill_all(Surface *s, COLORREF color) { fill(s, 0, 0, s->width, s->height, color); }

static void stroke(Surface *s, int x, int y, int w, int h, COLORREF color) {
  fill(s, x, y, w, 1, color);
  fill(s, x, y + h - 1, w, 1, color);
  fill(s, x, y, 1, h, color);
  fill(s, x + w - 1, y, 1, h, color);
}

static Surface g_surface;

static HFONT make_font(int size, int bold, const wchar_t *face) {
  return CreateFontW(-size, 0, 0, 0, bold ? FW_SEMIBOLD : FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET, OUT_TT_PRECIS,
                     CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, FF_MODERN, face ? face : L"Consolas");
}

static int text_width(HDC dc, const wchar_t *text, HFONT font) {
  HGDIOBJ old = SelectObject(dc, font);
  SIZE size = {0, 0};
  GetTextExtentPoint32W(dc, text, (int)wcslen(text), &size);
  SelectObject(dc, old);
  return size.cx;
}

static void draw_text(Surface *s, int x, int y, const wchar_t *text, COLORREF color, HFONT font) {
  HGDIOBJ old = SelectObject(s->dc, font);
  SetBkMode(s->dc, TRANSPARENT);
  SetTextColor(s->dc, color);
  TextOutW(s->dc, x, y, text, (int)wcslen(text));
  SelectObject(s->dc, old);
}

/* ============================== scenes ================================= */
#define MAX_COLS 300
#define MAX_CELLS 30000

typedef struct {
  int type; /* 0 none */
  /* shared */
  float t;
  unsigned frame;
  /* matrix */
  float *drops, *speeds;
  int cols, rows, cell_w, cell_h;
  COLORREF head, trail[5];
  /* dvd */
  float x, y, vx, vy, w, ht;
  int color_idx, wall_hits, corner_hits;
  /* life */
  unsigned char *a, *b;
  int gw, gh, generation;
  float accum;
  /* lava */
  float bx[12], by[12], bvx[12], bvy[12], br[12];
  int blob_count;
} Scene;

static Scene g_scene;

static const unsigned short KANA[] = {0x30a2, 0x30a4, 0x30a6, 0x30a8, 0x30aa, 0x30ab, 0x30ad, 0x30af, 0x30b1,
                                      0x30b3, 0x30b5, 0x30b7, 0x30b9, 0x30bb, 0x30bd, 0x30bf, 0x30c1, 0x30c4,
                                      0x30c6, 0x30c8, 0x30ca, 0x30cb, 0x30cc, 0x30cd, 0x30ce, 0x30cf, 0x30d2,
                                      0x30d5, 0x30d8, 0x30db, 0x30de, 0x30df, 0x30e0, 0x30e1, 0x30e2, 0x30e4,
                                      0x30e6, 0x30e8, 0x30e9, 0x30ea, 0x30eb, 0x30ec, 0x30ed, 0x30ef, 0x30f3};
static const wchar_t *HEX_GLYPHS = L"0123456789ABCDEF<>[]{}/\\|=+*#$%&@";

static wchar_t random_glyph(unsigned seed) {
  seed = seed * 1664525u + 1013904223u;
  if ((seed >> 16) % 3 == 0) return (wchar_t)KANA[(seed >> 8) % (sizeof(KANA) / sizeof(KANA[0]))];
  return HEX_GLYPHS[(seed >> 4) % wcslen(HEX_GLYPHS)];
}

static void scene_free(void) {
  nb_free(g_scene.drops);
  nb_free(g_scene.speeds);
  nb_free(g_scene.a);
  nb_free(g_scene.b);
  ZeroMemory(&g_scene, sizeof(g_scene));
}

static void scene_start(int index, int width, int height) {
  scene_free();
  g_scene.t = 0;
  switch (index) {
    case S_MATRIX: {
      g_scene.type = 1;
      g_scene.cell_w = 14;
      g_scene.cell_h = 18;
      g_scene.cols = width / g_scene.cell_w;
      if (g_scene.cols > MAX_COLS) g_scene.cols = MAX_COLS;
      if (g_scene.cols < 1) g_scene.cols = 1;
      g_scene.rows = height / g_scene.cell_h + 1;
      g_scene.drops = (float *)nb_alloc(sizeof(float) * g_scene.cols);
      g_scene.speeds = (float *)nb_alloc(sizeof(float) * g_scene.cols);
      for (int i = 0; i < g_scene.cols; i++) {
        g_scene.drops[i] = (float)(rand() % (g_scene.rows + 20)) - g_scene.rows;
        g_scene.speeds[i] = 0.5f + (float)(rand() % 120) / 100.0f;
      }
      g_scene.head = RGB(0xd7, 0xff, 0xd9);
      g_scene.trail[0] = RGB(0x00, 0xff, 0x66);
      g_scene.trail[1] = RGB(0x00, 0xd4, 0x55);
      g_scene.trail[2] = RGB(0x00, 0xa8, 0x44);
      g_scene.trail[3] = RGB(0x00, 0x7a, 0x33);
      g_scene.trail[4] = RGB(0x00, 0x54, 0x24);
      break;
    }
    case S_DVD:
      g_scene.type = 2;
      g_scene.w = 170;
      g_scene.ht = 74;
      g_scene.x = width * 0.3f;
      g_scene.y = height * 0.35f;
      g_scene.vx = 3.0f;
      g_scene.vy = 2.15f;
      g_scene.color_idx = rand() % 7;
      break;
    case S_LIFE: {
      g_scene.type = 3;
      g_scene.gw = width / 9;
      g_scene.gh = height / 9;
      if (g_scene.gw > 200) g_scene.gw = 200;
      if (g_scene.gw < 4) g_scene.gw = 4;
      if (g_scene.gh > 160) g_scene.gh = 160;
      if (g_scene.gh < 4) g_scene.gh = 4;
      size_t n = (size_t)g_scene.gw * g_scene.gh;
      if (n > MAX_CELLS) n = MAX_CELLS;
      g_scene.a = (unsigned char *)nb_alloc(n);
      g_scene.b = (unsigned char *)nb_alloc(n);
      for (size_t i = 0; i < n; i++) g_scene.a[i] = (rand() % 100) < 26;
      break;
    }
    case S_LAVA:
      g_scene.type = 4;
      g_scene.blob_count = 9;
      for (int i = 0; i < g_scene.blob_count; i++) {
        g_scene.bx[i] = (float)(rand() % 1000) / 1000.0f;
        g_scene.by[i] = (float)(rand() % 1000) / 1000.0f;
        g_scene.bvx[i] = ((float)(rand() % 100) - 50) / 40000.0f;
        g_scene.bvy[i] = -0.0020f - (float)(rand() % 100) / 22000.0f;
        g_scene.br[i] = 55.0f + (float)(rand() % 70);
      }
      break;
    case S_BSOD:
      g_scene.type = 5;
      break;
    case S_CLOCK:
      g_scene.type = 6;
      break;
    default:
      break;
  }
}

static void life_step(void) {
  int w = g_scene.gw, h = g_scene.gh;
  if (!g_scene.a || !g_scene.b) return;
  for (int y = 0; y < h; y++) {
    for (int x = 0; x < w; x++) {
      int neighbours = 0;
      for (int dy = -1; dy <= 1; dy++) {
        for (int dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          neighbours += g_scene.a[((y + dy + h) % h) * w + ((x + dx + w) % w)];
        }
      }
      unsigned char alive = g_scene.a[y * w + x];
      g_scene.b[y * w + x] = (alive ? (neighbours == 2 || neighbours == 3) : neighbours == 3);
    }
  }
  unsigned char *tmp = g_scene.a;
  g_scene.a = g_scene.b;
  g_scene.b = tmp;
  g_scene.generation++;
}

static void scene_frame(Surface *s, float dt) {
  g_scene.t += dt;
  g_scene.frame++;
  HFONT mono = make_font(14, 1, NULL);
  switch (g_scene.type) {
    case 1: {
      fill_all(s, C_BG_DEEP);
      HGDIOBJ old = SelectObject(s->dc, mono);
      SetBkMode(s->dc, TRANSPARENT);
      for (int i = 0; i < g_scene.cols; i++) {
        int x = i * g_scene.cell_w;
        int head = (int)g_scene.drops[i];
        for (int k = 0; k < 13; k++) {
          int row = head - k;
          if (row < 0 || row >= g_scene.rows) continue;
          wchar_t glyph[2] = {random_glyph((unsigned)(i * 2654435761u + row * 40503u + g_scene.frame / 4)), 0};
          SetTextColor(s->dc, k == 0 ? g_scene.head : g_scene.trail[k / 3]);
          TextOutW(s->dc, x, row * g_scene.cell_h, glyph, 1);
        }
        g_scene.drops[i] += g_scene.speeds[i] * dt * 0.030f;
        if (g_scene.drops[i] > g_scene.rows + 12 && (rand() % 40) == 0) {
          g_scene.drops[i] = -4.0f;
          g_scene.speeds[i] = 0.5f + (float)(rand() % 120) / 100.0f;
        }
      }
      SelectObject(s->dc, old);
      break;
    }
    case 2: {
      static const COLORREF COLORS[7] = {RGB(0xff, 0x3b, 0x6b), RGB(0xff, 0xd9, 0x3d), RGB(0x6b, 0xff, 0x9e),
                                         RGB(0x5a, 0xd2, 0xff), RGB(0xc3, 0x8b, 0xff), RGB(0xff, 0x9f, 0x43),
                                         RGB(0xff, 0xff, 0xff)};
      fill_all(s, RGB(0x05, 0x07, 0x0a));
      float cw = (float)s->width, ch = (float)s->height;
      g_scene.x += g_scene.vx * dt * 0.06f;
      g_scene.y += g_scene.vy * dt * 0.06f;
      int hit = 0, left = 0, right = 0, top = 0, bottom = 0;
      if (g_scene.x <= 0) { g_scene.x = 0; g_scene.vx = fabsf(g_scene.vx); hit = 1; left = 1; }
      if (g_scene.x + g_scene.w >= cw) { g_scene.x = cw - g_scene.w; g_scene.vx = -fabsf(g_scene.vx); hit = 1; right = 1; }
      if (g_scene.y <= 0) { g_scene.y = 0; g_scene.vy = fabsf(g_scene.vy); hit = 1; top = 1; }
      if (g_scene.y + g_scene.ht >= ch) { g_scene.y = ch - g_scene.ht; g_scene.vy = -fabsf(g_scene.vy); hit = 1; bottom = 1; }
      if (hit) {
        g_scene.color_idx = (g_scene.color_idx + 1 + rand() % 3) % 7;
        g_scene.wall_hits++;
        if ((left || right) && (top || bottom)) g_scene.corner_hits++;
      }
      COLORREF color = COLORS[g_scene.color_idx];
      HBRUSH brush = CreateSolidBrush(color);
      HPEN pen = CreatePen(PS_SOLID, 2, color);
      HGDIOBJ ob = SelectObject(s->dc, brush);
      HGDIOBJ op = SelectObject(s->dc, pen);
      RoundRect(s->dc, (int)g_scene.x, (int)g_scene.y, (int)(g_scene.x + g_scene.w), (int)(g_scene.y + g_scene.ht), 20, 20);
      SelectObject(s->dc, ob);
      SelectObject(s->dc, op);
      DeleteObject(brush);
      DeleteObject(pen);
      HFONT big = make_font(40, 1, NULL);
      draw_text(s, (int)g_scene.x + 26, (int)g_scene.y + 16, L"DVD", C_PANEL, big);
      DeleteObject(big);
      wchar_t stats[128];
      wsprintfW(stats, L"wall hits %d   ·   corner hits %d", g_scene.wall_hits, g_scene.corner_hits);
      draw_text(s, 16, s->height - 26, stats, C_DIM, mono);
      break;
    }
    case 3: {
      fill_all(s, RGB(0x05, 0x07, 0x0a));
      g_scene.accum += dt;
      int steps = 0;
      while (g_scene.accum > 70.0f && steps < 3) {
        g_scene.accum -= 70.0f;
        life_step();
        steps++;
      }
      int cell = s->width / (g_scene.gw ? g_scene.gw : 1);
      if (cell < 3) cell = 3;
      for (int y = 0; y < g_scene.gh; y++) {
        for (int x = 0; x < g_scene.gw; x++) {
          if (!g_scene.a[y * g_scene.gw + x]) continue;
          fill(s, x * cell, y * cell, cell - 1, cell - 1,
               ((x * 7 + y * 13) % 11 == 0) ? RGB(0xd7, 0xff, 0xd9) : (((x + y) % 5 == 0) ? RGB(0x1d, 0x6b, 0x33) : C_ACCENT));
        }
      }
      wchar_t stats[96];
      wsprintfW(stats, L"gen %d   ·   B3/S23   ·   wrapping edges", g_scene.generation);
      draw_text(s, 16, s->height - 26, stats, C_ACCENT, mono);
      break;
    }
    case 4: {
      fill_all(s, RGB(0x12, 0x01, 0x0a));
      float cw = (float)s->width, ch = (float)s->height;
      for (int i = 0; i < g_scene.blob_count; i++) {
        g_scene.bvy[i] -= 0.0000040f * dt;
        g_scene.bvx[i] += ((float)(rand() % 100) - 50) / 60000.0f * dt;
        if (g_scene.by[i] < 0.25f) g_scene.bvy[i] -= 0.0000045f * dt;
        if (g_scene.by[i] > 0.75f) g_scene.bvy[i] += 0.0000040f * dt;
        g_scene.bvx[i] *= 0.995f;
        g_scene.bvy[i] *= 0.997f;
        g_scene.bx[i] += g_scene.bvx[i] * dt * 7.0f;
        g_scene.by[i] += g_scene.bvy[i] * dt * 7.0f;
        if (g_scene.bx[i] < 0.06f) { g_scene.bx[i] = 0.06f; g_scene.bvx[i] = fabsf(g_scene.bvx[i]); }
        if (g_scene.bx[i] > 0.94f) { g_scene.bx[i] = 0.94f; g_scene.bvx[i] = -fabsf(g_scene.bvx[i]); }
        if (g_scene.by[i] < 0.07f) { g_scene.by[i] = 0.07f; g_scene.bvy[i] = fabsf(g_scene.bvy[i]) * 0.5f; }
        if (g_scene.by[i] > 0.93f) { g_scene.by[i] = 0.93f; g_scene.bvy[i] = -fabsf(g_scene.bvy[i]) * 0.6f; }
      }
      /* layered ellipses approximate the additive metaball field */
      for (int layer = 8; layer >= 0; layer--) {
        int strength = 8 + (8 - layer) * 5;
        for (int i = 0; i < g_scene.blob_count; i++) {
          float cx = g_scene.bx[i] * cw;
          float cy = g_scene.by[i] * ch;
          float r = g_scene.br[i] * (0.60f + layer * 0.05f) * (ch / 720.0f);
          int red = 40 + strength * 5;
          int green = strength * 2;
          int blue = 18 + strength;
          if (red > 255) red = 255;
          if (green > 255) green = 255;
          if (blue > 255) blue = 255;
          HBRUSH brush = CreateSolidBrush(RGB(red, green, blue));
          HGDIOBJ ob = SelectObject(s->dc, brush);
          HGDIOBJ op = SelectObject(s->dc, GetStockObject(NULL_PEN));
          Ellipse(s->dc, (int)(cx - r), (int)(cy - r), (int)(cx + r), (int)(cy + r));
          SelectObject(s->dc, ob);
          SelectObject(s->dc, op);
          DeleteObject(brush);
        }
      }
      draw_text(s, 16, s->height - 26, L"lava lamp · heat speed 1.0×", RGB(0xff, 0x8a, 0x3d), mono);
      break;
    }
    case 5: {
      fill_all(s, RGB(0x00, 0x78, 0xd7));
      int x = s->width / 12;
      int y = s->height / 6;
      HFONT face = make_font((int)(s->height * 0.11), 0, L"Segoe UI");
      draw_text(s, x, y, L":(", RGB(0xff, 0xff, 0xff), face);
      DeleteObject(face);
      HFONT body = make_font(17, 0, L"Segoe UI");
      draw_text(s, x, y + (int)(s->height * 0.17), L"Your PC ran into a problem and needs to restart. We're", RGB(0xff, 0xff, 0xff), body);
      draw_text(s, x, y + (int)(s->height * 0.17) + 24, L"just collecting some error info, and then we'll restart.", RGB(0xff, 0xff, 0xff), body);
      int percent = (int)(g_scene.t / 60.0f) % 100;
      wchar_t pct[32];
      wsprintfW(pct, L"%d%% complete", percent);
      draw_text(s, x, y + (int)(s->height * 0.34), pct, RGB(0xff, 0xff, 0xff), body);
      DeleteObject(body);
      HFONT small = make_font(13, 0, L"Segoe UI");
      int by = s->height - (int)(s->height * 0.24);
      draw_text(s, x, by, L"For more information about this issue and possible fixes, visit", RGB(0xd6, 0xe8, 0xf7), small);
      draw_text(s, x, by + 19, L"https://www.windows.com/stopcode", RGB(0xd6, 0xe8, 0xf7), small);
      draw_text(s, x, by + 48, L"If you call a support person, give them this info:", RGB(0xd6, 0xe8, 0xf7), small);
      draw_text(s, x, by + 67, L"Stop code: CRITICAL_PROCESS_DIED", RGB(0xff, 0xff, 0xff), small);
      draw_text(s, x, by + 86, L"prank rendered locally · ESC returns to reality", RGB(0x9d, 0xc8, 0xea), small);
      DeleteObject(small);
      break;
    }
    case 6: {
      fill_all(s, RGB(0x04, 0x06, 0x0a));
      SYSTEMTIME st;
      GetLocalTime(&st);
      int size = (int)(s->height * 0.24);
      int cx = s->width / 2;
      HFONT hh = make_font(size, 1, NULL);
      wchar_t left[16], right[16];
      wsprintfW(left, L"%02d", st.wHour);
      wsprintfW(right, L"%02d", st.wMinute);
      int lw = text_width(s->dc, left, hh);
      int cw2 = text_width(s->dc, L":", hh);
      int rw = text_width(s->dc, right, hh);
      int total = lw + cw2 + rw + 24;
      int x = cx - total / 2;
      int y = s->height / 2 - size / 2;
      draw_text(s, x, y, left, C_FG_STRONG, hh);
      draw_text(s, x + lw + 12, y, L":", C_ACCENT, hh);
      draw_text(s, x + lw + cw2 + 24, y, right, C_FG_STRONG, hh);
      DeleteObject(hh);
      HFONT secs = make_font((int)(size * 0.34), 0, NULL);
      wchar_t sss[16];
      wsprintfW(sss, L"%02d", st.wSecond);
      draw_text(s, x + total + 10, y + (int)(size * 0.52), sss, C_ACCENT, secs);
      DeleteObject(secs);
      HFONT date = make_font(15, 0, NULL);
      wchar_t datestr[64];
      wsprintfW(datestr, L"%04d-%02d-%02d   ·   %02d:%02d:%02d", st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
      int dw = text_width(s->dc, datestr, date);
      draw_text(s, cx - dw / 2, y + (int)(size * 1.35), datestr, C_MUTED, date);
      DeleteObject(date);
      /* orbit */
      float phase = (float)((GetTickCount() / 8) % 1000) / 1000.0f;
      int radius = (int)(sinf(phase * 6.2831853f) * size * 0.28f) + size * 2;
      HBRUSH b = CreateSolidBrush(C_PANEL2);
      HGDIOBJ ob = SelectObject(s->dc, b);
      HGDIOBJ op = SelectObject(s->dc, GetStockObject(NULL_PEN));
      Ellipse(s->dc, cx - radius, s->height / 2 - radius / 3, cx + radius, s->height / 2 + radius / 3);
      SelectObject(s->dc, ob);
      SelectObject(s->dc, op);
      DeleteObject(b);
      break;
    }
    default:
      break;
  }
  DeleteObject(mono);
}

/* ============================== app state =============================== */
typedef struct {
  HWND hwnd;
  int portable;
  int scene;          /* -1 = dashboard, otherwise SCENES index */
  int fullscreen;
  int selected_module; /* index into MODULES */
  int hover_module;
  int scroll;
  int pressed_action;
  int autostart;
  char *exe_path;
  char *exe_dir;
  unsigned long last_tick;
  HFONT f_small, f_label, f_body, f_bold, f_title, f_mono;
} App;

static App g_app;

static int list_view_height(int surface_height);
static int module_top(int index);
static int list_max_scroll(int surface_height);

/** Scroll just enough to keep the selected module fully visible. */
static void ensure_selection_visible(void) {
  int view_h = list_view_height(g_surface.height);
  if (view_h <= 0) return;
  int top = module_top(g_app.selected_module);
  int bottom = top + ROW_H;
  if (top - g_app.scroll < 0) g_app.scroll = top;
  if (bottom - g_app.scroll > view_h) g_app.scroll = bottom - view_h;
  int max_scroll = list_max_scroll(g_surface.height);
  if (g_app.scroll > max_scroll) g_app.scroll = max_scroll;
  if (g_app.scroll < 0) g_app.scroll = 0;
}

static void select_module(int index) {
  g_app.selected_module = index;
  ensure_selection_visible();
  InvalidateRect(g_app.hwnd, NULL, FALSE);
}

static void app_status(const wchar_t *text) {
  wchar_t buffer[512];
  wsprintfW(buffer, L"  %ls", text);
  SetWindowTextW(g_app.hwnd, buffer);
}

static char *app_asset_path(const char *name) {
  char buffer[1024];
  _snprintf(buffer, sizeof(buffer), "%s\\%s", g_app.exe_dir ? g_app.exe_dir : ".", name);
  return nb_strdup(buffer);
}

static void app_ensure_assets(void) {
  /* extract the single-file app next to the exe if it is missing, so "open in
   * browser" and "save portable copy" always have something real to point at */
  char *html = app_asset_path("nullbox.html");
  if (html && !nb_file_exists(html)) nb_extract_resource_to_file(NB_RC_INDEX, html);
  nb_free(html);
  char *notes = app_asset_path("README.txt");
  if (notes && !nb_file_exists(notes)) nb_extract_resource_to_file(NB_RC_NOTES, notes);
  nb_free(notes);
}

static void app_open_route(const char *route) {
  const char *suffix = (route && *route) ? route : "#/profile";
  char *html = app_asset_path("nullbox.html");
  if (!html) return;
  char url[2048];
  _snprintf(url, sizeof(url), "file:///%s%s", html, suffix);
  for (char *p = url; *p; p++) {
    if (*p == '\\') *p = '/';
  }
  nb_open_url(url);
  nb_free(html);
}

static void app_save_portable(void) {
  wchar_t file[MAX_PATH];
  lstrcpynW(file, L"nullbox.html", MAX_PATH);
  OPENFILENAMEW ofn;
  ZeroMemory(&ofn, sizeof(ofn));
  ofn.lStructSize = sizeof(ofn);
  ofn.hwndOwner = g_app.hwnd;
  ofn.lpstrFilter = L"HTML page (*.html)\0*.html\0All files (*.*)\0*.*\0";
  ofn.lpstrFile = file;
  ofn.nMaxFile = MAX_PATH;
  ofn.lpstrDefExt = L"html";
  ofn.lpstrTitle = L"Save a portable, self-contained copy of nullbox";
  ofn.Flags = OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST;
  if (!GetSaveFileNameW(&ofn)) return;
  char *utf8 = nb_wide_to_utf8(file);
  if (utf8 && nb_extract_resource_to_file(NB_RC_INDEX, utf8)) {
    wchar_t message[1024];
    wsprintfW(message,
              L"Saved a complete, self-contained copy to:\n\n%ls\n\n"
              L"Double-click it on any machine — no install, no server, no network needed. "
              L"It is the full app, identical to the one in your browser.",
              file);
    nb_show_info(L"nullbox — portable copy saved", message);
  } else {
    nb_show_error(L"nullbox", L"Could not write that file. Try a different folder.");
  }
  nb_free(utf8);
}

static HMENU app_menu(void);

static void app_set_autostart(int enabled) {
  char args[128];
  _snprintf(args, sizeof(args), "%s", g_app.scene >= 0 ? "/screensaver" : "");
  nb_set_autostart(enabled, g_app.exe_path, args);
  nb_prefs_set("autostart", enabled ? "1" : "0");
  g_app.autostart = enabled;
  HMENU menu = app_menu();
  SetMenu(g_app.hwnd, menu);
  DrawMenuBar(g_app.hwnd);
  InvalidateRect(g_app.hwnd, NULL, FALSE);
}

static void app_toggle_fullscreen(void) {
  static WINDOWPLACEMENT saved;
  static LONG style = 0;
  if (!g_app.fullscreen) {
    saved.length = sizeof(saved);
    GetWindowPlacement(g_app.hwnd, &saved);
    style = GetWindowLongW(g_app.hwnd, GWL_STYLE);
    MONITORINFO mi;
    mi.cbSize = sizeof(mi);
    if (GetMonitorInfoW(MonitorFromWindow(g_app.hwnd, MONITOR_DEFAULTTOPRIMARY), &mi)) {
      SetWindowLongW(g_app.hwnd, GWL_STYLE, style & ~WS_OVERLAPPEDWINDOW);
      SetWindowPos(g_app.hwnd, HWND_TOP, mi.rcMonitor.left, mi.rcMonitor.top, mi.rcMonitor.right - mi.rcMonitor.left,
                   mi.rcMonitor.bottom - mi.rcMonitor.top, SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
    }
    g_app.fullscreen = 1;
  } else {
    SetWindowLongW(g_app.hwnd, GWL_STYLE, style);
    SetWindowPlacement(g_app.hwnd, &saved);
    SetWindowPos(g_app.hwnd, NULL, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
    g_app.fullscreen = 0;
  }
}

static void app_start_scene(int index) {
  if (index < 0 || index >= SCENE_COUNT) return;
  RECT rc;
  GetClientRect(g_app.hwnd, &rc);
  surface_resize(&g_surface, rc.right - rc.left, rc.bottom - rc.top);
  scene_start(index, g_surface.width, g_surface.height);
  g_app.scene = index;
  g_app.last_tick = GetTickCount();
  KillTimer(g_app.hwnd, NB_TIMER_ANIM);
  SetTimer(g_app.hwnd, NB_TIMER_ANIM, 16, NULL);
  wchar_t status[256];
  wchar_t wide[128];
  MultiByteToWideChar(CP_UTF8, 0, SCENE_NAMES[index], -1, wide, 128);
  wsprintfW(status, L"%ls   ·   ESC returns to the dashboard   ·   F11 fullscreen", wide);
  app_status(status);
  InvalidateRect(g_app.hwnd, NULL, FALSE);
}

static void app_stop_scene(void) {
  KillTimer(g_app.hwnd, NB_TIMER_ANIM);
  g_app.scene = -1;
  wchar_t status[256];
  wsprintfW(status, L"%d modules   ·   arrow keys select   ·   Enter opens   ·   Ctrl+B full app in browser", MODULE_COUNT);
  app_status(status);
  InvalidateRect(g_app.hwnd, NULL, FALSE);
}

/* ============================ dashboard paint ============================ */

/* hit boxes for the detail panel, rebuilt on every paint so clicks land on
 * exactly what is drawn */
static RECT g_action_rect[4];
static RECT g_screensaver_rect[SCENE_COUNT];
static int g_screensaver_rect_count;
static int g_action_ids[4];
static int g_action_rect_count;

static void paint_header(Surface *s) {
  fill_all(s, C_BG);
  fill(s, 0, 0, s->width, 44, C_PANEL);
  fill(s, 0, 43, s->width, 1, C_BORDER);

  HFONT brand = g_app.f_bold;
  draw_text(s, 14, 12, L"nullbox", C_FG_STRONG, brand);
  int w = text_width(s->dc, L"nullbox", brand);
  draw_text(s, 14 + w, 12, L"://os", C_DIM, brand);
  int w2 = text_width(s->dc, L"://os", brand);
  HFONT tiny = g_app.f_small;
  draw_text(s, 14 + w + w2 + 8, 15, L"v1.0.0  ·  native launcher", C_DIM, tiny);

  /* right-aligned hint */
  const wchar_t *hint = L"Ctrl+K palette  ·  F11 fullscreen  ·  F1 read me";
  int hw = text_width(s->dc, hint, tiny);
  draw_text(s, s->width - hw - 14, 15, hint, C_DIM, tiny);

  /* sub bar with the three facts */
  fill(s, 0, 44, s->width, 26, C_PANEL2);
  fill(s, 0, 69, s->width, 1, C_BORDER_SOFT);
  draw_text(s, 14, 49, L"100% Client-Side  ·  Zero Uploads  ·  Offline Ready  ·  Ad-free", C_ACCENT, tiny);
  wchar_t right[256];
  char *installed_note = g_app.portable ? nb_strdup("portable mode — settings live next to the exe")
                                        : nb_strdup("installed in %LOCALAPPDATA%\\Programs\\nullbox");
  MultiByteToWideChar(CP_UTF8, 0, installed_note, -1, right, 256);
  nb_free(installed_note);
  int rw = text_width(s->dc, right, tiny);
  draw_text(s, s->width - rw - 14, 49, right, C_MUTED, tiny);
}

/* the list is taller than the window, so it scrolls: one shared layout pass
 * measures it, then paint, hit-testing and scrolling all use the same numbers */
static int list_width(int surface_width) {
  int list_w = (surface_width * 4) / 10;
  if (list_w < 330) list_w = 330;
  if (list_w > surface_width - 300) list_w = surface_width - 300;
  return list_w;
}

static int list_view_height(int surface_height) { return surface_height - LIST_TOP - 26 - 30; }

static int list_content_height(void) {
  int height = 0;
  const char *last_category = "";
  for (int i = 0; i < MODULE_COUNT; i++) {
    if (i == 0 || strcmp(last_category, MODULES[i].category) != 0) {
      if (i > 0) height += CATEGORY_GAP;
      height += CATEGORY_H;
      last_category = MODULES[i].category;
    }
    height += ROW_H;
  }
  return height;
}

static int list_max_scroll(int surface_height) {
  int overflow = list_content_height() - list_view_height(surface_height);
  return overflow > 0 ? overflow : 0;
}

/** Top of module `index` in content coordinates. */
static int module_top(int index) {
  int y = 0;
  const char *last_category = "";
  for (int i = 0; i < index; i++) {
    if (i == 0 || strcmp(last_category, MODULES[i].category) != 0) {
      if (i > 0) y += CATEGORY_GAP;
      y += CATEGORY_H;
      last_category = MODULES[i].category;
    }
    y += ROW_H;
  }
  if (index == 0 || strcmp(last_category, MODULES[index].category) != 0) {
    if (index > 0) y += CATEGORY_GAP;
    y += CATEGORY_H;
  }
  return y;
}

/** Module under a window point, or -1. */
static int module_at(int x, int y) {
  if (x >= list_width(g_surface.width)) return -1;
  int local = y - (LIST_TOP + LIST_HEAD) + g_app.scroll;
  if (y < LIST_TOP + LIST_HEAD || local < 0) return -1;
  for (int i = 0; i < MODULE_COUNT; i++) {
    int top = module_top(i);
    if (local >= top - 3 && local < top + ROW_H - 7) return i;
  }
  return -1;
}

static void paint_list(Surface *s) {
  int list_w = list_width(s->width);
  int view_h = list_view_height(s->height);

  fill(s, 0, LIST_TOP, list_w, s->height - LIST_TOP - 26, C_PANEL);
  fill(s, list_w - 1, LIST_TOP, 1, s->height - LIST_TOP - 26, C_BORDER_SOFT);
  fill(s, 0, LIST_TOP + LIST_HEAD - 1, list_w, 1, C_BORDER_SOFT);

  draw_text(s, 14, LIST_TOP + 8, L"EXPLORER", C_DIM, g_app.f_small);
  wchar_t count[32];
  wsprintfW(count, L"%d modules", MODULE_COUNT);
  draw_text(s, list_w - text_width(s->dc, count, g_app.f_small) - 14, LIST_TOP + 8, count, C_DIM, g_app.f_small);

  /* clip the rows to the list viewport */
  HRGN clip = CreateRectRgn(0, LIST_TOP + LIST_HEAD, list_w - 1, LIST_TOP + LIST_HEAD + view_h);
  SelectClipRgn(s->dc, clip);

  const char *last_category = "";
  wchar_t last_drawn[96] = {0};
  for (int i = 0; i < MODULE_COUNT; i++) {
    const Module *m = &MODULES[i];
    int top = module_top(i);
    int y = LIST_TOP + LIST_HEAD + top - g_app.scroll;
    if (i == 0 || strcmp(last_category, m->category) != 0) {
      wchar_t folder[96];
      MultiByteToWideChar(CP_UTF8, 0, m->category, -1, folder, 96);
      wchar_t label[128];
      wsprintfW(label, L"▸ %ls/", folder);
      if (y > LIST_TOP + LIST_HEAD - CATEGORY_H && y < LIST_TOP + LIST_HEAD + view_h) {
        draw_text(s, 14, y, label, C_WARN, g_app.f_small);
        lstrcpynW(last_drawn, label, 96);
      }
      y += CATEGORY_H;
      last_category = m->category;
    }
    int selected = (i == g_app.selected_module);
    int hovered = (i == g_app.hover_module);
    if (y + ROW_H > LIST_TOP + LIST_HEAD && y < LIST_TOP + LIST_HEAD + view_h) {
      if (selected) fill(s, 0, y - 3, list_w, ROW_H - 4, RGB(0x14, 0x2b, 0x1c));
      else if (hovered) fill(s, 0, y - 3, list_w, ROW_H - 4, C_PANEL2);
      if (selected) fill(s, 0, y - 3, 2, ROW_H - 4, C_ACCENT);

      wchar_t name[160], file[160];
      MultiByteToWideChar(CP_UTF8, 0, m->name, -1, name, 160);
      MultiByteToWideChar(CP_UTF8, 0, m->file, -1, file, 160);
      /* keep the long names out of the file-name gutter */
      int gutter = text_width(s->dc, file, g_app.f_small) + 14;
      int name_limit = list_w - 26 - gutter;
      wchar_t trimmed[160];
      lstrcpynW(trimmed, name, 160);
      if (text_width(s->dc, name, g_app.f_body) > name_limit) {
        size_t len = wcslen(trimmed);
        while (len > 4 && text_width(s->dc, trimmed, g_app.f_body) > name_limit - 10) trimmed[--len] = 0;
        lstrcatW(trimmed, L"\u2026");
      }
      draw_text(s, 26, y, trimmed, selected ? C_ACCENT : C_FG, g_app.f_body);
      draw_text(s, list_w - gutter + 2, y + 2, file, C_DIM, g_app.f_small);
    }
  }
  SelectClipRgn(s->dc, NULL);
  DeleteObject(clip);
  (void)last_drawn;

  int max_scroll = list_max_scroll(s->height);
  if (max_scroll > 0) {
    int track_top = LIST_TOP + LIST_HEAD;
    int thumb_h = view_h * view_h / list_content_height();
    if (thumb_h < 28) thumb_h = 28;
    int thumb_top = track_top + (view_h - thumb_h) * g_app.scroll / max_scroll;
    fill(s, list_w - 7, track_top + 2, 3, view_h - 4, C_PANEL2);
    fill(s, list_w - 8, thumb_top, 5, thumb_h, RGB(0x3a, 0x46, 0x58));
  }
}

static void paint_detail(Surface *s) {
  int list_w = list_width(s->width);
  int x = list_w + 22;
  int y = LIST_TOP + 14;
  int max_w = s->width - x - 22;
  if (max_w < 120) return;

  const Module *m = &MODULES[g_app.selected_module];
  wchar_t title[192], file[192], category[64], summary[512];
  MultiByteToWideChar(CP_UTF8, 0, m->name, -1, title, 192);
  MultiByteToWideChar(CP_UTF8, 0, m->file, -1, file, 192);
  MultiByteToWideChar(CP_UTF8, 0, m->category, -1, category, 64);
  MultiByteToWideChar(CP_UTF8, 0, m->summary, -1, summary, 512);

  draw_text(s, x, y, title, C_FG_STRONG, g_app.f_title);
  y += 30;
  wchar_t path[256];
  wsprintfW(path, L"~/nullbox/%ls", file);
  draw_text(s, x, y, path, C_ACCENT, g_app.f_small);
  y += 22;

  /* summary, soft-wrapped by hand */
  HFONT body = g_app.f_body;
  wchar_t line[512];
  int line_len = 0;
  const wchar_t *p = summary;
  int max_chars = max_w / 7;
  if (max_chars < 10) max_chars = 10;
  while (*p && y < s->height - 220) {
    int take = 0;
    while (p[take] && p[take] != L'\n' && take < max_chars) take++;
    if (p[take] && p[take] != L'\n') {
      int back = take;
      while (back > 0 && p[back] != L' ') back--;
      if (back > 0) take = back;
    }
    line_len = take;
    wcsncpy(line, p, line_len);
    line[line_len] = 0;
    draw_text(s, x, y, line, C_MUTED, body);
    y += 20;
    p += take;
    while (*p == L' ') p++;
  }
  y += 10;

  /* actions */
  int button_w = 188, button_h = 30;
  struct Action {
    const wchar_t *label;
    int id;
    int primary;
  } actions[4];
  int action_count = 0;
  actions[action_count].label = L"Open in browser";
  actions[action_count].id = IDM_LAUNCH_MODULE;
  actions[action_count].primary = 1;
  action_count++;
  if (m->has_scene >= 0) {
    actions[action_count].label = L"Run screensaver";
    actions[action_count].id = IDM_RUN_SCENE;
    actions[action_count].primary = 0;
    action_count++;
    actions[action_count].label = L"Copy wallpaper URL";
    actions[action_count].id = IDM_COPY_WALL;
    actions[action_count].primary = 0;
    action_count++;
  }
  actions[action_count].label = L"Save portable copy…";
  actions[action_count].id = IDM_SAVE_PORTABLE;
  actions[action_count].primary = 0;
  action_count++;

  g_action_rect_count = 0;
  for (int i = 0; i < action_count; i++) {
    int bx = x + (i % 2) * (button_w + 10);
    int by = y + (i / 2) * (button_h + 8);
    if (g_action_rect_count < 4) {
      g_action_rect[g_action_rect_count].left = bx;
      g_action_rect[g_action_rect_count].top = by;
      g_action_rect[g_action_rect_count].right = bx + button_w;
      g_action_rect[g_action_rect_count].bottom = by + button_h;
      g_action_ids[g_action_rect_count] = actions[i].id;
      g_action_rect_count++;
    }
    if (actions[i].primary) {
      fill(s, bx, by, button_w, button_h, i == g_app.pressed_action ? RGB(0x2b, 0x5a, 0x36) : RGB(0x1b, 0x3a, 0x24));
      stroke(s, bx, by, button_w, button_h, C_ACCENT);
    } else {
      fill(s, bx, by, button_w, button_h, C_PANEL2);
      stroke(s, bx, by, button_w, button_h, C_BORDER);
    }
    draw_text(s, bx + 12, by + 7, actions[i].label, actions[i].primary ? C_ACCENT : C_FG, g_app.f_body);
  }
  y += ((action_count + 1) / 2) * (button_h + 8) + 16;

  /* screensaver strip */
  draw_text(s, x, y, L"SCREENSAVERS — run natively, or press F11", C_DIM, g_app.f_small);
  y += 22;
  g_screensaver_rect_count = 0;
  for (int i = 0; i < SCENE_COUNT; i++) {
    int cw = (max_w - 2 * 8) / 3;
    int cx = x + (i % 3) * (cw + 8);
    int cy = y + (i / 3) * 34;
    if (g_screensaver_rect_count < SCENE_COUNT) {
      g_screensaver_rect[g_screensaver_rect_count].left = cx;
      g_screensaver_rect[g_screensaver_rect_count].top = cy;
      g_screensaver_rect[g_screensaver_rect_count].right = cx + cw;
      g_screensaver_rect[g_screensaver_rect_count].bottom = cy + 28;
      g_screensaver_rect_count++;
    }
    fill(s, cx, cy, cw, 28, (i == m->has_scene) ? RGB(0x14, 0x2b, 0x1c) : C_PANEL2);
    stroke(s, cx, cy, cw, 28, (i == m->has_scene) ? C_ACCENT : C_BORDER);
    wchar_t name[96];
    MultiByteToWideChar(CP_UTF8, 0, SCENE_NAMES[i], -1, name, 96);
    const wchar_t *shortname = name;
    draw_text(s, cx + 10, cy + 6, shortname, (i == m->has_scene) ? C_ACCENT : C_FG, g_app.f_small);
  }
  y += 2 * 34 + 10;

  if (y < s->height - 60) {
    draw_text(s, x, y, L"The full app — all 18 modules — runs in your browser from the copy bundled inside this EXE.",
              C_DIM, g_app.f_small);
  }
}

static void paint_status(Surface *s) {
  int y = s->height - 26;
  fill(s, 0, y, s->width, 26, C_PANEL2);
  fill(s, 0, y, s->width, 1, C_BORDER);
  draw_text(s, 12, y + 6, L"● 100% Client-Side   •  Zero Uploads   •  Offline Ready", C_ACCENT, g_app.f_small);
  wchar_t right[256];
  wsprintfW(right, L"%ls  ·  portable: %ls  ·  autostart: %ls",
            g_app.portable ? L"portable build" : L"installed",
            g_app.exe_dir ? L"assets extracted" : L"embedded",
            g_app.autostart ? L"on" : L"off");
  int w = text_width(s->dc, right, g_app.f_small);
  draw_text(s, s->width - w - 12, y + 6, right, C_DIM, g_app.f_small);
}

static void app_paint(HWND hwnd) {
  RECT rc;
  GetClientRect(hwnd, &rc);
  int width = rc.right - rc.left;
  int height = rc.bottom - rc.top;
  if (width <= 0 || height <= 0) return;
  surface_resize(&g_surface, width, height);

  PAINTSTRUCT ps;
  HDC target = BeginPaint(hwnd, &ps);

  if (g_app.scene >= 0) {
    surface_resize(&g_surface, width, height);
    scene_frame(&g_surface, 16.0f);
  } else {
    paint_header(&g_surface);
    paint_list(&g_surface);
    paint_detail(&g_surface);
    paint_status(&g_surface);
  }
  BitBlt(target, 0, 0, width, height, g_surface.dc, 0, 0, SRCCOPY);
  EndPaint(hwnd, &ps);
}

/* ============================== commands ================================ */
static void app_run_module_action(void) {
  const Module *m = &MODULES[g_app.selected_module];
  char route[256];
  if (m->has_scene >= 0) {
    _snprintf(route, sizeof(route), "#/tool/%s", m->id);
  } else {
    _snprintf(route, sizeof(route), "#/tool/%s", m->id);
  }
  app_open_route(route);
}

static void app_copy_wallpaper_url(void) {
  const Module *m = &MODULES[g_app.selected_module];
  if (m->has_scene < 0) return;
  char *html = app_asset_path("nullbox.html");
  if (!html) return;
  char url[2048];
  _snprintf(url, sizeof(url), "file:///%s#/wall/%s", html, SCENE_ROUTES[m->has_scene]);
  for (char *p = url; *p; p++) {
    if (*p == '\\') *p = '/';
  }
  wchar_t *wide = NULL;
  nb_utf8_to_wide(url, -1, &wide);
  if (wide) {
    if (OpenClipboard(g_app.hwnd)) {
      EmptyClipboard();
      size_t bytes = (wcslen(wide) + 1) * sizeof(wchar_t);
      HGLOBAL mem = GlobalAlloc(GMEM_MOVEABLE, bytes);
      if (mem) {
        void *dest = GlobalLock(mem);
        memcpy(dest, wide, bytes);
        GlobalUnlock(mem);
        SetClipboardData(CF_UNICODETEXT, mem);
      }
      CloseClipboard();
    }
    wchar_t message[1024];
    wsprintfW(message,
              L"Wallpaper URL copied:\n\n%ls\n\nPaste it into Lively Wallpaper or Wallpaper Engine and the "
              L"screensaver runs borderless, with no chrome.",
              wide);
    nb_show_info(L"nullbox — wallpaper URL", message);
    nb_free(wide);
  }
  nb_free(html);
}

static void app_about(void) {
  wchar_t message[1200];
  wsprintfW(message,
            L"nullbox:os  (native launcher)\nversion %ls\n\n"
            L"A 100% client-side developer IDE and screensaver suite.\n"
            L"18 modules, zero backend, zero uploads, ad-free.\n\n"
            L"This window is a native Win32 shell: it launches the bundled web app in your "
            L"browser and renders six screensavers natively with GDI.\n\n"
            L"The complete application ships inside this EXE as a single HTML file — "
            L"File ▸ Save portable copy writes it out for any machine.",
            NB_VERSION);
  nb_show_info(L"About nullbox", message);
}

static void app_readme(void) {
  char *readme = app_asset_path("README.txt");
  if (readme && nb_file_exists(readme)) {
    nb_launch(readme, NULL, 0);
  } else {
    nb_show_info(L"nullbox — read me",
                 L"Press Ctrl+B to open the full app, or File ▸ Save portable copy for a "
                 L"single-file build you can run anywhere.\n\n"
                 L"Screensavers: the View menu, or Ctrl+1 … Ctrl+6. Press ESC to return.\n"
                 L"Wallpaper mode: pick a screensaver ▸ Copy wallpaper URL.");
  }
  nb_free(readme);
}

/* ============================ window plumbing =========================== */
static LRESULT CALLBACK app_proc(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam) {
  switch (message) {
    case WM_CREATE: {
      g_app.hwnd = hwnd;
      g_app.f_small = make_font(11, 0, NULL);
      g_app.f_body = make_font(13, 0, NULL);
      g_app.f_bold = make_font(14, 1, NULL);
      g_app.f_title = make_font(20, 1, NULL);
      g_app.f_mono = make_font(12, 0, NULL);
      SetTimer(hwnd, NB_TIMER_ANIM + 1, 500, NULL); /* clock refresh on dashboard */
      return 0;
    }
    case WM_ERASEBKGND:
      return 1;
    case WM_PAINT:
      app_paint(hwnd);
      return 0;
    case WM_SIZE:
      surface_resize(&g_surface, LOWORD(lparam), HIWORD(lparam));
      if (g_app.scene >= 0) scene_start(g_app.scene, LOWORD(lparam), HIWORD(lparam));
      InvalidateRect(hwnd, NULL, FALSE);
      return 0;
    case WM_TIMER:
      if (wparam == NB_TIMER_ANIM) {
        if (g_app.scene >= 0) InvalidateRect(hwnd, NULL, FALSE);
      } else if (wparam == NB_TIMER_ANIM + 1) {
        if (g_app.scene < 0) InvalidateRect(hwnd, NULL, FALSE);
      }
      return 0;
    case WM_MOUSEMOVE: {
      int index = module_at(GET_X_LPARAM(lparam), GET_Y_LPARAM(lparam));
      if (index != g_app.hover_module) {
        g_app.hover_module = index;
        if (g_app.scene < 0) InvalidateRect(hwnd, NULL, FALSE);
      }
      return 0;
    }
    case WM_MOUSEWHEEL: {
      if (g_app.scene >= 0) return 0;
      int delta = GET_WHEEL_DELTA_WPARAM(wparam) / WHEEL_DELTA;
      g_app.scroll -= delta * ROW_H * 3;
      int max_scroll = list_max_scroll(g_surface.height);
      if (g_app.scroll > max_scroll) g_app.scroll = max_scroll;
      if (g_app.scroll < 0) g_app.scroll = 0;
      InvalidateRect(hwnd, NULL, FALSE);
      return 0;
    }
    case WM_LBUTTONDOWN: {
      if (g_app.scene >= 0) return 0;
      POINT pt = {GET_X_LPARAM(lparam), GET_Y_LPARAM(lparam)};
      int index = module_at(pt.x, pt.y);
      if (index >= 0) {
        if (g_app.selected_module == index) {
          app_run_module_action(); /* second click opens, like a file list */
        } else {
          select_module(index);
        }
        return 0;
      }
      /* action buttons in the detail panel */
      /* hit boxes are rebuilt during paint, so make sure a frame exists first */
      UpdateWindow(hwnd);
      for (int i = 0; i < g_screensaver_rect_count && i < SCENE_COUNT; i++) {
        if (PtInRect(&g_screensaver_rect[i], pt)) {
          app_start_scene(i);
          return 0;
        }
      }
      for (int i = 0; i < g_action_rect_count; i++) {
        if (PtInRect(&g_action_rect[i], pt)) {
          int id = g_action_ids[i];
          g_app.pressed_action = i;
          RedrawWindow(hwnd, NULL, NULL, RDW_INVALIDATE | RDW_UPDATENOW);
          SendMessageW(hwnd, WM_COMMAND, (WPARAM)id, 0);
          g_app.pressed_action = -1;
          RedrawWindow(hwnd, NULL, NULL, RDW_INVALIDATE | RDW_UPDATENOW);
          return 0;
        }
      }
      return 0;
    }
    case WM_KEYDOWN: {
      if (g_app.scene >= 0) {
        if (wparam == VK_ESCAPE) app_stop_scene();
        else if (wparam == VK_F11) app_toggle_fullscreen();
        else if (wparam == VK_SPACE) g_app.scene = g_app.scene;
        return 0;
      }
      switch (wparam) {
        case VK_UP:
          select_module((g_app.selected_module + MODULE_COUNT - 1) % MODULE_COUNT);
          return 0;
        case VK_DOWN:
          select_module((g_app.selected_module + 1) % MODULE_COUNT);
          return 0;
        case VK_HOME:
          select_module(0);
          return 0;
        case VK_END:
          select_module(MODULE_COUNT - 1);
          return 0;
        case VK_RETURN:
          app_run_module_action();
          return 0;
        default:
          break;
      }
      return 0;
    }
    case WM_COMMAND: {
      int id = LOWORD(wparam);
      if (id >= IDM_SCENE_BASE && id < IDM_SCENE_BASE + SCENE_COUNT) {
        app_start_scene(id - IDM_SCENE_BASE);
        return 0;
      }
      switch (id) {
        case IDM_LAUNCH: app_open_route("#/profile"); return 0;
        case IDM_LAUNCH_MODULE: app_run_module_action(); return 0;
        case IDM_RUN_SCENE: app_start_scene(MODULES[g_app.selected_module].has_scene); return 0;
        case IDM_COPY_WALL: app_copy_wallpaper_url(); return 0;
        case IDM_SAVE_PORTABLE: app_save_portable(); return 0;
        case IDM_DASHBOARD: app_stop_scene(); return 0;
        case IDM_FULLSCREEN: app_toggle_fullscreen(); return 0;
        case IDM_AUTOSTART:
          app_set_autostart(!g_app.autostart);
          return 0;
        case IDM_SHOW_HTML: {
          char *html = app_asset_path("nullbox.html");
          if (html) nb_launch(html, NULL, 0);
          nb_free(html);
          return 0;
        }
        case IDM_OPEN_FOLDER: {
          char folder[1024];
          _snprintf(folder, sizeof(folder), "%s", g_app.exe_dir ? g_app.exe_dir : ".");
          nb_open_folder(folder);
          return 0;
        }
        case IDM_README: app_readme(); return 0;
        case IDM_ABOUT: app_about(); return 0;
        case IDM_EXIT: DestroyWindow(hwnd); return 0;
        default: return 0;
      }
    }
    case WM_CLOSE:
      DestroyWindow(hwnd);
      return 0;
    case WM_DESTROY:
      KillTimer(hwnd, NB_TIMER_ANIM);
      KillTimer(hwnd, NB_TIMER_ANIM + 1);
      scene_free();
      surface_dispose(&g_surface);
      PostQuitMessage(0);
      return 0;
    default:
      break;
  }
  return DefWindowProcW(hwnd, message, wparam, lparam);
}

/* ============================ accelerators ============================== */
static HACCEL app_accelerators(void) {
  ACCEL entries[] = {
      {FVIRTKEY | FCONTROL, 'B', IDM_LAUNCH},
      {FVIRTKEY | FCONTROL, 'S', IDM_SAVE_PORTABLE},
      {FVIRTKEY | FCONTROL, 'K', IDM_LAUNCH},
      {FVIRTKEY | FCONTROL, 'O', IDM_OPEN_FOLDER},
      {FVIRTKEY | FCONTROL, 'W', IDM_DASHBOARD},
      {FVIRTKEY | FCONTROL, '1', IDM_SCENE_BASE + 0},
      {FVIRTKEY | FCONTROL, '2', IDM_SCENE_BASE + 1},
      {FVIRTKEY | FCONTROL, '3', IDM_SCENE_BASE + 2},
      {FVIRTKEY | FCONTROL, '4', IDM_SCENE_BASE + 3},
      {FVIRTKEY | FCONTROL, '5', IDM_SCENE_BASE + 4},
      {FVIRTKEY | FCONTROL, '6', IDM_SCENE_BASE + 5},
      {FVIRTKEY, VK_F5, IDM_LAUNCH},
      {FVIRTKEY, VK_F11, IDM_FULLSCREEN},
      {FVIRTKEY, VK_F1, IDM_README},
      {FVIRTKEY, VK_ESCAPE, IDM_DASHBOARD},
  };
  return CreateAcceleratorTableW(entries, (int)(sizeof(entries) / sizeof(entries[0])));
}

static HMENU app_menu(void) {
  HMENU bar = CreateMenu();
  HMENU file = CreatePopupMenu();
  AppendMenuW(file, MF_STRING, IDM_LAUNCH, L"Open full app in &browser\tCtrl+B");
  AppendMenuW(file, MF_STRING, IDM_LAUNCH_MODULE, L"Open selected module\tEnter");
  AppendMenuW(file, MF_SEPARATOR, 0, NULL);
  AppendMenuW(file, MF_STRING, IDM_SAVE_PORTABLE, L"Save portable &copy…\tCtrl+S");
  AppendMenuW(file, MF_STRING, IDM_SHOW_HTML, L"Show bundled HTML");
  AppendMenuW(file, MF_SEPARATOR, 0, NULL);
  AppendMenuW(file, MF_STRING, IDM_OPEN_FOLDER, L"Open app folder\tCtrl+O");
  AppendMenuW(file, MF_STRING | (g_app.autostart ? MF_CHECKED : 0), IDM_AUTOSTART, L"Start with &Windows");
  AppendMenuW(file, MF_SEPARATOR, 0, NULL);
  AppendMenuW(file, MF_STRING, IDM_EXIT, L"E&xit\tAlt+F4");
  AppendMenuW(bar, MF_POPUP, (UINT_PTR)file, L"&File");

  HMENU view = CreatePopupMenu();
  AppendMenuW(view, MF_STRING, IDM_DASHBOARD, L"&Dashboard\tCtrl+W");
  AppendMenuW(view, MF_SEPARATOR, 0, NULL);
  static const wchar_t *labels[] = {L"&1 Matrix Digital Rain", L"&2 Bouncing DVD Logo", L"&3 Game of Life",
                                    L"&4 Lava Lamp", L"&5 Fake BSOD", L"&6 Flip Clock & Orbit"};
  for (int i = 0; i < SCENE_COUNT; i++) AppendMenuW(view, MF_STRING, IDM_SCENE_BASE + i, labels[i]);
  AppendMenuW(view, MF_SEPARATOR, 0, NULL);
  AppendMenuW(view, MF_STRING, IDM_COPY_WALL, L"Copy &wallpaper URL");
  AppendMenuW(view, MF_STRING, IDM_FULLSCREEN, L"&Fullscreen\tF11");
  AppendMenuW(bar, MF_POPUP, (UINT_PTR)view, L"&View");

  HMENU help = CreatePopupMenu();
  AppendMenuW(help, MF_STRING, IDM_README, L"&Read me\tF1");
  AppendMenuW(help, MF_STRING, IDM_ABOUT, L"&About nullbox");
  AppendMenuW(bar, MF_POPUP, (UINT_PTR)help, L"&Help");
  return bar;
}

/* ================================ entry ================================ */
int nb_app_run(HINSTANCE instance, int portable, const wchar_t *initial_url) {
  g_app.portable = portable;
  g_app.scene = -1;
  g_app.selected_module = 1; /* open on the Matrix module */
  g_app.exe_path = nb_exe_path();
  g_app.exe_dir = nb_exe_dir();
  /* the Run key is the source of truth: the installer writes it, the File menu
   * toggles it, and the user may have removed it by hand */
  g_app.autostart = nb_get_autostart();

  app_ensure_assets();

  WNDCLASSEXW wc;
  ZeroMemory(&wc, sizeof(wc));
  wc.cbSize = sizeof(wc);
  wc.style = CS_HREDRAW | CS_VREDRAW | CS_DBLCLKS;
  wc.lpfnWndProc = app_proc;
  wc.hInstance = instance;
  wc.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(NB_IDI_ICON));
  wc.hIconSm = wc.hIcon;
  wc.hCursor = LoadCursorW(NULL, MAKEINTRESOURCEW(32512));
  wc.hbrBackground = NULL;
  wc.lpszClassName = NB_CLASS_APP;
  if (!RegisterClassExW(&wc)) return 1;

  HWND hwnd = CreateWindowExW(0, NB_CLASS_APP, L"nullbox://os — dev IDE & screensaver suite",
                              WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT, 1180, 760, NULL, NULL,
                              instance, NULL);
  if (!hwnd) return 1;

  SetMenu(hwnd, app_menu());
  g_app.hwnd = hwnd;
  app_status(L"loading…");
  ShowWindow(hwnd, SW_SHOWDEFAULT);
  UpdateWindow(hwnd);

  HACCEL accel = app_accelerators();

  /* a screensaver shortcut ("nullbox.exe /screensaver") starts straight in scene 0 */
  if (initial_url && (wcsstr(initial_url, L"/screensaver") || wcsstr(initial_url, L"--screensaver"))) {
    app_start_scene(0);
    app_toggle_fullscreen();
  }

  MSG msg;
  while (GetMessageW(&msg, NULL, 0, 0) > 0) {
    if (!TranslateAcceleratorW(hwnd, accel, &msg)) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
  }

  DestroyAcceleratorTable(accel);
  nb_free(g_app.exe_path);
  nb_free(g_app.exe_dir);
  return (int)msg.wParam;
}
