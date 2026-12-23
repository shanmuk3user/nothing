# The open file dialog with this title. Without -File: prints "X Y focus=..." for its Open button.
# With -File: types that path into the dialog and presses Open.
param([Parameter(Mandatory)][string]$Title, [string]$File)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Dialog {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string kind, string title);
  public delegate bool Each(IntPtr window, IntPtr extra);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Each each, IntPtr extra);
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr first, string text);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr first, IntPtr second);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left; public int top; public int right; public int bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  static string Kind(IntPtr window) {
    var name = new StringBuilder(100);
    GetClassName(window, name, 100);
    return name.ToString();
  }
  // The control of this kind and id inside the dialog, or zero.
  public static IntPtr Control(IntPtr dialog, string kind, int id) {
    var found = IntPtr.Zero;
    EnumChildWindows(dialog, (window, extra) => {
      if (Kind(window) != kind || GetDlgCtrlID(window) != id) return true;
      found = window;
      return false;
    }, IntPtr.Zero);
    return found;
  }
  public static string Controls(IntPtr dialog) {
    var all = new List<string>();
    EnumChildWindows(dialog, (window, extra) => { all.Add(Kind(window) + " " + GetDlgCtrlID(window)); return true; }, IntPtr.Zero);
    return string.Join("; ", all);
  }
}
'@
$handle = [IntPtr]::Zero
foreach ($try in 1..20) {
  $handle = [Dialog]::FindWindow('#32770', $Title)
  if ($handle -ne [IntPtr]::Zero) { break }
  Start-Sleep -Milliseconds 500
}
if ($handle -eq [IntPtr]::Zero) { throw "no dialog called $Title" }
# The "File name:" box and the Open button have had these ids in every Windows version.
$name = [Dialog]::Control($handle, 'Edit', 1148)
$open = [Dialog]::Control($handle, 'Button', 1)
if ($name -eq [IntPtr]::Zero -or $open -eq [IntPtr]::Zero) { throw "no File name box or Open button. The dialog has: $([Dialog]::Controls($handle))" }
if (-not $File) {
  $box = New-Object Dialog+Rect
  [Dialog]::GetWindowRect($open, [ref]$box) | Out-Null
  "$([int](($box.left + $box.right) / 2)) $([int](($box.top + $box.bottom) / 2)) focus=$([Dialog]::GetForegroundWindow() -eq $handle)"
  return
}
[Dialog]::SendMessage($name, 0x000C, [IntPtr]::Zero, $File) | Out-Null            # WM_SETTEXT
[Dialog]::PostMessage($handle, 0x0111, [IntPtr]1, $open) | Out-Null               # WM_COMMAND: the Open button
