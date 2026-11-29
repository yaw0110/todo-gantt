#!/usr/bin/env bash
# 构建 macOS App：dist/时段待办.app。加 --install 再复制到 ~/Applications。
set -euo pipefail
cd "$(dirname "$0")/.."

APP="dist/时段待办.app"
BUILD="dist/.build"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web/src" "$BUILD"

echo "· 编译 Swift 外壳"
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos13.0" \
  -framework Cocoa -framework WebKit -framework UniformTypeIdentifiers \
  mac/main.swift -o "$APP/Contents/MacOS/TodoGantt"

echo "· 拷贝网页与 Info.plist"
cp mac/Info.plist "$APP/Contents/Info.plist"
cp index.html "$APP/Contents/Resources/web/index.html"
cp src/*.js src/*.css "$APP/Contents/Resources/web/src/"

if [ ! -f "$BUILD/AppIcon.icns" ] || [ mac/make-icon.swift -nt "$BUILD/AppIcon.icns" ]; then
  echo "· 生成图标"
  swift mac/make-icon.swift "$BUILD/icon-1024.png"
  ICONSET="$BUILD/AppIcon.iconset"
  mkdir -p "$ICONSET"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$BUILD/icon-1024.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
    sips -z $((s * 2)) $((s * 2)) "$BUILD/icon-1024.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$ICONSET" -o "$BUILD/AppIcon.icns"
fi
cp "$BUILD/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"

echo "· 本机签名（ad-hoc）"
codesign --force --sign - "$APP" >/dev/null 2>&1

if [ "${1:-}" = "--install" ]; then
  mkdir -p "$HOME/Applications"
  ditto "$APP" "$HOME/Applications/时段待办.app"
  echo "已安装到 ~/Applications/时段待办.app"
else
  echo "已生成 $APP"
fi
