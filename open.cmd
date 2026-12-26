@echo off
setlocal
chcp 65001 >nul
set "runtime=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%runtime%" set "runtime=node.exe"
"%runtime%" "%~dp0plugins\token-board\board.cjs" open
if errorlevel 1 pause

