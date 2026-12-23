# Real mouse and keyboard input for the Windows check, in screen pixels.
#   mouse.ps1 move X Y | click X Y | drag X Y X2 Y2 | hotkey KEYCODE (with Ctrl+Alt) | front
param([Parameter(Mandatory)][string]$Action, [int]$X, [int]$Y, [int]$X2, [int]$Y2)
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class In {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int dx, int dy, uint data, IntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, IntPtr extra);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
}
'@
function Move($px, $py) { [In]::SetCursorPos($px, $py) | Out-Null; [In]::mouse_event(1, 0, 0, 0, [IntPtr]::Zero) }
function Down { [In]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero) }
function Up { [In]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero) }
switch ($Action) {
  'move' { Move $X $Y }
  'click' { Move $X $Y; Start-Sleep -Milliseconds 900; Down; Start-Sleep -Milliseconds 80; Up }
  'drag' {
    Move $X $Y; Start-Sleep -Milliseconds 900; Down; Start-Sleep -Milliseconds 200
    foreach ($i in 1..10) { Move ([int]($X + ($X2 - $X) * $i / 10)) ([int]($Y + ($Y2 - $Y) * $i / 10)); Start-Sleep -Milliseconds 80 }
    Up
  }
  'hotkey' {
    # X is the key code; Ctrl = 0x11, Alt = 0x12
    foreach ($key in 0x11, 0x12, $X) { [In]::keybd_event($key, 0, 0, [IntPtr]::Zero) }
    Start-Sleep -Milliseconds 80
    foreach ($key in $X, 0x12, 0x11) { [In]::keybd_event($key, 0, 2, [IntPtr]::Zero) }
  }
  'front' {
    $id = 0
    [In]::GetWindowThreadProcessId([In]::GetForegroundWindow(), [ref]$id) | Out-Null
    (Get-Process -Id $id).ProcessName
  }
}
