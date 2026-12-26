@echo off
setlocal
chcp 65001 >nul
set "cli=%LOCALAPPDATA%\OpenAI\Codex\bin\codex.exe"
if not exist "%cli%" set "cli=codex.exe"
"%cli%" plugin remove token-board@token-board-local
if errorlevel 1 goto fail
"%cli%" plugin marketplace remove token-board-local
if errorlevel 1 goto fail
echo 已卸载。设置和已导入的统计保留在本机。
if not "%~1"=="--test" pause
exit /b 0
:fail
echo 卸载未完成，请检查上方输出。
if not "%~1"=="--test" pause
exit /b 1

