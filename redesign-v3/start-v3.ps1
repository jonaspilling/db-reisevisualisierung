# Startet die V3 als Live-Version auf http://localhost:5176
# Jede Änderung an den Dateien lädt den Browser automatisch neu (kein Neustart nötig).
Set-Location $PSScriptRoot
if (-not (Test-Path node_modules)) { npm install }
npm run dev
