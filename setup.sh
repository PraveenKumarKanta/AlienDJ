#!/usr/bin/env bash
# Install AlienDJ in this checkout. Only OS prerequisites require root.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .runtime
if [[ -n ${TERMUX_VERSION:-} || ${PREFIX:-} == */com.termux/files/usr ]]; then
  : "${PREFIX:?Run setup from a Termux shell}"
  pkg update -y
  pkg install nodejs-lts npm -y
  pkg install python python-pip ffmpeg -y
  runtime="$PREFIX"
  # Termux supplies pip separately. Target the venv without using ensurepip.
  venv_args=(--without-pip)
  pip_cmd=(python3 -m pip --python "$PWD/.runtime/venv/bin/python")
else
  case "$(uname -m)" in
    x86_64) arch=x64; checksum=fd8e59d5a511510f6a298afb548f18c7d2b1be404d8b4a27d94fbe49f56cb2d6 ;;
    aarch64|arm64) arch=arm64; checksum=6ad1325edbdb5649c379b75a237147a666c95d4f9ae8d340fef2d1575d289ad2 ;;
    *) echo "Use a 64-bit Intel/AMD or ARM Linux machine." >&2; exit 1 ;;
  esac
  run_root() {
    if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi
  }
  if ! (command -v curl && command -v xz && command -v ffmpeg && command -v xdg-open && python3 -c 'import venv,ensurepip') >/dev/null 2>&1; then
    if command -v apt-get >/dev/null; then
      run_root apt-get update
      run_root apt-get install -y --no-install-recommends ca-certificates curl xz-utils tar python3 python3-venv ffmpeg xdg-utils
    elif command -v dnf >/dev/null; then
      run_root dnf install -y ca-certificates curl xz tar python3 python3-pip ffmpeg-free xdg-utils
    elif command -v pacman >/dev/null; then
      run_root pacman -S --needed --noconfirm ca-certificates curl xz tar python python-pip ffmpeg xdg-utils
    else
      echo "Install curl, tar, xz, ffmpeg, Python 3.10+ with venv and xdg-utils, then retry." >&2
      exit 1
    fi
  fi
  version=v24.21.0
  runtime="$PWD/.runtime/node-$version-linux-$arch"
  if [ ! -x "$runtime/bin/node" ]; then
    archive=$(mktemp)
    trap 'rm -f -- "$archive"' EXIT
    curl -fLSs --retry 3 "https://nodejs.org/dist/$version/node-$version-linux-$arch.tar.xz" -o "$archive"
    echo "$checksum  $archive" | sha256sum --check
    tar -xJf "$archive" -C .runtime
  fi
  runtime="$(basename "$runtime")"
  venv_args=()
  pip_cmd=(.runtime/venv/bin/python -m pip)
fi

# Preserve an unpacked runtime if an older install used a directory here.
if [[ -d .runtime/node && ! -L .runtime/node ]]; then
  backup=$(mktemp -d .runtime/previous-node.XXXXXX)
  mv .runtime/node "$backup/node"
  echo "Previous Node.js installation saved in $backup/node"
fi
ln -sfn "$runtime" .runtime/node
export PATH="$PWD/.runtime/node/bin:$PATH"
python3 -c 'import sys; sys.exit("Python 3.10+ is required") if sys.version_info < (3,10) else None'
python3 -m venv "${venv_args[@]}" .runtime/venv
"${pip_cmd[@]}" install --disable-pip-version-check --require-hashes -r requirements.txt
npm ci --omit=dev --no-fund --no-audit
.runtime/venv/bin/python -c 'import yt_dlp_ejs,yt_dlp, mutagen'
ffmpeg -version >/dev/null
node -e 'require("esbuild").buildSync({entryPoints:["src/app.js"],bundle:true,write:false})'
chmod +x start.sh
echo "AlienDJ is ready. Run ./start.sh"
if [ "${1:-}" = --start ]; then exec ./start.sh; fi
