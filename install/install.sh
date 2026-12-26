#!/usr/bin/env bash
# TVmate OP installer for macOS, Linux and TVs. Installs only what this target is missing.
#   install.sh [--plan]                      this computer (--plan only lists what would happen)
#   install.sh android <tv-or-phone-ip>      Android TV, Fire TV, phone (USB or network debugging on)
#   install.sh lg <ares-device-name>         LG TV in Developer Mode (ares-setup-device first)
#   install.sh samsung <ip> <cert-profile>   Samsung TV (needs Tizen Studio and a certificate profile)
set -euo pipefail
BASE="${TVMATE_BASE_URL:-https://github.com/MrGrimJoe/TVMate-OP/releases/latest/download}"
PLAN=0; ARGS=()
for a in "$@"; do if [ "$a" = --plan ]; then PLAN=1; else ARGS+=("$a"); fi; done
set -- ${ARGS[@]+"${ARGS[@]}"}
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

die() { echo "error: $*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
run() { echo "  -> $*"; [ "$PLAN" = 1 ] || "$@"; }
root() { if [ "$(id -u)" = 0 ]; then run "$@"; else run sudo "$@"; fi; }

pkg() { # install a system package with whatever this machine uses
  if have brew; then run brew install "$@"
  elif have apt-get; then root apt-get update; root apt-get install -y "$@"
  elif have dnf; then root dnf install -y "$@"
  elif have pacman; then root pacman -S --noconfirm "$@"
  else die "no supported package manager; install $* yourself"; fi
}

fetch() { # download a release file and check it against SHA256SUMS
  echo "  -> download $1"
  [ "$PLAN" = 1 ] && return
  curl -fsSL "$BASE/$1" -o "$TMP/$1"
  curl -fsSL "$BASE/SHA256SUMS" -o "$TMP/SHA256SUMS"
  local want got
  want="$(awk -v f="$1" '$2 == f {print $1}' "$TMP/SHA256SUMS")"
  if have sha256sum; then got="$(sha256sum "$TMP/$1")"; else got="$(shasum -a 256 "$TMP/$1")"; fi
  [ -n "$want" ] && [ "$want" = "${got%% *}" ] || die "checksum mismatch for $1"
}

computer() {
  local arch
  case "$(uname -m)" in x86_64|amd64) arch=x64 ;; arm64|aarch64) arch=arm64 ;; *) die "unsupported CPU $(uname -m)" ;; esac
  case "$(uname -s)" in
    Darwin)
      echo "macOS $arch needs: the app, VLC or mpv for difficult streams"
      if ! have mpv && [ ! -d /Applications/VLC.app ]; then
        have brew || die "install VLC from videolan.org, then run this again"
        run brew install --cask vlc
      fi
      fetch "tvmate-op-mac-$arch.dmg"
      run hdiutil attach -nobrowse -mountpoint "$TMP/dmg" "$TMP/tvmate-op-mac-$arch.dmg"
      run cp -R "$TMP/dmg/TVmate OP.app" /Applications/
      run hdiutil detach "$TMP/dmg" ;;
    Linux)
      echo "Linux $arch needs: the app, VLC or mpv for difficult streams"
      have mpv || have vlc || pkg vlc
      if have apt-get; then
        local deb="amd64"; [ "$arch" = arm64 ] && deb=arm64
        fetch "tvmate-op-linux-$deb.deb"
        root apt-get install -y "$TMP/tvmate-op-linux-$deb.deb"
      else
        local img="x86_64"; [ "$arch" = arm64 ] && img=arm64
        fetch "tvmate-op-linux-$img.AppImage"
        # AppImages need FUSE 2.
        ldconfig -p 2>/dev/null | grep -q libfuse.so.2 || pkg fuse2
        run install -Dm755 "$TMP/tvmate-op-linux-$img.AppImage" "$HOME/.local/bin/tvmate-op"
      fi ;;
    *) die "on Windows use install.ps1" ;;
  esac
}

android() {
  local ip="${1:?usage: install.sh android <ip>}"
  echo "Android target needs: adb on this computer, one APK matching the device CPU"
  have adb || { if have brew; then run brew install --cask android-platform-tools; else pkg adb; fi; }
  run adb connect "$ip:5555"
  local abi=""
  [ "$PLAN" = 1 ] || abi="$(adb -s "$ip:5555" shell getprop ro.product.cpu.abi | tr -d '\r')"
  local apk=tvmate-op.apk
  case "$abi" in arm64-v8a|armeabi-v7a) apk="tvmate-op-$abi.apk" ;; esac
  fetch "$apk"
  run adb -s "$ip:5555" install -r "$TMP/$apk"
}

lg() {
  local device="${1:?usage: install.sh lg <device>}"
  echo "LG TV needs: the webOS CLI on this computer, the .ipk"
  have ares-install || { have npm || pkg npm; run npm install -g @webos-tools/cli@3.2.1; }
  fetch tvmate-op-webos.ipk
  run ares-install --device "$device" "$TMP/tvmate-op-webos.ipk"
}

samsung() {
  local ip="${1:?usage: install.sh samsung <ip> <profile>}" profile="${2:?certificate profile name}"
  echo "Samsung TV needs: Tizen Studio (install it from developer.samsung.com), your certificate, the .wgt"
  have tizen && have sdb || die "tizen and sdb must be on PATH"
  fetch tvmate-op-tizen-unsigned.wgt
  run sdb connect "$ip"
  run tizen package -t wgt -s "$profile" -- "$TMP/tvmate-op-tizen-unsigned.wgt"
  run tizen install -n tvmate-op-tizen-unsigned.wgt -- "$TMP"
}

case "${1:-}" in
  "") computer ;;
  android|lg|samsung) "$@" ;;
  *) die "unknown target $1" ;;
esac
[ "$PLAN" = 1 ] && echo "Plan only: nothing was changed." || echo "Done."
