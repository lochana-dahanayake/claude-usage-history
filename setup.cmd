@echo off
rem Installs the plugin for every session and keeps its history in the data folder
rem beside this file. Run it once, and again after a reinstall.
setlocal
set "here=%~dp0"
set "here=%here:~0,-1%"

where claude >nul 2>nul
if errorlevel 1 (
  echo Install Claude Code first, then run this again.
  goto end
)

call claude plugin marketplace add "%here%" || goto failed
call claude plugin install usage-history@usage-history --scope user || goto failed
echo {"folder":"%here:\=/%/data"}| claude plugin configure usage-history@usage-history --values-stdin || goto failed

echo.
echo Done. Open Claude Code and type /usage-history
goto end

:failed
echo.
echo Setup didn't finish. The message above says why.

:end
if not "%1"=="/quiet" pause
