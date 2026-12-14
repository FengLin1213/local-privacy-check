@echo off
setlocal
cd /d "%~dp0"
py -3 -c "import tkinter" >nul 2>nul
if not errorlevel 1 (
    py -3 desktop.py
    if errorlevel 1 pause
    exit /b
)
python -c "import tkinter" >nul 2>nul
if not errorlevel 1 (
    python desktop.py
    if errorlevel 1 pause
    exit /b
)
echo Python 3 with Tcl/Tk is required. Install Python from python.org, then run this file again.
pause
