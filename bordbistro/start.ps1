# Startet die Seite als Live-Version auf http://localhost:5177
# Jede Änderung an den Dateien lädt den Browser automatisch neu (kein Neustart nötig).
Set-Location $PSScriptRoot
if (-not (Test-Path node_modules)) { npm install }
npm run dev
