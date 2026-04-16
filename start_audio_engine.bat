@echo off
setlocal

:: SUPPORT FOR FLAGS
if "%1"=="--install" goto INSTALL
if "%1"=="--uninstall" goto UNINSTALL
if "%1"=="--silent" goto SILENT
if "%1"=="--help" goto HELP
if "%1"=="-h" goto HELP
if "%1"=="--h" goto HELP

title YouTube Audio Engine (UV Mode)
echo ------------------------------------------
echo 🚀 YouTube Audio Engine Setup (Windows)
echo ------------------------------------------

:: Prevent Python from creating __pycache__ (Chrome doesn't allow _ folders in extensions)
set PYTHONDONTWRITEBYTECODE=1
for /d /r . %%d in (__pycache__) do @if exist "%%d" rd /s /q "%%d" 2>nul

:: 1. Check for Python
where python >nul 2>nul
if %errorlevel% neq 0 (
    echo ❌ Error: Python is not installed.
    echo Please install Python from https://www.python.org/
    pause
    exit /b 1
)

:: 2. Ensure uv is installed
where uv >nul 2>nul
if %errorlevel% neq 0 (
    echo 💡 uv not found. Installing uv...
    powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
    set "PATH=%USERPROFILE%\.local\bin;%PATH%"
)

:: 3. Synchronize project environment (Updates yt-dlp)
echo 📦 Synchronizing dependencies...
uv sync --no-dev

:: 4. Launch the engine with health monitoring
echo ✅ Everything is ready!
echo 📡 Starting server on http://127.0.0.1:8000
echo 🔄 Health monitoring enabled (auto-restart on failure)
echo 🔒 Keep this window open while using the extension.
echo 💡 Pro-tip: Run 'start_audio_engine.bat --install' to run permanently in bg.
echo ------------------------------------------

powershell -ExecutionPolicy Bypass -File "%~dp0run_engine.ps1" -Foreground
pause
exit /b 0

:SILENT
:: Silently sync and run (used by background service)
:: Redirect all output to engine.log for background debugging
echo --- Service Started %DATE% %TIME% --- > engine.log

:: Set mode to service
set ENGINE_MODE=service
set PYTHONDONTWRITEBYTECODE=1

uv sync --no-dev >> engine.log 2>&1
powershell -ExecutionPolicy Bypass -File "%~dp0run_engine.ps1" >> engine.log 2>&1
exit /b 0

:INSTALL
set "STARTUP_FOLDER=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT_PATH=%STARTUP_FOLDER%\YouTubeAudioEngine.lnk"

if exist "%SHORTCUT_PATH%" (
    echo ℹ️  Service is already installed and will start at login.
    pause
    exit /b 0
)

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
exit /b 0

:UNINSTALL
echo 🗑️ Removing Resident Service...
set "STARTUP_FOLDER=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT_PATH=%STARTUP_FOLDER%\YouTubeAudioEngine.lnk"

if not exist "%SHORTCUT_PATH%" (
    echo ℹ️  No service found to uninstall.
    pause
    exit /b 0
)

del "%SHORTCUT_PATH%" 2>nul
taskkill /f /im python.exe /fi "WINDOWTITLE eq YouTube Audio Engine*" 2>nul
echo ✅ Service removed.
pause
exit /b 0

:HELP
echo Usage: start_audio_engine.bat [OPTION]
echo.
echo Options:
echo   (none)      Start the engine in the foreground (manual)
echo   --install   Register as a permanent background service
echo   --uninstall Remove the background service
echo   --help      Show this help message
exit /b 0
