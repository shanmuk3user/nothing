# Saves a picture of the whole desktop to results\<name>.jpg
param([Parameter(Mandatory)][string]$Name)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$folder = if ($env:RESULTS) { $env:RESULTS } else { "$PWD\results" }
New-Item -ItemType Directory -Force $folder | Out-Null
$bitmap.Save((Join-Path $folder "$Name.jpg"), [System.Drawing.Imaging.ImageFormat]::Jpeg)
$graphics.Dispose(); $bitmap.Dispose()
