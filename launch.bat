@echo off
title Adoby Illistrator - Launcher
color 0A

echo ============================================
echo    Adoby Illistrator - Windows Launcher
echo ============================================
echo.

REM --- Navigate to the script's directory ---
cd /d "%~dp0"

REM --- Check for Node.js ---
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed or not in your PATH.
    echo.
    echo Please install Node.js from: https://nodejs.org/
    echo After installing, close and reopen this terminal, then try again.
    echo.
    pause
    exit /b 1
)

REM --- Print Node version ---
echo [OK] Node.js found.

REM --- Check for npm ---
where npm.cmd >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] npm is not installed or not in your PATH.
    echo Please reinstall Node.js from https://nodejs.org/
    pause
    exit /b 1
)

echo [OK] npm found.
echo.

REM --- Install dependencies if needed ---
if not exist "node_modules\electron" (
    echo [INFO] Dependencies not found. Running npm install...
    echo        This may take a few minutes on the first run.
    echo.
    cmd /c "npm install"
    if %errorlevel% neq 0 (
        echo.
        echo [ERROR] npm install failed. Please check the errors above.
        pause
        exit /b 1
    )
    echo.
    echo [OK] Dependencies installed successfully.
) else (
    echo [OK] Dependencies already installed.
)

echo.
echo [INFO] Launching Adoby Illistrator...
echo.

REM --- Launch Electron directly (avoids npm.cmd batch-chaining issues) ---
node node_modules\electron\cli.js .

if %errorlevel% neq 0 (
    echo.
    echo [ERROR] The application exited with an error.
    pause
)
