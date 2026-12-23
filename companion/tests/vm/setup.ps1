# Runs once, elevated, at the first logon of the test machine: keeps it awake and starts the agents
# that carry out test steps, one as a normal user and one elevated.
$ErrorActionPreference = 'Continue'
Start-Transcript -Path C:\setup.log -Append | Out-Null
$from = Split-Path -Parent $MyInvocation.MyCommand.Path
New-Item -ItemType Directory -Force C:\agent\jobs | Out-Null
Copy-Item "$from\agent.ps1" C:\agent\ -Force
icacls C:\agent /grant "Users:(OI)(CI)M" | Out-Null

# Sleep and screen off are tested on purpose later, not left to happen on their own.
foreach ($kind in 'monitor', 'standby', 'hibernate') {
  powercfg /change "$kind-timeout-ac" 0
  powercfg /change "$kind-timeout-dc" 0
}
# No update restarting the machine in the middle of a test.
New-Item -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Force | Out-Null
Set-ItemProperty -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Name NoAutoUpdate -Value 1 -Type DWord

$user = "$env:COMPUTERNAME\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
foreach ($queue in 'user', 'admin') {
  $level = if ($queue -eq 'admin') { 'Highest' } else { 'Limited' }
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\agent\agent.ps1 -Queue $queue"
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel $level
  Register-ScheduledTask -TaskName "agent-$queue" -Action $action -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $user) -Principal $principal -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName "agent-$queue"
}
Stop-Transcript | Out-Null
