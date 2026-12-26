@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "cli=%LOCALAPPDATA%\OpenAI\Codex\bin\codex.exe"
if not exist "%cli%" set "cli=codex.exe"
set "runtime=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%runtime%" set "runtime=node.exe"
"%runtime%" -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)"
if errorlevel 1 goto fail
"%cli%" plugin marketplace add "%CD%"
if errorlevel 1 goto fail
"%cli%" plugin add token-board@token-board-local
if errorlevel 1 goto fail
"%cli%" plugin list --marketplace token-board-local
if errorlevel 1 goto fail
echo.
echo 安装完成。请重新打开 ChatGPT 桌面版，在新的本地 Codex 对话中输入「查看 Token 看板」。
echo 完整面板请说「打开实时 Token 看板」。请保留安装文件夹。
if not "%~1"=="--test" pause
exit /b 0
:fail
echo 安装未完成，请检查 Codex CLI、本地插件权限及 Node.js 24 或更高版本。
if not "%~1"=="--test" pause
exit /b 1

