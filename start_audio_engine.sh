#!/bin/bash

# YouTube Audio Engine - Professional UV-Only Installer & Launcher
# Works on Mac and Linux

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
UV_BIN=$(which uv || echo "/usr/local/bin/uv")

# Prevent Python from creating __pycache__ (Chrome doesn't allow _ folders in extensions)
export PYTHONDONTWRITEBYTECODE=1
find . -name "__pycache__" -type d -exec rm -rf {} + 2>/dev/null

# OS Detection
OS_TYPE="$(uname)"
PLIST_PATH="$HOME/Library/LaunchAgents/com.youtube-audio-engine.plist"
SYSTEMD_DIR="$HOME/.config/systemd/user"
SERVICE_PATH="$SYSTEMD_DIR/youtube-audio-engine.service"

show_help() {
    echo "Usage: ./start_audio_engine.sh [OPTION]"
    echo ""
    echo "Options:"
    echo "  (none)      Start the engine in the foreground (manual)"
    echo "  --install   Register as a permanent background service"
    echo "  --uninstall Remove the background service"
    echo "  --help      Show this help message"
}

install_service() {
    # Existence Check
    if [ "$OS_TYPE" == "Darwin" ] && [ -f "$PLIST_PATH" ]; then
        echo "ℹ️  Service is already installed on this Mac."
        exit 0
    elif [ "$OS_TYPE" == "Linux" ] && [ -f "$SERVICE_PATH" ]; then
        echo "ℹ️  Service is already installed on this Linux system."
        exit 0
    fi

    echo "🔧 Installing Resident Service..."
    
    if [ "$OS_TYPE" == "Darwin" ]; then
        # macOS launchd logic
        mkdir -p "$HOME/Library/LaunchAgents"
        cat <<EOF > "$PLIST_PATH"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.youtube-audio-engine</string>
    <key>ProgramArguments</key>
    <array>
        <string>$UV_BIN</string>
        <string>run</string>
        <string>--project</string>
        <string>$PROJECT_DIR</string>
        <string>uvicorn</string>
        <string>server:app</string>
        <string>--host</string>
        <string>127.0.0.1</string>
        <string>--port</string>
        <string>8000</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>WorkingDirectory</key>
    <string>$PROJECT_DIR</string>
    <key>StandardOutPath</key>
    <string>$PROJECT_DIR/engine.log</string>
    <key>StandardErrorPath</key>
    <string>$PROJECT_DIR/engine.log</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PYTHONDONTWRITEBYTECODE</key>
        <string>1</string>
        <key>ENGINE_MODE</key>
        <string>service</string>
    </dict>
</dict>
</plist>
EOF
        launchctl unload "$PLIST_PATH" 2>/dev/null
        launchctl load "$PLIST_PATH"
    elif [ "$OS_TYPE" == "Linux" ]; then
        # Linux systemd logic
        mkdir -p "$SYSTEMD_DIR"
        cat <<EOF > "$SERVICE_PATH"
[Unit]
Description=YouTube Audio Engine
After=network.target

[Service]
Environment=PYTHONDONTWRITEBYTECODE=1
Environment=ENGINE_MODE=service
ExecStart=$UV_BIN run --project $PROJECT_DIR uvicorn server:app --host 127.0.0.1 --port 8000
Restart=always
WorkingDirectory=$PROJECT_DIR
StandardOutput=append:$PROJECT_DIR/engine.log
StandardError=append:$PROJECT_DIR/engine.log

[Install]
WantedBy=default.target
EOF
        systemctl --user daemon-reload
        systemctl --user enable youtube-audio-engine
        systemctl --user start youtube-audio-engine
    else
        echo "❌ Unsupported OS for auto-install: $OS_TYPE"
        exit 1
    fi
    
    echo "✅ Service registered and started!"
    echo "🏠 You can now close this terminal. The engine will run invisibly in the background."
    echo "💡 To stop it, run: ./start_audio_engine.sh --uninstall"
}

uninstall_service() {
    # Existence Check
    if [ "$OS_TYPE" == "Darwin" ] && [ ! -f "$PLIST_PATH" ]; then
        echo "ℹ️  No service found to uninstall."
        exit 0
    elif [ "$OS_TYPE" == "Linux" ] && [ ! -f "$SERVICE_PATH" ]; then
        echo "ℹ️  No service found to uninstall."
        exit 0
    fi

    echo "🗑️ Removing Resident Service..."
    if [ "$OS_TYPE" == "Darwin" ]; then
        launchctl unload "$PLIST_PATH" 2>/dev/null
        rm "$PLIST_PATH" 2>/dev/null
    elif [ "$OS_TYPE" == "Linux" ]; then
        systemctl --user stop youtube-audio-engine 2>/dev/null
        systemctl --user disable youtube-audio-engine 2>/dev/null
        rm "$SERVICE_PATH" 2>/dev/null
        systemctl --user daemon-reload
    fi
    echo "✅ Service removed and stopped."
}

# MAIN LOGIC
case "$1" in
    --install)
        install_service
        exit 0
        ;;
    --uninstall)
        uninstall_service
        exit 0
        ;;
    --help|-h|--h)
        show_help
        exit 0
        ;;
esac

# Regular Foreground Launch
echo "------------------------------------------"
echo "🚀 YouTube Audio Engine (UV Mode)"
echo "------------------------------------------"

# 1. Check for Python
if ! command -v python3 &> /dev/null; then
    echo "❌ Error: Python 3 is not installed."
    echo "Please download it from https://www.python.org/downloads/"
    exit 1
fi

# 2. Ensure uv is installed
if ! command -v uv &> /dev/null; then
    echo "💡 uv not found. Installing uv for a clean setup..."
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="$HOME/.local/bin:$PATH"
fi

# 3. Synchronize project environment (Updates yt-dlp automatically)
echo "📦 Synchronizing dependencies..."
uv sync --no-dev

# 4. Launch the engine
echo "✅ Everything is ready!"
echo "📡 Starting server on http://127.0.0.1:8000"
echo "💡 Pro-tip: Run './start_audio_engine.sh --install' to run permanently in background."
echo "------------------------------------------"

uv run uvicorn server:app --host 127.0.0.1 --port 8000
