@echo off
setlocal
rem Launch the unpacked Electron app from a script instead of ShellExecute.
rem Reason: the portable 7z SFX extracts a SECOND unsigned exe into %TEMP%;
rem SmartScreen can silently block that child after the outer exe is allowed.
rem This launcher also clears host-injected vars and leaves dist\launch.log.

set "ELECTRON_RUN_AS_NODE="
set "NODE_OPTIONS="
set "BASE=%~dp0"
set "APP=%BASE%dist\win-unpacked\Deskrawl Damage Lab.exe"
set "LOG=%BASE%dist\launch.log"

if not exist "%APP%" (
  > "%LOG%" echo [ERROR] App not found: "%APP%"
  >> "%LOG%" echo [HINT] Run "npm run green" in desktop/ first, or "npm run exe".
  echo [ERROR] App not found. Run "npm run green" in desktop/ first.
  pause
  exit /b 1
)

> "%LOG%" echo [%date% %time%] starting: "%APP%"
start "" /D "%BASE%dist\win-unpacked" "%APP%" >> "%LOG%" 2>&1
>> "%LOG%" echo [info] starter exit code: %errorlevel%

timeout /t 4 /nobreak > nul
>> "%LOG%" echo [info] process check after 4s:
tasklist /FI "IMAGENAME eq Deskrawl Damage Lab.exe" >> "%LOG%" 2>&1

tasklist /FI "IMAGENAME eq Deskrawl Damage Lab.exe" /NH | find /I "Deskrawl Damage Lab.exe" > nul
if errorlevel 1 (
  >> "%LOG%" echo [WARN] process not alive - window did not open.
  echo.
  echo [WARN] The window did not open. See "%LOG%".
  pause
) else (
  >> "%LOG%" echo [OK] process alive - window should be visible.
)
endlocal
