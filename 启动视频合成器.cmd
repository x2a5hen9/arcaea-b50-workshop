@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
python -B -c "import sys; sys.exit(sys.version_info[:2] < (3, 9))" >nul 2>&1
if errorlevel 1 (
  py -3 -X utf8 -B "视频合成器.py"
) else (
  python -X utf8 -B "视频合成器.py"
)
if errorlevel 1 (
  echo Please check your Python 3.9+ installation with Tk.
  pause
)
popd
endlocal
