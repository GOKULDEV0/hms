@echo off
REM Builds the single-file desktop app: HotelManagementSystem.exe
REM Run this from the backend folder after making code changes, whenever you
REM want to produce a fresh .exe to hand to the hotel's PC.
REM
REM Before running this:
REM   1. Close any currently-running HotelManagementSystem.exe window first
REM      (PyInstaller cannot overwrite the .exe file while it is running).
REM   2. If you changed anything under frontend/src, rebuild the frontend first:
REM        cd ..\frontend
REM        npm run build
REM        cd ..\backend

venv\Scripts\pyinstaller.exe --noconfirm --clean --name "HotelManagementSystem" --onefile --windowed ^
  --add-data "..\frontend\dist;frontend_dist" ^
  --collect-all uvicorn ^
  --collect-all webview ^
  --collect-all clr_loader ^
  --hidden-import jose.backends.cryptography_backend ^
  --hidden-import passlib.handlers.bcrypt ^
  desktop_app.py

echo.
echo Done. The app is at backend\dist\HotelManagementSystem.exe
echo Copy that one file anywhere on the hotel's PC and double-click it to run.
