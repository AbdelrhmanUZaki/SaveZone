' YouTube Audio Engine - Stealth Launcher
' This script runs the engine background without a console window.

Set WshShell = CreateObject("WScript.Shell")
strPath = WshShell.CurrentDirectory & "\start_audio_engine.bat --silent"
WshShell.Run chr(34) & strPath & chr(34), 0
Set WshShell = Nothing
