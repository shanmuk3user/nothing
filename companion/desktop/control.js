// Keyboard, mouse and screen, for what PowerShell commands alone cannot do: typing into a program,
// pressing keys, clicking something by its name and reading what a window shows.
'use strict';

// Windows calls that PowerShell has no command for. C# 5, which Windows PowerShell 5.1 compiles.
const DESK = String.raw`
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class Desk {
  [StructLayout(LayoutKind.Sequential)]
  struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)]
  struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)]
  struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)]
  struct INPUT { public uint type; public InputUnion u; }

  [StructLayout(LayoutKind.Sequential)]
  struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  public class Window { public IntPtr Handle; public int Process; public string Title; public string Class; public bool Minimized; public bool Owned; public bool Enabled; }
  delegate bool EnumProc(IntPtr window, IntPtr data);

  [DllImport("user32.dll")] static extern uint SendInput(uint count, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern short VkKeyScan(char c);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc proc, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint relation);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int max);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int process);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr window);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint attach, uint to, bool on);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();

  static void Send(INPUT input) { SendInput(1, new INPUT[] { input }, Marshal.SizeOf(typeof(INPUT))); }

  public static void Key(int vk, bool up) {
    INPUT input = new INPUT();
    input.type = 1;
    input.u.ki.wVk = (ushort)vk;
    input.u.ki.wScan = (ushort)MapVirtualKey((uint)vk, 0);
    bool extended = (vk >= 0x21 && vk <= 0x2E) || vk == 0x5B || (vk >= 0xAD && vk <= 0xB3);
    input.u.ki.dwFlags = (up ? 2u : 0u) | (extended ? 1u : 0u);
    Send(input);
  }

  public static void Type(string text) {
    foreach (char c in text) {
      if (c == '\r') continue;
      if (c == '\n' || c == '\t') {
        int vk = c == '\n' ? 13 : 9;
        Key(vk, false);
        Key(vk, true);
      } else {
        INPUT input = new INPUT();
        input.type = 1;
        input.u.ki.wScan = c;
        input.u.ki.dwFlags = 4;
        Send(input);
        input.u.ki.dwFlags = 6;
        Send(input);
      }
      System.Threading.Thread.Sleep(3);
    }
  }

  // Program windows, the one in front first. A window without a title counts when it is large.
  public static List<Window> Windows() {
    List<Window> found = new List<Window>();
    EnumWindows(delegate(IntPtr window, IntPtr data) {
      if (!IsWindowVisible(window) || (GetWindowLong(window, -20) & 0x80) != 0) return true;
      int cloaked = 0;
      DwmGetWindowAttribute(window, 14, out cloaked, 4);
      StringBuilder title = new StringBuilder(512);
      GetWindowText(window, title, title.Capacity);
      if (cloaked != 0) return true;
      if (title.Length == 0) {
        RECT area;
        GetWindowRect(window, out area);
        if (area.Right - area.Left < 400 || area.Bottom - area.Top < 300) return true;
      }
      StringBuilder kind = new StringBuilder(256);
      GetClassName(window, kind, kind.Capacity);
      Window item = new Window();
      item.Handle = window;
      item.Title = title.ToString();
      item.Class = kind.ToString();
      item.Minimized = IsIconic(window);
      item.Owned = GetWindow(window, 4) != IntPtr.Zero; // a dialog belongs to the window behind it
      item.Enabled = IsWindowEnabled(window);
      GetWindowThreadProcessId(window, out item.Process);
      found.Add(item);
      return true;
    }, IntPtr.Zero);
    return found;
  }

  // The buttons of a question: a window with buttons and no box to type in. None otherwise.
  public static string[] Buttons(IntPtr window) {
    List<string> buttons = new List<string>();
    bool typing = false;
    EnumChildWindows(window, delegate(IntPtr child, IntPtr data) {
      if (!IsWindowVisible(child)) return true;
      StringBuilder kind = new StringBuilder(256);
      GetClassName(child, kind, kind.Capacity);
      string name = kind.ToString().ToLowerInvariant();
      if (name.Contains("edit") || name.Contains("scintilla")) typing = true;
      if (name == "button") {
        StringBuilder text = new StringBuilder(256);
        GetWindowText(child, text, text.Capacity);
        if (text.Length > 0) buttons.Add(text.ToString().Replace("&", ""));
      }
      return true;
    }, IntPtr.Zero);
    return typing ? new string[0] : buttons.ToArray();
  }

  // What clicking the X does.
  public static void Close(IntPtr window) { PostMessage(window, 0x0010, IntPtr.Zero, IntPtr.Zero); }

  public static bool Focus(IntPtr window) {
    int target, front;
    GetWindowThreadProcessId(window, out target);
    if (IsIconic(window)) ShowWindow(window, 9);
    if (GetForegroundWindow() != window) {
      uint other = GetWindowThreadProcessId(GetForegroundWindow(), out front);
      uint mine = GetCurrentThreadId();
      bool attached = other != 0 && other != mine && AttachThreadInput(mine, other, true);
      Key(0xE8, false); // an unused key: Windows then lets a background program bring a window forward
      Key(0xE8, true);
      SetForegroundWindow(window);
      BringWindowToTop(window);
      if (attached) AttachThreadInput(mine, other, false);
      System.Threading.Thread.Sleep(250);
    }
    GetWindowThreadProcessId(GetForegroundWindow(), out front);
    return front == target;
  }

  public static void Click(int x, int y) {
    SetCursorPos(x, y);
    INPUT input = new INPUT();
    input.u.mi.dwFlags = 2;
    Send(input);
    input.u.mi.dwFlags = 4;
    Send(input);
  }
}
'@
[void][Desk]::SetProcessDPIAware()
`;

