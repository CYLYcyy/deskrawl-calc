@echo off
chcp 65001 >nul
setlocal

rem 游戏内模组（第四端）手动构建入口：双击或在命令行运行
rem   用法：mod\build.cmd [debug|release] [GameDir] [deploy]
rem   例：  mod\build.cmd release "D:\Games\Deskrawl"
rem         mod\build.cmd release "D:\Games\Deskrawl" deploy   ^(同时拷到 游戏目录\BepInEx\plugins ^)
rem 仓库根是上一级（desktop\build.cmd 同样的约定）
pushd "%~dp0.." >nul

set "CONFIG=Release"
if /i "%~1"=="debug" (set "CONFIG=Debug" & shift)
if /i "%~1"=="release" (set "CONFIG=Release" & shift)

set "GAMEDIR=%~1"
if not "%GAMEDIR%"=="" shift
if "%GAMEDIR%"=="" if defined DESKRAWL_GAME_DIR set "GAMEDIR=%DESKRAWL_GAME_DIR%"

set "DEPLOY="
if /i "%~1"=="deploy" set "DEPLOY=1"

rem SDK 优先用户级目录，其次 PATH（与 desktop\build.cmd 同口径）
set "DOTNET=%LOCALAPPDATA%\dotnet\dotnet.exe"
if not exist "%DOTNET%" set "DOTNET=dotnet"
if /i "%DOTNET%"=="dotnet" (
    where dotnet >nul 2>nul
    if errorlevel 1 (
        echo [跳过] 未找到 .NET SDK（检查了 %LOCALAPPDATA%\dotnet\dotnet.exe 和 PATH）。
        echo        装 .NET 6+ SDK 后重试；脚本没坏，是这台机器缺 SDK。
        popd >nul
        exit /b 2
    )
)
"%DOTNET%" --list-sdks 2>nul | findstr /r "." >nul
if errorlevel 1 (
    echo [跳过] %DOTNET% 里没有 SDK（只有运行时）。装 .NET 6+ SDK 后重试。
    popd >nul
    exit /b 2
)

rem 依赖程序集来自游戏目录的 BepInEx；缺了就直接说清，别让 MSBuild 报一堆找不到引用
if "%GAMEDIR%"=="" set "GAMEDIR=C:\Program Files\Steam\steamapps\common\Deskrawl"
if not exist "%GAMEDIR%\BepInEx\core\BepInEx.Core.dll" (
    echo [失败] 找不到游戏目录下的 BepInEx：%GAMEDIR%\BepInEx\core\BepInEx.Core.dll
    echo        用法：mod\build.cmd [debug^|release] [GameDir] [deploy]
    echo        例：  mod\build.cmd release "D:\Games\Deskrawl"
    popd >nul
    exit /b 1
)

echo [构建] 配置: %CONFIG%
echo [构建] 游戏目录: %GAMEDIR%
if defined DEPLOY (
    "%DOTNET%" build "mod\DeskrawlProbe.csproj" -c %CONFIG% -v q --nologo -p:GameDir="%GAMEDIR%" -p:DeployToGame=true
) else (
    "%DOTNET%" build "mod\DeskrawlProbe.csproj" -c %CONFIG% -v q --nologo -p:GameDir="%GAMEDIR%"
)
set "ERR=%ERRORLEVEL%"
if not "%ERR%"=="0" (
    echo.
    echo [失败] 模组构建失败，退出码 %ERR%
    popd >nul
    exit /b %ERR%
)

set "DLL=mod\bin\%CONFIG%\net6.0\DeskrawlProbe.dll"
if not exist "%DLL%" (
    echo [失败] 构建返回成功，但找不到产物: %DLL%
    popd >nul
    exit /b 1
)
echo.
echo [完成] 产物: %DLL%
if /i "%CONFIG%"=="Release" echo [完成] 可安装: mod\dist\DeskrawlProbe.dll
if defined DEPLOY echo [完成] 已拷贝到: %GAMEDIR%\BepInEx\plugins\DeskrawlProbe.dll
popd >nul
exit /b 0
