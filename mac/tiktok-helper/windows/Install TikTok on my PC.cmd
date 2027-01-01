@echo off
rem Clip Factory: TikTok on your PC. Double-click this file. It fetches the installer and runs it, for you only.
rem No admin is needed and the PC's own script rules are not changed (Bypass is for this one run).
setlocal
title Clip Factory - TikTok on your PC
rem The full path, so a file in the Downloads folder can never stand in for Windows' own PowerShell.
set "CF_TT_POWERSHELL=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not "%CF_TT_REPO%"=="" goto fetch_named
set "CF_TT_REPO=Lamo2real/clip-factory-legal"
:fetch_named
rem Inside a copy of the project the installer lies next to this file. The download holds only this file.
set "CF_TT_PS1=%~dp0install-for-me.ps1"
if not exist "%~dp0lib.ps1" goto fetch
if exist "%CF_TT_PS1%" goto run
:fetch
set "CF_TT_PS1=%TEMP%\clip-factory-tiktok-%RANDOM%%RANDOM%.ps1"
"%CF_TT_POWERSHELL%" -NoProfile -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri ('https://raw.githubusercontent.com/' + $env:CF_TT_REPO + '/main/mac/tiktok-helper/windows/install-for-me.ps1') -OutFile $env:CF_TT_PS1"
if errorlevel 1 goto nodownload
:run
"%CF_TT_POWERSHELL%" -NoProfile -ExecutionPolicy Bypass -File "%CF_TT_PS1%"
if errorlevel 1 goto failed
"%SystemRoot%\System32\timeout.exe" /t 10 >nul 2>&1
exit /b 0
:nodownload
echo.
echo Could not download the installer. Check your internet and open this file again.
pause
exit /b 1
:failed
echo.
echo It did not finish. Read the line above, then open this file again.
pause
exit /b 1
