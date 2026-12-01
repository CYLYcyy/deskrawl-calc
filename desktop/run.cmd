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

if /I "%~1"=="debug" goto :debug

> "%LOG%" echo [%date% %time%] starting: "%APP%"
rem No redirection on start: cmd would pass the log handle to the child process,
rem which then causes "another program is using this file" on the next write.
start "" /D "%BASE%dist\win-unpacked" "%APP%"
>> "%LOG%" echo [info] starter exit code: %errorlevel%

timeout /t 4 /nobreak > nul
>> "%LOG%" echo [info] process check after 4s:
tasklist /FI "IMAGENAME eq Deskrawl Damage Lab.exe" >> "%LOG%" 2>&1

tasklist /FI "IMAGENAME eq Deskrawl Damage Lab.exe" /NH | find /I "Deskrawl Damage Lab.exe" > nul
if errorlevel 1 (
  >> "%LOG%" echo [WARN] Electron exited immediately on this machine.
  echo.
  echo [WARN] Electron exits immediately here. Use run-browser.cmd instead.
  echo        Log: "%LOG%"
  echo        To capture the exit code: run.cmd debug
  pause
) else (
  >> "%LOG%" echo [OK] process alive - window should be visible.
)
endlocal
exit /b 0

:debug
> "%LOG%" echo [%date% %time%] debug: running "%APP%" synchronously
"%APP%" >> "%LOG%" 2>&1
>> "%LOG%" echo [info] electron exit code: %errorlevel%
echo [info] electron exit code: %errorlevel%  ^(see "%LOG%"^)
pause
endlocal
