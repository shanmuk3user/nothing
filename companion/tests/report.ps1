# Sends result files from a GitHub Actions run back to whoever reads the run.
# Each file becomes a loose git blob; its id is listed in one run annotation.
param([string]$Folder = 'results')
$ErrorActionPreference = 'Stop'
if (-not (Test-Path $Folder)) { Write-Output '::warning::no results folder'; exit 0 }
$lines = @()
foreach ($file in Get-ChildItem -Path $Folder -File -Recurse) {
  if ($file.Length -eq 0 -or $file.Length -gt 20MB) { continue }
  $body = @{ encoding = 'base64'; content = [Convert]::ToBase64String([IO.File]::ReadAllBytes($file.FullName)) } | ConvertTo-Json -Compress
  $headers = @{ Authorization = "Bearer $env:GH_TOKEN"; Accept = 'application/vnd.github+json' }
  $blob = Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/$env:GITHUB_REPOSITORY/git/blobs" -Headers $headers -Body $body -ContentType 'application/json'
  $lines += "$($file.Name) $($blob.sha) $($file.Length)"
}
Write-Output ("::notice title=results::" + ($lines -join '%0A'))