// The program windows that are open. The companion's own window, the desktop and the taskbar do
// not count. Store apps (Calculator, Settings, Photos) are all drawn by one Windows process, so
// each of those is known by its window title.
const LIST = String.raw`
function Get-Windows {
  $skip = 'electron','TextInputHost','ShellExperienceHost','SearchHost','SearchApp','StartMenuExperienceHost','LockApp'
  $desktop = 'Progman','WorkerW','Shell_TrayWnd','Shell_SecondaryTrayWnd'
  foreach ($window in [Desk]::Windows()) {
    $process = Get-Process -Id $window.Process -ErrorAction SilentlyContinue
    if (-not $process -or $skip -contains $process.ProcessName -or $desktop -contains $window.Class) { continue }
    $name = $process.ProcessName
    $about = $process.Description
    $title = if ($window.Title) { $window.Title } elseif ($about) { $about } else { $name }
    if ($name -eq 'ApplicationFrameHost') { $name = $title; $about = $title }
    [pscustomobject]@{ Handle = $window.Handle; Program = $process.ProcessName; Name = $name; Title = $title; About = $about; Minimized = $window.Minimized; Owned = $window.Owned; Enabled = $window.Enabled }
  }
}
`;

// The window meant: the program named in COMPANION_APP, or else the one they used last.
const TARGET = String.raw`
$windows = @(Get-Windows)
$app = $env:COMPANION_APP
$target = $null
if ($app) {
  # What people call a program, where the program itself is called something else.
  $known = @{ 'edge'='msedge'; 'microsoft edge'='msedge'; 'google chrome'='chrome'; 'word'='winword'; 'powerpoint'='powerpnt'; 'paint'='mspaint'; 'file explorer'='explorer'; 'vs code'='code'; 'vscode'='code'; 'command prompt'='cmd'; 'terminal'='windowsterminal'; 'task manager'='taskmgr' }
  $wanted = if ($known.ContainsKey($app)) { $known[$app] } else { $app }
  $target = $windows | Where-Object { $_.Name -ieq $wanted } | Select-Object -First 1
  if (-not $target -and $app.Length -ge 3) {
    $word = '(^|[^a-z0-9])' + [regex]::Escape($app)
    $target = $windows | Where-Object { $_.Title -imatch $word -or $_.About -imatch $word } | Select-Object -First 1
  }
  if (-not $target) { 'NOT_OPEN'; return }
} else { $target = $windows | Where-Object { -not $_.Minimized } | Select-Object -First 1 }
$where = if ($target) { $target.Title } else { '' }
`;

