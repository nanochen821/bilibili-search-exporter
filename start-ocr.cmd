@echo off
if not exist "%~dp0.ocr-venv\Scripts\python.exe" (
  echo Run setup-ocr.cmd first.
  pause
  exit /b 1
)
cd /d "%~dp0"
".ocr-venv\Scripts\python.exe" ocr_server.py
pause
