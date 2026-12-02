@echo off
rem Doppelklick startet die V3 als Live-Version auf http://localhost:5176
cd /d "%~dp0"
if not exist node_modules call npm install
start "" http://localhost:5176
call npx vite --port 5176 --strictPort
pause
