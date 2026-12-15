@echo off
title NSE Minervini AI Scanner
echo Starting NSE Minervini AI Scanner on http://localhost:8765 ...
echo Keep this window open while using the scanner.
echo.
start "" "http://localhost:8765"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
pause
