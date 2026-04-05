@echo off
title Flat Rate Tracker
cd /d "%~dp0"
python tracker_gui.py
if errorlevel 1 (
  echo.
  echo Something went wrong. If you see "python is not recognized",
  echo install Python from https://www.python.org/downloads/ and enable "Add to PATH".
  pause
)
