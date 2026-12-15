@echo off
title NSE Minervini Scanner - Mobile Public Share Link
echo Starting public HTTPS tunnel to http://127.0.0.1:8765 ...
echo Make sure start.bat (or server.ps1) is already running.
echo Copy the https://....trycloudflare.com link printed below to open on mobile!
echo.
"%~dp0cloudflared.exe" tunnel --url http://127.0.0.1:8765
pause
