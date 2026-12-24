@echo off
title OnePlus Nord Buds 2 — Windows RFCOMM Bridge
cd /d "%~dp0"
echo Starting Windows Classic Bluetooth RFCOMM Bridge on port 8080...
dotnet run --project bridge\NordBudsBridge.csproj -- "%~dp0."
pause
