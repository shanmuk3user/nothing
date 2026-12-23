# Asks the machine that runs this virtual machine for test steps, runs each one and sends back
# what it printed. Only for the throwaway test machine.
param([Parameter(Mandatory)][string]$Queue)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$base = 'http://10.0.2.2:8123'
$jobs = "C:\agent\jobs"
while ($true) {
  try { $job = Invoke-RestMethod "$base/next/$Queue" -TimeoutSec 90 } catch { Start-Sleep 3; continue }
  if (-not $job.id) { continue }
  $script = "$jobs\$($job.id).ps1"
  $out = "$jobs\$($job.id).out"
  [IO.File]::WriteAllText($script, $job.script, (New-Object Text.UTF8Encoding $true))
  $command = "`$ProgressPreference='SilentlyContinue'; & '$script' *>&1 | Out-String -Width 300 | Set-Content -Encoding UTF8 '$out'"
  $process = Start-Process powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', "`"$command`"" -PassThru -WindowStyle Hidden
  $note = ''
  if (-not $process.WaitForExit([int]$job.timeout * 1000)) {
    taskkill /T /F /PID $process.Id | Out-Null
    $note = "`nTIMEOUT after $($job.timeout)s"
  }
  $text = [string](Get-Content -Raw $out -Encoding UTF8 -ErrorAction SilentlyContinue) + $note
  $bytes = [Text.Encoding]::UTF8.GetBytes($text)
  foreach ($try in 1..3) {
    try { Invoke-RestMethod "$base/result/$($job.id)" -Method Post -Body $bytes -ContentType 'text/plain; charset=utf-8' -TimeoutSec 60 | Out-Null; break }
    catch { Start-Sleep 3 }
  }
}