// Everything in a window, as screen readers see it. The extra providers make classic menus,
// title bars and controls show up too.
const PARTS = String.raw`
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$null = [System.Windows.Automation.AutomationElement]::RootElement # must be asked for before the providers can be added
$providers = [Reflection.Assembly]::Load('UIAutomationClientsideProviders, Version=4.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35')
[System.Windows.Automation.ClientSettings]::RegisterClientSideProviderAssembly($providers.GetName())
function Get-Parts {
  $element = [System.Windows.Automation.AutomationElement]
  $window = $element::FromHandle($target.Handle)
  # Open menus and drop-down lists are windows of their own.
  $sameProgram = New-Object System.Windows.Automation.PropertyCondition($element::ProcessIdProperty, $window.Current.ProcessId)
  $menus = @($element::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $sameProgram) | Where-Object { $_.Current.ClassName -match '^#32768$|ComboLBox|Popup' })
  $cache = New-Object System.Windows.Automation.CacheRequest
  foreach ($property in 'NameProperty', 'ControlTypeProperty', 'IsOffscreenProperty', 'IsEnabledProperty') {
    $cache.Add($element::$property)
  }
  $scope = $cache.Activate()
  try {
    foreach ($root in @($menus) + $window) {
      $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    }
  } finally { $scope.Dispose() }
}
function Get-AllParts {
  $found = @(Get-Parts)
  # Browsers only describe their pages once something asks.
  if ($found.Count -lt 8) { Start-Sleep -Milliseconds 1500; $found = @(Get-Parts) }
  $found
}
`;

const TYPE = String.raw`
if (-not $target) { 'Error: there is no window to type into.'; return }
# In a question with only buttons, typed letters press them: "n" is Don't Save.
if ($target.Owned -and ($buttons = [Desk]::Buttons($target.Handle))) { "Error: nothing was typed. $where is asking a question with the buttons $($buttons -join ', '). Press one with click, by its name."; return }
if (-not [Desk]::Focus($target.Handle)) { "Error: could not bring $where to the front."; return }
[Desk]::Type($env:COMPANION_TEXT)
"Typed it into $where."
`;

const KEYS = String.raw`
$codes = @{ ctrl=0x11; control=0x11; alt=0x12; shift=0x10; win=0x5B; windows=0x5B; enter=0x0D; return=0x0D; esc=0x1B; escape=0x1B; tab=0x09; space=0x20; spacebar=0x20; backspace=0x08; delete=0x2E; del=0x2E; insert=0x2D; home=0x24; end=0x23; pageup=0x21; pgup=0x21; pagedown=0x22; pgdn=0x22; left=0x25; up=0x26; right=0x27; down=0x28; printscreen=0x2C; plus=0xBB; volumeup=0xAF; volumedown=0xAE; mute=0xAD; volumemute=0xAD; playpause=0xB3; play=0xB3; pause=0xB3; next=0xB0; nexttrack=0xB0; previous=0xB1; previoustrack=0xB1 }
foreach ($n in 1..12) { $codes["f$n"] = 0x6F + $n }
$text = $env:COMPANION_KEYS.ToLower().Trim() -replace '\s*\+\s*', '+' -replace '\+\+', '+plus'
$text = $text -replace '\b(page|volume|print)[ _-]+(up|down|screen|mute)\b', '$1$2' -replace '\bplay[ _/-]+pause\b', 'playpause'
$text = $text -replace '\b(next|previous)[ _-]+track\b', '$1' -replace '\b(up|down|left|right)[ _-]*arrow\b', '$1' -replace '\barrow[ _-]*(up|down|left|right)\b', '$1'
$plan = New-Object System.Collections.ArrayList
foreach ($combo in ($text -split '(?:\s*(?:,|;|\bthen\b)\s*)|\s+' | Where-Object { $_ })) {
  $keys = @()
  if ($combo -ne 'win+l') {
    foreach ($key in ($combo -split '\+' | Where-Object { $_ })) {
      if ($codes.ContainsKey($key)) { $keys += $codes[$key]; continue }
      $scan = if ($key.Length -eq 1) { [Desk]::VkKeyScan([char]$key) } else { -1 }
      if ($scan -eq -1) { "Error: there is no key called $key. To press a button on the screen, use click with its name; to write text, use type_text."; return }
      if ($scan -band 0x100) { $keys += 0x10 }
      $keys += $scan -band 0xFF
    }
  }
  [void]$plan.Add(@{ name = $combo; keys = @($keys) })
}
if (-not $plan.Count) { 'Error: which keys?'; return }
# Sound keys and Windows shortcuts work wherever you are; the rest go to a window.
$inWindow = $env:COMPANION_APP -or @($plan | Where-Object { $_.keys -notcontains 0x5B -and @($_.keys | Where-Object { $_ -lt 0xAD -or $_ -gt 0xB3 }).Count }).Count
if ($inWindow) {
  if (-not $target) { 'Error: there is no window to press keys in.'; return }
  if (-not [Desk]::Focus($target.Handle)) { "Error: could not bring $where to the front."; return }
}
foreach ($step in $plan) {
  if ($step.name -eq 'win+l') { rundll32.exe user32.dll,LockWorkStation; continue }
  $times = if ($step.keys.Count -eq 1 -and ($step.keys[0] -eq 0xAF -or $step.keys[0] -eq 0xAE)) { 5 } else { 1 }
  foreach ($i in 1..$times) {
    foreach ($key in $step.keys) { [Desk]::Key($key, $false) }
    for ($k = $step.keys.Count - 1; $k -ge 0; $k--) { [Desk]::Key($step.keys[$k], $true) }
    Start-Sleep -Milliseconds 60
  }
}
$names = ($plan | ForEach-Object { $_.name }) -join ', '
switch ($names) {
  'volumeup' { 'Turned the volume up.' }
  'volumedown' { 'Turned the volume down.' }
  'mute' { 'Pressed mute: the sound is now off, or back on.' }
  'win+l' { 'Locked the PC.' }
  default { if ($inWindow) { "Pressed $names in $where." } else { "Pressed $names." } }
}
`;

