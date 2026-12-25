@echo off
setlocal
title ChartLab - local replay
where py.exe >nul 2>nul
if errorlevel 1 goto python
py.exe -3 -I "%~dp0ChartLab.py" %*
goto end
:python
python.exe -I "%~dp0ChartLab.py" %*
:end
if errorlevel 1 (
 echo Check that Python 3 is installed and no other launcher is running.
 pause
)
