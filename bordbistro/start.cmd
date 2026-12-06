@echo off
rem Doppelklick startet die Seite als Live-Version auf http://localhost:5177
cd /d "%~dp0"
if not exist node_modules call npm install
start "" http://localhost:5177
call npx vite --port 5177 --strictPort
pause
