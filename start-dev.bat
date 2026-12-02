@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" -Dev %*
if %ERRORLEVEL% NEQ 0 pause
exit /b %ERRORLEVEL%
