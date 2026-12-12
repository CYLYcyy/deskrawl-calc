@echo off
chcp 65001 >nul
setlocal

set "CONFIG=Release"
if /i "%~1"=="debug" set "CONFIG=Debug"
if /i "%~1"=="release" set "CONFIG=Release"

set "EXE=%~dp0DeskrawlLab.App\bin\%CONFIG%\net8.0-windows\DeskrawlLab.exe"

if not exist "%EXE%" (
    echo [运行] 未找到 %CONFIG% 产物，先构建...
    call "%~dp0build.cmd" %CONFIG%
    if errorlevel 1 (
        echo [失败] 构建失败，无法启动。
        exit /b 1
    )
)

if not exist "%EXE%" (
    echo [失败] 构建后仍找不到产物: %EXE%
    exit /b 1
)

echo [运行] 启动: %EXE%
rem 分离启动：cmd 不等待窗口关闭
start "" "%EXE%"
exit /b 0
