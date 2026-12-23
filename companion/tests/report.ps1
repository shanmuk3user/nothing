# Sends result files from a GitHub Actions run back to whoever reads the run.
# Each file becomes a loose git blob; its id is listed in a run annotation.
param([string]$Folder = 'results')
$ErrorActionPreference = 'Stop'
if (-not (Test-Path $Folder)) { Write-Output '::warning::no results folder'; exit 0 }
$headers = @{ Authorization = "Bearer $env:GH_TOKEN"; Accept = 'application/vnd.github+json' }
$lines = @()
foreach ($file in Get-ChildItem -Path $Folder -File -Recurse | Sort-Object Name) {
  # Servers may still hold their log open: its listed size is then 0, so read it shared and look.
  $stream = [IO.File]::Open($file.FullName, 'Open', 'Read', 'ReadWrite, Delete')
  $memory = New-Object IO.MemoryStream
  $stream.CopyTo($memory); $stream.Dispose()
  if ($memory.Length -eq 0 -or $memory.Length -gt 20MB) { continue }
  $body = @{ encoding = 'base64'; content = [Convert]::ToBase64String($memory.ToArray()) } | ConvertTo-Json -Compress
  $blob = Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/$env:GITHUB_REPOSITORY/git/blobs" -Headers $headers -Body $body -ContentType 'application/json'
  $lines += "$($file.Name) $($blob.sha) $($memory.Length)"
}
for ($i = 0; $i -lt $lines.Count; $i += 20) {
  $chunk = $lines[$i..([Math]::Min($i + 19, $lines.Count - 1))]
  Write-Output ("::notice title=results::" + ($chunk -join '%0A'))
}
