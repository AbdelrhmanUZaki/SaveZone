@echo off
setlocal EnableExtensions EnableDelayedExpansion

set "PROJECT_DIR=%~dp0"
pushd "%PROJECT_DIR%" >nul 2>nul
if %errorlevel% neq 0 (
    echo ❌ Error: Could not change to project directory: "%PROJECT_DIR%"
    exit /b 1
)
set "DID_PUSHD=1"

set "SERVER_PORT=18743"
set "BOOTSTRAP_UV=0"
set "NO_SYNC=0"
set "ACTION=start"

:: ── Flag parsing (supports multiple flags) ────────────────────────────────────
:PARSE_ARGS
if "%~1"=="" goto END_PARSE
if "%~1"=="--install" (
    set "ACTION=install"
) else if "%~1"=="--uninstall" (
    set "ACTION=uninstall"
) else if "%~1"=="--silent" (
    set "ACTION=silent"
) else if "%~1"=="--doctor" (
    set "ACTION=doctor"
) else if "%~1"=="--bootstrap-uv" (
    set "BOOTSTRAP_UV=1"
) else if "%~1"=="--no-sync" (
    set "NO_SYNC=1"
) else if "%~1"=="--help" (
    set "ACTION=help"
) else if "%~1"=="-h" (
    set "ACTION=help"
) else if "%~1"=="--h" (
    set "ACTION=help"
) else (
    call :SHOW_HELP
    echo.
    echo ❌ Unknown option: %~1
    call :EXIT 1
)
shift
goto PARSE_ARGS
:END_PARSE

if "%ACTION%"=="help" (
    call :SHOW_HELP
    call :EXIT 0
)
if "%ACTION%"=="doctor" (
    call :DOCTOR
    set "RC=%errorlevel%"
    call :EXIT %RC%
)
if "%ACTION%"=="install" goto INSTALL
if "%ACTION%"=="uninstall" goto UNINSTALL
if "%ACTION%"=="silent" goto SILENT

title YouTube Audio Engine (UV Mode)
echo ------------------------------------------
echo 🚀 YouTube Audio Engine Setup (Windows)
echo ------------------------------------------

call :PREPARE_PROJECT
if %errorlevel% neq 0 call :EXIT %errorlevel%
call :ENSURE_ENGINE_READY
if %errorlevel% neq 0 call :EXIT %errorlevel%

call :PORT_IN_USE %SERVER_PORT%
if "!PORT_IN_USE_RESULT!"=="1" (
    echo ❌ Port %SERVER_PORT% is already in use.
    echo This usually means the engine (or another server) is already running.
    echo.
    echo Listening process(es):
    call :PORT_LISTENERS %SERVER_PORT%
    echo.
    echo Tip: Stop the existing process/service, then re-run start_audio_engine.bat
    pause
    call :EXIT 1
)

echo ✅ Everything is ready!
echo 📡 Starting server on http://127.0.0.1:%SERVER_PORT%
echo 🔄 Health monitoring enabled (auto-restart on failure)
echo 🔒 Keep this window open while using the extension.
echo 💡 Pro-tip: Run 'start_audio_engine.bat --install' to run permanently in bg.
echo ------------------------------------------

powershell -ExecutionPolicy Bypass -File "%~dp0run_engine.ps1" -Foreground
pause
call :EXIT 0

:SILENT
:: Silently run (used by background service)
:: Redirect all output to engine.log for background debugging
echo --- Service Started %DATE% %TIME% --- > engine.log

:: Set mode to service
set ENGINE_MODE=service
call :PREPARE_PROJECT >> engine.log 2>&1
call :ENSURE_ENGINE_READY >> engine.log 2>&1

call :PORT_IN_USE %SERVER_PORT%
if "!PORT_IN_USE_RESULT!"=="1" (
    echo ❌ Port %SERVER_PORT% is already in use. >> engine.log
    echo Listening process(es): >> engine.log
    call :PORT_LISTENERS %SERVER_PORT% >> engine.log 2>&1
    call :EXIT 1
)

