@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-tools.ps1" %*
set EXIT_CODE=%ERRORLEVEL%
pause
exit /b %EXIT_CODE%
