@echo off
cd /d "%~dp0"
if not exist .env.local (
 copy .env.example .env.local >nul
 echo Fill .env.local, save it and start this file again.
 notepad .env.local
 exit /b
)
if not exist node_modules\.bin\vite.cmd (
 call npm ci
 if errorlevel 1 goto failed
)
call npm run check:env
if errorlevel 1 goto failed
call npm run dev
:failed
pause