powershell -ExecutionPolicy Bypass -File "%~dp0run_engine.ps1" >> engine.log 2>&1
call :EXIT 0

:INSTALL
set "STARTUP_FOLDER=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT_PATH=%STARTUP_FOLDER%\YouTubeAudioEngine.lnk"

if exist "%SHORTCUT_PATH%" (
    echo ℹ️  Service is already installed and will start at login.
    pause
    call :EXIT 0
)

call :PREPARE_PROJECT
if %errorlevel% neq 0 call :EXIT %errorlevel%
call :ENSURE_ENGINE_READY
if %errorlevel% neq 0 call :EXIT %errorlevel%

echo 🔧 Installing Resident Service...
:: Create VBS if missing
if not exist "hidden_launcher.vbs" (
    echo ' YouTube Audio Engine - Stealth Launcher > hidden_launcher.vbs
    echo Set WshShell = CreateObject("WScript.Shell") >> hidden_launcher.vbs
    echo strPath = WshShell.CurrentDirectory ^& "\start_audio_engine.bat --silent" >> hidden_launcher.vbs
    echo WshShell.Run chr(34) ^& strPath ^& chr(34), 0 >> hidden_launcher.vbs
    echo Set WshShell = Nothing >> hidden_launcher.vbs
)

:: Create Shortcut in Startup Folder
set "SCRIPT_PATH=%~dp0hidden_launcher.vbs"

powershell "$s=(New-Object -COM WScript.Shell).CreateShortcut('%SHORTCUT_PATH%');$s.TargetPath='%SCRIPT_PATH%';$s.WorkingDirectory='%~dp0';$s.Save()"

echo ✅ Service registered! It will now start automatically when you log in.
echo 🏠 Starting it now in the background...
start "" wscript "hidden_launcher.vbs"
echo 📡 Done. You can close this window.
pause
call :EXIT 0

:UNINSTALL
echo 🗑️ Removing Resident Service...
set "STARTUP_FOLDER=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT_PATH=%STARTUP_FOLDER%\YouTubeAudioEngine.lnk"

if not exist "%SHORTCUT_PATH%" (
    echo ℹ️  No service found to uninstall.
    pause
    call :EXIT 0
)

del "%SHORTCUT_PATH%" 2>nul
call :STOP_RUNNING_ENGINE_BEST_EFFORT >nul 2>nul
echo ✅ Service removed.
pause
call :EXIT 0

:HELP
call :SHOW_HELP
call :EXIT 0

:: ── Helpers ───────────────────────────────────────────────────────────────────

:SHOW_HELP
echo Usage: start_audio_engine.bat [OPTION]
echo.
echo Options:
echo   (none)          Start the engine in the foreground (manual)
echo   --install       Register as a background service (starts at login)
echo   --uninstall     Remove the background service
echo   --doctor        Validate prerequisites and show status
echo   --bootstrap-uv  Install uv automatically (requires PowerShell + network)
echo   --no-sync       Do not run 'uv sync' automatically (requires existing .venv)
echo   --help          Show this help message
exit /b 0

