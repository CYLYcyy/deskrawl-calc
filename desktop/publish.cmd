@echo off
rem Publish the desktop app as a self-contained single-file exe that ships its own node runtime.
rem Usage: desktop\publish.cmd [output-dir]
rem 本文件在 desktop\ 下，仓库根是上一级（曾写 ..\..\，搬家后就指到 C:\ 去了）
setlocal
set ROOT=%~dp0..
set OUT=%~1
if "%OUT%"=="" set OUT=%ROOT%\dist
set DOTNET=%LOCALAPPDATA%\dotnet\dotnet.exe
if not exist "%DOTNET%" set DOTNET=dotnet

echo === 1/4 publish (win-x64, self-contained, single file) ===
"%DOTNET%" publish "%ROOT%\desktop\DeskrawlLab.App\DeskrawlLab.App.csproj" -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -p:DebugType=none -o "%OUT%" --nologo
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
rem WebView2 壳的界面是 web\deskrawl-lab.html（与 web 同一份单文件），缺了它安装包点开只剩报错页
if not exist "%OUT%\web\deskrawl-lab.html" (echo [FAIL] web\deskrawl-lab.html missing & goto fail)

echo.
echo Output: %OUT%
for %%F in ("%OUT%\DeskrawlLab.exe") do echo   DeskrawlLab.exe  %%~zF bytes
if exist "%OUT%\core\node.exe" for %%F in ("%OUT%\core\node.exe") do echo   core\node.exe    %%~zF bytes
echo.
echo Self-check: copy the folder anywhere, double-click DeskrawlLab.exe.
exit /b 0

:fail
echo.
echo [FAIL] publish did not finish.
exit /b 1
