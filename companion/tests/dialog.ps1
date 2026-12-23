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
$controls = @($dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition))
# Found by the labels a person sees: the ids differ between Windows versions.
function Named($label, $pattern) {
  foreach ($control in $controls) {
    $ability = $null
    if ($control.Current.Name -eq $label -and $control.TryGetCurrentPattern($pattern, [ref]$ability)) { return @{ control = $control; ability = $ability } }
  }
  $seen = $controls | Select-Object -First 80 | ForEach-Object { "$($_.Current.ControlType.ProgrammaticName -replace 'ControlType\.') '$($_.Current.Name)' $($_.Current.AutomationId)" }
  throw "no '$label' in the dialog. It has: $($seen -join '; ')"
}
$name = Named 'File name:' ([System.Windows.Automation.ValuePattern]::Pattern)
$open = Named 'Open' ([System.Windows.Automation.InvokePattern]::Pattern)
if (-not $File) {
  $box = $open.control.Current.BoundingRectangle
  "$([int]($box.X + $box.Width / 2)) $([int]($box.Y + $box.Height / 2)) focus=$($name.control.Current.HasKeyboardFocus)"
  return
}
$name.ability.SetValue($File)
$open.ability.Invoke()
