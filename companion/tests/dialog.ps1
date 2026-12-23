# The open file dialog with this title. Without -File: prints "X Y focus=..." for its Open button.
# With -File: types that path into the dialog and presses Open.
param([Parameter(Mandatory)][string]$Title, [string]$File)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace Native -Name Dialogs -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string name, string title);'
$handle = [IntPtr]::Zero
foreach ($try in 1..20) {
  $handle = [Native.Dialogs]::FindWindow([NullString]::Value, $Title)
  if ($handle -ne [IntPtr]::Zero) { break }
  Start-Sleep -Milliseconds 500
}
if ($handle -eq [IntPtr]::Zero) { throw "no dialog called $Title" }
$dialog = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
function Find($scope, $id, $kind) {
  $found = $dialog.FindFirst($scope, [System.Windows.Automation.AndCondition]::new(
      [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::AutomationIdProperty, $id),
      [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, $kind)))
  if (-not $found) { throw "no control $id in the dialog" }
  $found
}
# The file name box and the Open button, by the ids Windows gives them.
$name = Find ([System.Windows.Automation.TreeScope]::Descendants) '1148' ([System.Windows.Automation.ControlType]::Edit)
$open = Find ([System.Windows.Automation.TreeScope]::Children) '1' ([System.Windows.Automation.ControlType]::Button)
if (-not $File) {
  $box = $open.Current.BoundingRectangle
  "$([int]($box.X + $box.Width / 2)) $([int]($box.Y + $box.Height / 2)) focus=$($name.Current.HasKeyboardFocus)"
  return
}
$name.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($File)
$open.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
