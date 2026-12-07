#!/usr/bin/env bash
# Maktab — every command you need, in one file.
#
#   ./maktab.sh setup      install system packages + project dependencies (run once)
#   ./maktab.sh dev        run the app in development mode
#   ./maktab.sh build      build a release binary
#   ./maktab.sh install    build and add Maktab to your app launcher
#   ./maktab.sh uninstall  remove it from the app launcher (your books stay)
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

uses_nvidia() { lsmod 2>/dev/null | grep -q '^nvidia'; }

case "${1:-}" in
  setup)
    sudo pacman -S --needed --noconfirm \
      webkit2gtk-4.1 base-devel curl wget file openssl \
      appmenu-gtk-module libappindicator-gtk3 librsvg nodejs npm mupdf-tools
    if ! command -v cargo >/dev/null 2>&1; then
      sudo pacman -S --needed --noconfirm rustup
    fi
    if command -v rustup >/dev/null 2>&1 && ! rustup toolchain list | grep -q .; then
      rustup default stable
    fi
    npm install
    echo
    echo "Setup done. Start Maktab with:  ./maktab.sh dev"
    ;;

  dev)
    # WebKitGTK shows a blank window on some NVIDIA setups; this switch avoids it.
    if uses_nvidia; then export WEBKIT_DISABLE_DMABUF_RENDERER=1; fi
    npm run tauri dev
    ;;

  build)
    npm run tauri build -- --no-bundle
    echo
    echo "Built: src-tauri/target/release/maktab"
    ;;

  install)
    "$0" build
    mkdir -p ~/.local/bin ~/.local/share/applications ~/.local/share/icons/hicolor/512x512/apps
    install -m755 src-tauri/target/release/maktab ~/.local/bin/maktab
    install -m644 src-tauri/icons/icon.png ~/.local/share/icons/hicolor/512x512/apps/maktab.png
    prefix=""
    if uses_nvidia; then prefix="env WEBKIT_DISABLE_DMABUF_RENDERER=1 "; fi
    cat > ~/.local/share/applications/maktab.desktop <<EOF
[Desktop Entry]
Type=Application
Name=Maktab
Comment=A quiet PDF library
Exec=${prefix}$HOME/.local/bin/maktab
Icon=maktab
Categories=Office;Viewer;
Terminal=false
EOF
    echo "Installed. Find Maktab in your app launcher."
    ;;

  uninstall)
    rm -f ~/.local/bin/maktab ~/.local/share/applications/maktab.desktop \
          ~/.local/share/icons/hicolor/512x512/apps/maktab.png
    echo "Removed. Your library is still in ~/.local/share/app.maktab.reader"
    ;;

  *)
    sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
    ;;
esac
