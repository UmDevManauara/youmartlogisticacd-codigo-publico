$ErrorActionPreference="Stop"
$target=Join-Path $env:LOCALAPPDATA "Youmart\Emissor\emissor-youmart.ps1"
New-Item -ItemType Directory -Force -Path (Split-Path $target)|Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot "emissor-youmart.ps1") -Destination $target -Force
$startup=[Environment]::GetFolderPath("Startup")
$shortcut=Join-Path $startup "Emissor Youmart.lnk"
$shell=New-Object -ComObject WScript.Shell;$link=$shell.CreateShortcut($shortcut);$link.TargetPath="powershell.exe";$link.Arguments="-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$target`"";$link.WorkingDirectory=Split-Path $target;$link.IconLocation="$env:SystemRoot\System32\spool\drivers\x64\3\DpcTask.exe,0";$link.Save()
Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$target`""
Write-Host "Emissor Youmart instalado e iniciado."
