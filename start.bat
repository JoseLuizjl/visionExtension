@echo off
tasklist /FI "IMAGENAME eq ollama.exe" 2>NUL | find /I "ollama.exe" >NUL
if errorlevel 1 (
    echo Starting Ollama...
    start "" /min "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" serve
    timeout /t 2 /nobreak >NUL
) else (
    echo Ollama is running.
)

cd /d "%~dp0server"
echo.
echo Starting server...
echo (Keep this window open for the viewer link)
echo.
call npm start
pause
