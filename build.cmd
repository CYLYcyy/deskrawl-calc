@echo off
chcp 65001 >nul
setlocal

rem 两个前端的构建入口：双击即可，或在命令行 build.cmd [debug|release] [nopause]
rem   1) 网页：重建 knowledge\ 与 dist\deskrawl-lab.html（node tools\flow.mjs build）
rem   2) 桌面：desktop\build.cmd（.NET 8 SDK 缺失时跳过，退出码 2）
cd /d "%~dp0"

set "DCFG="
set "CFGNAME=Release"
set "NOPAUSE="
:args
if "%~1"=="" goto argsdone
if /i "%~1"=="debug" (set "DCFG=debug" & set "CFGNAME=Debug")
if /i "%~1"=="release" (set "DCFG=release" & set "CFGNAME=Release")
if /i "%~1"=="nopause" set "NOPAUSE=1"
shift
goto args
:argsdone

set "RC=0"
set "DSK=0"

echo === 1/2 网页前端 ===
where node >nul 2>nul
if errorlevel 1 (
    echo [失败] 没找到 node，网页产物与桌面端都构建不了。装 Node.js 后重试。
    set "RC=1"
    goto done
)
node tools\flow.mjs build
if errorlevel 1 (
    echo.
    echo [失败] 网页构建失败，看上面的输出。
    set "RC=1"
    goto done
)

echo.
echo === 2/2 桌面端 ===
call desktop\build.cmd %DCFG%
set "DSK=%ERRORLEVEL%"
if "%DSK%"=="2" (
    echo [跳过] 桌面端没有构建：本机缺 .NET 8 SDK。网页产物已生成。
    set "DSK=skip"
) else if not "%DSK%"=="0" (
    echo.
    echo [失败] 桌面端构建失败（退出码 %DSK%）。
    set "RC=1"
)

:done
echo.
if "%RC%"=="0" (
    echo [完成] 网页: dist\deskrawl-lab.html
    if "%DSK%"=="0" echo [完成] 桌面: desktop\DeskrawlLab.App\bin\%CFGNAME%\net8.0-windows\DeskrawlLab.exe
) else (
    echo [完成] 有步骤失败，见上面的输出。
)
if not defined NOPAUSE pause
exit /b %RC%
