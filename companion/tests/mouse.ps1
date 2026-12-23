# Real mouse and keyboard input for the Windows check, in screen pixels.
#   mouse.ps1 move X Y | click X Y | drag X Y X2 Y2 | hotkey KEYCODE (with Ctrl+Alt) | front
#             under X Y (which program's window is there) | windows PROGRAM (its windows and styles)
#             cursor (where the pointer is, and whether it could be moved there)
param([Parameter(Mandatory)][string]$Action, [string]$First, [int]$Y, [int]$X2, [int]$Y2)
$ErrorActionPreference = 'Stop'   # a step that silently does nothing would make the checks meaningless
$Program = $First
$X = 0
[int]::TryParse($First, [ref]$X) | Out-Null
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class In {
  [DllImport("user32.dll", SetLastError = true)] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)] public static extern bool GetCursorPos(out Point point);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int dx, int dy, uint data, IntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, IntPtr extra);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int x; public int y; }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left; public int top; public int right; public int bottom; }
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint flags);
  public delegate bool Each(IntPtr window, IntPtr extra);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Each each, IntPtr extra);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr window, System.Text.StringBuilder name, int size);
  public static System.Collections.Generic.List<IntPtr> All() {
    var list = new System.Collections.Generic.List<IntPtr>();
    EnumWindows((window, extra) => { list.Add(window); return true; }, IntPtr.Zero);
    return list;
  }
}
'@
# Not named "Move": that is PowerShell's own alias for Move-Item, which wins over a function.
function Set-Pointer($px, $py) {
  [In]::SetCursorPos($px, $py) | Out-Null
  [In]::mouse_event(1, 0, 0, 0, [IntPtr]::Zero)
  $now = New-Object In+Point
  [In]::GetCursorPos([ref]$now) | Out-Null
  if ($now.x -ne $px -or $now.y -ne $py) { throw "the pointer is at $($now.x),$($now.y), not $px,$py" }
}
function Press-Button { [In]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero) }
function Release-Button { [In]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero) }
function Owner($window) {
  $id = 0
  [In]::GetWindowThreadProcessId($window, [ref]$id) | Out-Null
  (Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName
}
function Describe($window) {
  $class = New-Object System.Text.StringBuilder 200
  [In]::GetClassName($window, $class, 200) | Out-Null
  $rect = New-Object In+Rect
  [In]::GetWindowRect($window, [ref]$rect) | Out-Null
  '{0} {1} at {2},{3} {4}x{5} style {6:X8}' -f (Owner $window), $class, $rect.left, $rect.top, ($rect.right - $rect.left), ($rect.bottom - $rect.top), [In]::GetWindowLong($window, -20)
}
switch ($Action) {
  'move' { Set-Pointer $X $Y }
  'click' { Set-Pointer $X $Y; Start-Sleep -Milliseconds 900; Press-Button; Start-Sleep -Milliseconds 80; Release-Button }
  'drag' {
    Set-Pointer $X $Y; Start-Sleep -Milliseconds 900; Press-Button; Start-Sleep -Milliseconds 200
    foreach ($i in 1..10) { Set-Pointer ([int]($X + ($X2 - $X) * $i / 10)) ([int]($Y + ($Y2 - $Y) * $i / 10)); Start-Sleep -Milliseconds 80 }
    # Rest there a moment before letting go, as a person does.
    Start-Sleep -Milliseconds 600; Set-Pointer ($X2 + 2) $Y2; Start-Sleep -Milliseconds 200; Set-Pointer $X2 $Y2; Start-Sleep -Milliseconds 400
    Release-Button
  }
  'hotkey' {
    # X is the key code; Ctrl = 0x11, Alt = 0x12
    foreach ($key in 0x11, 0x12, $X) { [In]::keybd_event($key, 0, 0, [IntPtr]::Zero) }
    Start-Sleep -Milliseconds 80
    foreach ($key in $X, 0x12, 0x11) { [In]::keybd_event($key, 0, 2, [IntPtr]::Zero) }
  }
  'cursor' {
    $point = New-Object In+Point
    $got = [In]::GetCursorPos([ref]$point)
    $code = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
    $set = [In]::SetCursorPos($point.x, $point.y)
    "at $($point.x),$($point.y); read $got ($code), can set $set ($([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())); session $((Get-Process -Id $PID).SessionId)"
  }
  'front' {
    $id = 0
    [In]::GetWindowThreadProcessId([In]::GetForegroundWindow(), [ref]$id) | Out-Null
    (Get-Process -Id $id).ProcessName
  }
  'under' {
    $point = New-Object In+Point
    $point.x = $X; $point.y = $Y
    Describe ([In]::GetAncestor([In]::WindowFromPoint($point), 2))
  }
  'windows' {
    foreach ($window in [In]::All()) {
      if ([In]::IsWindowVisible($window) -and (Owner $window) -eq $Program) { Describe $window }
    }
  }
}
