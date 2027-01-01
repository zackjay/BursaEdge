@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo Pemasangan kali pertama...
  py -3 -m venv .venv || (echo Python belum dipasang. Muat turun dari python.org dahulu. & pause & exit /b 1)
)
.venv\Scripts\python -c "import moomoo" 2>nul || .venv\Scripts\python -m pip install -q -r requirements.txt || (echo Pemasangan gagal. Semak sambungan internet. & pause & exit /b 1)
.venv\Scripts\python akses.py
pause
