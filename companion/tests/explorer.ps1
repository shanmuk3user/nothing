# Opens a folder in Explorer at the top left, on top, and says where a file's icon is, as "X Y".
param([Parameter(Mandatory)][string]$Folder, [Parameter(Mandatory)][string]$Name)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace Native -Name Windows -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);'
$shell = New-Object -ComObject Shell.Application
$shell.Open($Folder)
$window = $null
foreach ($try in 1..40) {
  Start-Sleep -Milliseconds 500
  $window = @($shell.Windows()) | Where-Object { $_.Document.Folder.Self.Path -eq $Folder } | Select-Object -First 1
  if ($window) { break }
}
if (-not $window) { throw "no Explorer window for $Folder" }
[Native.Windows]::SetWindowPos([IntPtr]$window.HWND, [IntPtr](-1), 40, 20, 640, 340, 0x40) | Out-Null
$element = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$window.HWND)
# Explorer may hide the extension.
$named = [System.Windows.Automation.AutomationElement]::NameProperty
$either = [System.Windows.Automation.OrCondition]::new(
  [System.Windows.Automation.PropertyCondition]::new($named, $Name),
  [System.Windows.Automation.PropertyCondition]::new($named, [IO.Path]::GetFileNameWithoutExtension($Name)))
$item = $null
foreach ($try in 1..20) {
  Start-Sleep -Milliseconds 500
  $item = $element.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $either)
  if ($item -and -not $item.Current.BoundingRectangle.IsEmpty) { break }
}
if (-not $item) { throw "no $Name in the Explorer window" }
$box = $item.Current.BoundingRectangle
# The left end of a row, where the icon is: dragging from an empty part of a row only selects.
"$([int]($box.X + [Math]::Min(30, $box.Width / 2))) $([int]($box.Y + $box.Height / 2))"