const CLICK = String.raw`
if (-not $target) { 'Error: there is no window to click in.'; return }
[void][Desk]::Focus($target.Handle)
function Format-Name($name) {
  ($name -replace '&', '' -replace '\u2019', "'" -replace '\t.*$', '' -replace '\s*\((ctrl|alt|shift|f\d)[^)]*\)\s*$', '' -replace '\.\.\.|\u2026', '' -replace '\s+', ' ').Trim().ToLower()
}
$wanted = Format-Name ($env:COMPANION_NAME -replace '\s+(button|menu|tab|link|option|icon)$', '')
$parts = Get-AllParts
$matching = @(foreach ($part in $parts) {
  $name = Format-Name $part.Cached.Name
  if (-not $name -or -not $part.Cached.IsEnabled) { continue }
  $score = -1
  if ($name -eq $wanted) { $score = 0 }
  elseif ($name.StartsWith($wanted)) { $score = 1 }
  elseif ($name -match ('\b' + [regex]::Escape($wanted))) { $score = 2 }
  if ($score -lt 0) { continue }
  $pressable = $part.Cached.ControlType.ProgrammaticName -match 'Button|MenuItem|Hyperlink|TabItem|ListItem|CheckBox|RadioButton|TreeItem|ComboBox'
  [pscustomobject]@{ Part = $part; Name = $part.Cached.Name; Hidden = [int]$part.Cached.IsOffscreen; Score = $score; Rank = [int](-not $pressable) }
})
$best = $matching | Sort-Object Hidden, Score, Rank | Select-Object -First 1
if (-not $best) {
  $names = @($parts | Where-Object { $_.Cached.Name -and $_.Cached.ControlType.ProgrammaticName -match 'Button|MenuItem|Hyperlink|TabItem' } | ForEach-Object { $_.Cached.Name } | Select-Object -Unique -First 25)
  "Error: there is nothing called ""$env:COMPANION_NAME"" in $where.$(if ($names) { " It has: $($names -join ', ')." })"
  return
}
$element = $best.Part
$pressed = $false
try {
  $pattern = $null
  if ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { $pattern.Invoke(); $pressed = $true }
  elseif ($element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) { $pattern.Select(); $pressed = $true }
  elseif ($element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) { $pattern.Toggle(); $pressed = $true }
  elseif ($element.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pattern)) { $pattern.Expand(); $pressed = $true }
} catch {}
if (-not $pressed) {
  # Some things can only be clicked with the mouse.
  $box = $element.Current.BoundingRectangle
  if ($box.IsEmpty -or $element.Current.IsOffscreen) { "Error: ""$($best.Name)"" in $where cannot be pressed."; return }
  [Desk]::Click([int]($box.X + $box.Width / 2), [int]($box.Y + $box.Height / 2))
}
# Say what came of it: otherwise a model guesses, and says "saved" while "Save As" is still open.
foreach ($i in 1..4) {
  Start-Sleep -Milliseconds 300
  $now = @(Get-Windows)
  $gone = -not ($now | Where-Object { $_.Name -eq $target.Name })
  $opened = $now | Where-Object { $_.Owned -and $_.Name -eq $target.Name -and $windows.Handle -notcontains $_.Handle } | Select-Object -First 1
  if ($gone -or $opened) { break }
}
$then = if ($gone) { ' It has closed.' } elseif ($opened) { " Now ""$($opened.Title)"" is open, so it is not finished." }
"Clicked ""$($best.Name)"" in $where.$then"
`;

