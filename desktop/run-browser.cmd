@echo off
setlocal
rem Reliable double-click entry: open the standalone HTML in a browser "app" window.
rem No unsigned exe, no SmartScreen, no Electron runtime. Uses a dedicated profile
rem so --app really opens a separate window instead of a tab in an existing browser.

set "BASE=%~dp0"
set "HTML=%BASE%..\deskrawl-lab.html"
if not exist "%HTML%" (
  echo [ERROR] Missing "%HTML%"
  echo Run "node deskrawl-damage-lab/build-standalone.mjs" at the repo root first.
  pause
  exit /b 1
)

set "BROWSER="
if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" set "BROWSER=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "C:\Program Files\Microsoft\Edge\Application\msedge.exe" set "BROWSER=C:\Program Files\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" set "BROWSER=C:\Program Files\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" set "BROWSER=C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
if not defined BROWSER (
  echo [ERROR] Edge / Chrome not found. Open "%HTML%" manually.
  pause
  exit /b 1
)

for %%I in ("%HTML%") do set "FILEURL=file:///%%~fI"
set "FILEURL=%FILEURL:\=/%"

start "" "%BROWSER%" --app="%FILEURL%" --user-data-dir="%BASE%dist\browser-profile" --window-size=1440,900 --no-first-run --no-default-browser-check
endlocal
