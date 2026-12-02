@echo off
rem Publish the desktop app as a self-contained single-file exe that ships its own node runtime.
rem Usage: src\Desktop\publish.cmd [output-dir]
setlocal
set ROOT=%~dp0..\..
set OUT=%~1
if "%OUT%"=="" set OUT=%ROOT%\dist
set DOTNET=%LOCALAPPDATA%\dotnet\dotnet.exe
if not exist "%DOTNET%" set DOTNET=dotnet

echo === 1/4 publish (win-x64, self-contained, single file) ===
"%DOTNET%" publish "%ROOT%\src\Desktop\DeskrawlLab.App\DeskrawlLab.App.csproj" -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -p:DebugType=none -o "%OUT%" --nologo
if errorlevel 1 goto fail

echo === 2/4 strip debug files ===
del /q "%OUT%\*.pdb" 2>nul
del /q "%OUT%\*.xml" 2>nul

echo === 3/4 bundle node runtime ===
if exist "%OUT%\core\node.exe" del /q "%OUT%\core\node.exe"
for /f "delims=" %%N in ('where node 2^>nul') do (
  if exist "%%N" (
    copy /y "%%N" "%OUT%\core\node.exe" >nul
    echo    node: %%N
    goto nodedone
  )
)
echo    [warn] node.exe not found on this machine; target needs Node installed
:nodedone

echo === 4/4 verify ===
if not exist "%OUT%\core\bridge.mjs" (echo [FAIL] core\bridge.mjs missing & goto fail)
if not exist "%OUT%\DeskrawlLab.exe" (echo [FAIL] DeskrawlLab.exe missing & goto fail)

echo.
echo Output: %OUT%
for %%F in ("%OUT%\DeskrawlLab.exe") do echo   DeskrawlLab.exe  %%~zF bytes
for %%F in ("%OUT%\core\node.exe") do echo   core\node.exe    %%~zF bytes
echo.
echo Self-check: copy the folder anywhere, double-click DeskrawlLab.exe.
exit /b 0

:fail
echo.
echo [FAIL] publish did not finish.
exit /b 1
