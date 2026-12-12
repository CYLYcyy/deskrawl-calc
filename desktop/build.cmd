@echo off
chcp 65001 >nul
setlocal

rem 切换到仓库根目录，保证从任意位置调用都能找到解决方案
pushd "%~dp0..\.." >nul

set "CONFIG=Release"
if /i "%~1"=="debug" set "CONFIG=Debug"
if /i "%~1"=="release" set "CONFIG=Release"

rem 本机的 SDK 装在用户级目录，系统 dotnet 只有运行时
set "DOTNET=%LOCALAPPDATA%\dotnet\dotnet.exe"
if not exist "%DOTNET%" set "DOTNET=dotnet"

if /i "%DOTNET%"=="dotnet" (
    where dotnet >nul 2>nul
    if errorlevel 1 (
        echo [错误] 未找到 .NET SDK。
        echo         已检查 %LOCALAPPDATA%\dotnet\dotnet.exe 和 PATH 上的 dotnet。
        echo         请安装 .NET 8 SDK 后重试。
        popd >nul
        exit /b 1
    )
)

echo [构建] 使用: %DOTNET%
echo [构建] 配置: %CONFIG%
"%DOTNET%" build "src\Desktop\DeskrawlLab.sln" -c %CONFIG% -v q --nologo
set "ERR=%ERRORLEVEL%"

if not "%ERR%"=="0" (
    echo.
    echo [失败] 构建失败，退出码 %ERR%
    popd >nul
    exit /b %ERR%
)

set "EXE=src\Desktop\DeskrawlLab.App\bin\%CONFIG%\net8.0-windows\DeskrawlLab.exe"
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
