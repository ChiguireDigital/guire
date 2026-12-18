@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
if not exist apps\web\dist call npm run build
start "Guire API" /min cmd /c "npm start"
timeout /t 3 /nobreak >nul
start "" "http://localhost:8787"
