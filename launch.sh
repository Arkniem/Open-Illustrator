#!/usr/bin/env bash
# ============================================
#   Adoby Illistrator - Linux Launcher
# ============================================
set -e

# --- Navigate to the script's directory ---
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# --- Colors for output ---
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'
BOLD='\033[1m'

echo ""
echo -e "${CYAN}${BOLD}============================================${NC}"
echo -e "${CYAN}${BOLD}   Adoby Illistrator - Linux Launcher${NC}"
echo -e "${CYAN}${BOLD}============================================${NC}"
echo ""

# --- Check for Node.js ---
if ! command -v node &> /dev/null; then
    echo -e "${RED}[ERROR]${NC} Node.js is not installed or not in your PATH."
    echo ""
    echo "  Install via your package manager:"
    echo "    Ubuntu/Debian:  sudo apt update && sudo apt install -y nodejs npm"
    echo "    Fedora:         sudo dnf install -y nodejs npm"
    echo "    Arch:           sudo pacman -S nodejs npm"
    echo "  Or download from: https://nodejs.org/"
    echo ""
    exit 1
fi

NODE_VER="$(node -v)"
echo -e "${GREEN}[OK]${NC} Node.js found: ${BOLD}$NODE_VER${NC}"

# --- Check for npm ---
if ! command -v npm &> /dev/null; then
    echo -e "${RED}[ERROR]${NC} npm is not installed or not in your PATH."
    echo "  Please reinstall Node.js from https://nodejs.org/ (npm is included)."
    exit 1
fi

NPM_VER="$(npm -v)"
echo -e "${GREEN}[OK]${NC} npm found: ${BOLD}v$NPM_VER${NC}"
echo ""

# --- Install system-level dependencies for Electron ---
MISSING_DEPS=false

if ! ldconfig -p 2>/dev/null | grep -q libgtk-3; then
    MISSING_DEPS=true
fi
if ! ldconfig -p 2>/dev/null | grep -q libnss3; then
    MISSING_DEPS=true
fi

if [ "$MISSING_DEPS" = true ]; then
    echo -e "${YELLOW}[INFO]${NC} Installing system libraries required by Electron..."
    if command -v apt-get &> /dev/null; then
        sudo apt-get update -qq
        sudo apt-get install -y -qq \
            libgtk-3-0 libnotify4 libnss3 libxss1 \
            libxtst6 xdg-utils libatspi2.0-0 libuuid1 \
            libsecret-1-0 libgbm1 libasound2 2>/dev/null || true
    elif command -v dnf &> /dev/null; then
        sudo dnf install -y \
            gtk3 libnotify nss libXScrnSaver \
            libXtst xdg-utils at-spi2-atk libuuid \
            libsecret mesa-libgbm alsa-lib 2>/dev/null || true
    elif command -v pacman &> /dev/null; then
        sudo pacman -S --noconfirm --needed \
            gtk3 libnotify nss libxss \
            libxtst xdg-utils at-spi2-atk \
            libsecret mesa alsa-lib 2>/dev/null || true
    else
        echo -e "${YELLOW}[WARN]${NC} Could not detect package manager. If the app fails,"
        echo "       you may need to manually install GTK3, NSS, and ALSA libraries."
    fi
    echo -e "${GREEN}[OK]${NC} System libraries installed."
    echo ""
fi

# --- Install npm dependencies if needed ---
if [ ! -d "node_modules/electron" ]; then
    echo -e "${YELLOW}[INFO]${NC} Dependencies not found. Running npm install..."
    echo "       This may take a few minutes on the first run."
    echo ""
    npm install
    echo ""
    echo -e "${GREEN}[OK]${NC} Dependencies installed successfully."
else
    echo -e "${GREEN}[OK]${NC} Dependencies already installed."
fi

echo ""
echo -e "${CYAN}[INFO]${NC} Launching Adoby Illistrator..."
echo ""

# --- Launch the Electron app ---
npm start
