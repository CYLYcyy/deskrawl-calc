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

rem 桌面端界面 = WPF 壳 + WebView2 载入 dist\deskrawl-lab.html（与 web 同一份单文件）。
rem 仓库根 build.cmd 会先跑 flow build；单跑本脚本时若缺 dist，就尝试自己生成一次。
echo [构建] 准备网页单文件 dist\deskrawl-lab.html
if not exist "dist\deskrawl-lab.html" (
    where node >nul 2>nul
    if errorlevel 1 (
        echo [失败] 缺 dist\deskrawl-lab.html，且本机没有 node，无法生成网页资源。
        echo        先在仓库根运行：node tools\flow.mjs build
        popd >nul
        exit /b 1
    )
    node "tools\flow.mjs" build
    if errorlevel 1 (
        echo [失败] node tools\flow.mjs build 没有成功，桌面端缺网页资源。
        popd >nul
        exit /b 1
    )
)
if not exist "dist\deskrawl-lab.html" (
    echo [失败] 仍然没有 dist\deskrawl-lab.html，桌面端没有页面可载。
    popd >nul
    exit /b 1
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

rem WebView2 壳只负责窗口，界面来自输出目录里的网页副本；缺了它运行期只会停在提示页。
set "WEBCOPY=desktop\DeskrawlLab.App\bin\%CONFIG%\net8.0-windows\web\deskrawl-lab.html"
if not exist "%WEBCOPY%" (
    echo.
    echo [失败] 构建返回成功，但输出目录缺网页资源: %WEBCOPY%
    popd >nul
    exit /b 1
)

echo.
echo [完成] 产物: %EXE%
echo [完成] 页面: %WEBCOPY%
echo [提示] 运行需要 Microsoft Edge WebView2 Runtime（Win10/11 通常自带；缺失时程序会给出获取指引）。
popd >nul
exit /b 0
