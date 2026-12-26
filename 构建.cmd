@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
python -B -c "import sys; sys.exit(sys.version_info[:2] < (3, 9))" >nul 2>&1
if errorlevel 1 (
  py -3 -B build.py
) else (
  python -B build.py
)
set "result=%errorlevel%"
if not "%result%"=="0" (
  echo Build failed. Requires Python 3.9 or later.
  pause
)
popd
exit /b %result%
