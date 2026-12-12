@echo off
chcp 65001 >nul
setlocal

rem 切到仓库根：本文件在 desktop\ 下，根目录是上一级
rem （仓库从 src\Desktop 搬到 desktop\ 后这里没跟着改，曾一跑就 MSB1009，见 check-desktop-assets 第 5 组）
pushd "%~dp0.." >nul

set "CONFIG=Release"
if /i "%~1"=="debug" set "CONFIG=Debug"
if /i "%~1"=="release" set "CONFIG=Release"

rem 本机 SDK 可能装在用户级目录，Program Files 下的 dotnet 只有运行时
set "DOTNET=%LOCALAPPDATA%\dotnet\dotnet.exe"
if not exist "%DOTNET%" set "DOTNET=dotnet"

if /i "%DOTNET%"=="dotnet" (
    where dotnet >nul 2>nul
    if errorlevel 1 (
        echo [跳过] 未找到 .NET（检查了 %LOCALAPPDATA%\dotnet\dotnet.exe 和 PATH）。
        echo        装 .NET 8 SDK 后重试；脚本没坏，是这台机器缺 SDK。
        popd >nul
        exit /b 2
    )
)

rem 只有运行时没有 SDK 时 dotnet build 会以 MSB 报「找不到 SDK」——提前说清，别让人以为脚本坏了
"%DOTNET%" --list-sdks 2>nul | findstr /r "." >nul
if errorlevel 1 (
    echo [跳过] %DOTNET% 里没有 SDK（只有运行时）。装 .NET 8 SDK 后重试。
    popd >nul
    exit /b 2
)

echo [构建] 使用: %DOTNET%
echo [构建] 配置: %CONFIG%
"%DOTNET%" build "desktop\DeskrawlLab.sln" -c %CONFIG% -v q --nologo
set "ERR=%ERRORLEVEL%"

if not "%ERR%"=="0" (
    echo.
    echo [失败] 构建失败，退出码 %ERR%
    popd >nul
    exit /b %ERR%
)

set "EXE=desktop\DeskrawlLab.App\bin\%CONFIG%\net8.0-windows\DeskrawlLab.exe"
if not exist "%EXE%" (
    echo.
    echo [失败] 构建返回成功，但找不到产物: %EXE%
    popd >nul
    exit /b 1
)

echo.
echo [完成] 产物: %EXE%
popd >nul
exit /b 0
