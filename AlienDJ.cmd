@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 and run again. & goto fail)
where python >nul 2>nul || (echo Install Python 3.10 or later and run again. & goto fail)
if not exist "node_modules\express" call npm.cmd ci --omit=dev --no-audit --no-fund
if not exist "node_modules\express" goto fail
if not exist ".runtime\win\Scripts\python.exe" python -m venv .runtime\win
set "ALIENDJ_PYTHON=%CD%\.runtime\win\Scripts\python.exe"
if not exist "%ALIENDJ_PYTHON%" goto fail
"%ALIENDJ_PYTHON%" -c "import yt_dlp_ejs,yt_dlp, mutagen, imageio_ffmpeg" >nul 2>nul
if errorlevel 1 (
  "%ALIENDJ_PYTHON%" -m pip install -r requirements.txt || goto fail
  "%ALIENDJ_PYTHON%" -m pip install imageio-ffmpeg==0.8.2 || goto fail
)
for %%F in (".runtime\win\Lib\site-packages\imageio_ffmpeg\binaries\ffmpeg*.exe") do set "ALIENDJ_FFMPEG=%%~fF"
if not exist "%ALIENDJ_FFMPEG%" goto fail
node server.js --open
if errorlevel 1 goto fail
exit /b 0
:fail
echo AlienDJ could not start.
if not defined ALIENDJ_TEST pause
exit /b 1
