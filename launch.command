#!/usr/bin/env bash
# ============================================
#   Adoby Illistrator - macOS Launcher
#   Double-click this file in Finder to launch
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
echo -e "${CYAN}${BOLD}   Adoby Illistrator - macOS Launcher${NC}"
echo -e "${CYAN}${BOLD}============================================${NC}"
echo ""

# --- Check for Node.js ---
if ! command -v node &> /dev/null; then
    echo -e "${RED}[ERROR]${NC} Node.js is not installed or not in your PATH."
    echo ""
    echo "  Download and install Node.js from:"
    echo "    https://nodejs.org/"
    echo ""
    echo "  After installing, close this window and double-click launch.command again."
    echo ""
    read -n 1 -s -r -p "Press any key to exit..."
    exit 1
fi

NODE_VER="$(node -v)"
echo -e "${GREEN}[OK]${NC} Node.js found: ${BOLD}$NODE_VER${NC}"

# --- Check for npm ---
if ! command -v npm &> /dev/null; then
    echo -e "${RED}[ERROR]${NC} npm is not installed or not in your PATH."
    echo "  Please reinstall Node.js from https://nodejs.org/ (npm is included)."
    echo ""
    read -n 1 -s -r -p "Press any key to exit..."
    exit 1
fi

NPM_VER="$(npm -v)"
echo -e "${GREEN}[OK]${NC} npm found: ${BOLD}v$NPM_VER${NC}"
echo ""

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
