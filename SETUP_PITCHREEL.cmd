@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0SETUP_PITCHREEL.ps1"
echo.
echo PitchReel setup window finished.
pause
endlocal