const READ = String.raw`
if (-not $target) { 'No program window is open; only the desktop is showing.'; return }
$parts = Get-AllParts
function Test-InStatusBar($element) {
  try {
    $current = $element
    while ($current) {
      if ($current.Current.ControlType.ProgrammaticName -eq 'ControlType.StatusBar') { return $true }
      $current = $current.Current.Parent
    }
  } catch { }
  return $false
}
$seen = @{}
$used = 0
$visible = @()
$lines = @()
foreach ($part in $parts) {
  if ($part.Cached.IsOffscreen) { continue }
  if (Test-InStatusBar $part) { continue }
  $type = $part.Cached.ControlType.ProgrammaticName -replace '^ControlType\.', ''
  if ('ScrollBar', 'Thumb', 'TitleBar', 'MenuBar', 'Separator' -contains $type) { continue }
  $name = ([string]$part.Cached.Name -replace '[ \t]+', ' ').Trim()
  if ($name -match '^(System|Minimize|Maximize|Restore|Close|(Back|Forward) by (small|large) amount)$') { continue }
  if ($type -eq 'Edit' -or $type -eq 'Document') {
    $pattern = $null
    $value = $null
    $writable = $type -eq 'Edit'
    if ($part.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
      $value = $pattern.Current.Value
      $writable = $writable -and -not $pattern.Current.IsReadOnly
    } elseif ($part.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$pattern)) { $value = $pattern.DocumentRange.GetText(2000) }
    if ($value -and $value.Trim()) {
      $clean = $value.Trim()
      if ($type -eq 'Edit' -and -not $writable -and $clean -eq $name) { continue }
      if (-not ($visible -contains $clean)) { $visible += $clean }
      continue
    }
    if (-not $writable) { $type = 'Text' }
  }
  if (-not $name -or $seen[$name]) { continue }
  $seen[$name] = 1
  $line = switch ($type) { 'Button' { "[button] $name" } 'Hyperlink' { "[link] $name" } 'MenuItem' { "[menu] $name" } 'TabItem' { "[tab] $name" } 'Edit' { "[box] $name" } default { $name } }
  if ($line.Length -gt 1500) { $line = $line.Substring(0, 1500) + ' (cut)' }
  if ($used + $line.Length -gt 2600) { $lines += '(more not shown)'; break }
  $used += $line.Length + 1
  $lines += $line
}
"Window: $where"
$visibleText = $visible -join ' | '
if ($visibleText) {
  if ($visibleText.Length -gt 1000) { $visibleText = $visibleText.Substring(0, 1000) + ' ...' }
  "Visible text: $visibleText"
  # A small chat model can overlook a labelled field after an earlier wrong answer. Put the
  # same text in a plain sentence too, so the answer follows the observation, not the old reply.
  ('The visible text in this window is "{0}".' -f $visibleText)
}
$lines
`;

/** The script for each action. It reads what to do from COMPANION_APP, _TEXT, _KEYS and _NAME. */
const SCRIPTS = {
  type_text: DESK + LIST + TARGET + TYPE,
  press_keys: DESK + LIST + TARGET + KEYS,
  click: DESK + LIST + TARGET + PARTS + CLICK,
  read_screen: DESK + LIST + TARGET + PARTS + READ,
};

module.exports = { SCRIPTS, DESK, LIST };