:PREPARE_PROJECT
:: Prevent Python from creating __pycache__ (Chrome doesn't allow _ folders in extensions)
set PYTHONDONTWRITEBYTECODE=1
for /d /r "%PROJECT_DIR%" %%d in (__pycache__) do @if exist "%%d" rd /s /q "%%d" 2>nul
exit /b 0

:ENSURE_PYTHON
where python >nul 2>nul
if %errorlevel% neq 0 (
    echo ❌ Error: Python is not installed.
    echo Please install Python from https://www.python.org/
    exit /b 1
)
exit /b 0

:ENSURE_UV
where uv >nul 2>nul
if %errorlevel%==0 exit /b 0

if "%BOOTSTRAP_UV%"=="1" (
    echo 💡 uv not found. Bootstrapping uv...
    powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
    set "PATH=%USERPROFILE%\.local\bin;%PATH%"
    where uv >nul 2>nul
    if %errorlevel% neq 0 (
        echo ❌ uv bootstrap did not place uv on PATH. Ensure %USERPROFILE%\.local\bin is in PATH, then re-run.
        exit /b 1
    )
    exit /b 0
)

echo ❌ uv is not installed. Install uv, or re-run with --bootstrap-uv.
exit /b 1

:ENSURE_ENGINE_READY
call :ENSURE_PYTHON || exit /b %errorlevel%

:: Prefer pre-built local venv (no network, no uv required).
if exist "%PROJECT_DIR%.venv\Scripts\python.exe" (
    exit /b 0
)

if "%NO_SYNC%"=="1" (
    echo ❌ Missing "%PROJECT_DIR%.venv". Run "uv sync --no-dev" once (or re-run without --no-sync).
    exit /b 1
)

call :ENSURE_UV || exit /b %errorlevel%
echo 📦 Preparing local environment (uv sync)...
uv sync --no-dev
if %errorlevel% neq 0 (
    echo ❌ Environment setup failed (uv sync error). Check output above.
    exit /b 1
)
if not exist "%PROJECT_DIR%.venv\Scripts\python.exe" (
    echo ❌ Environment setup failed (missing "%PROJECT_DIR%.venv\Scripts\python.exe"). Check output above.
    exit /b 1
)
exit /b 0

:PORT_IN_USE
set "PORT_IN_USE_RESULT=0"
for /f "tokens=1,2,3,4,5" %%a in ('netstat -ano ^| findstr /R /C:":%~1 .*LISTENING"') do (
    set "PORT_IN_USE_RESULT=1"
)
exit /b 0

:PORT_LISTENERS
netstat -ano | findstr /R /C:":%~1 .*LISTENING"
exit /b 0

:STOP_RUNNING_ENGINE_BEST_EFFORT
set "PID="
if exist "%PROJECT_DIR%engine.lock" (
    set /p PID=<"%PROJECT_DIR%engine.lock"
) else if exist "%PROJECT_DIR%engine.pid" (
    set /p PID=<"%PROJECT_DIR%engine.pid"
)
if not "%PID%"=="" (
    taskkill /PID %PID% /T /F 2>nul
)
exit /b 0

:DOCTOR
echo ------------------------------------------
echo 🩺 YouTube Audio Engine - Doctor (Windows)
echo ------------------------------------------
echo Project: %PROJECT_DIR%
echo.

where cmd >nul 2>nul && echo ✅ cmd || echo ❌ cmd (required)
where powershell >nul 2>nul && echo ✅ powershell || echo ❌ powershell (required)
where python >nul 2>nul && echo ✅ python || echo ❌ python (required)
where uv >nul 2>nul && echo ✅ uv || echo ⚠️  uv (recommended; required for auto setup)

if exist "%PROJECT_DIR%.venv\Scripts\python.exe" (
    echo ✅ .venv present
) else (
    echo ⚠️  .venv missing (run: uv sync --no-dev)
)

call :PORT_IN_USE %SERVER_PORT%
if "!PORT_IN_USE_RESULT!"=="1" (
    echo ⚠️  Port %SERVER_PORT% is in use
) else (
    echo ✅ Port %SERVER_PORT% free
)

set "STARTUP_FOLDER=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT_PATH=%STARTUP_FOLDER%\YouTubeAudioEngine.lnk"
if exist "%SHORTCUT_PATH%" (
    echo Installed: startup shortcut present (%SHORTCUT_PATH%)
) else (
    echo Installed: not installed
)
echo ------------------------------------------
exit /b 0

:EXIT
set "RC=%~1"
if "%DID_PUSHD%"=="1" popd >nul 2>nul
exit /b %RC%
