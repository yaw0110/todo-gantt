#!/usr/bin/env bash
# 构建 macOS App：dist/时段待办.app。加 --install 再同步到 ~/Applications。
# 版本号只在 package.json 里维护，构建时写进 Info.plist。
set -euo pipefail
cd "$(dirname "$0")/.."

APP="dist/时段待办.app"
BUILD="dist/.build"
VERSION=$(node -p "require('./package.json').version")
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web" "$BUILD"

echo "· 编译 Swift 外壳"
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos13.0" \
  -framework Cocoa -framework WebKit -framework UniformTypeIdentifiers \
  mac/main.swift -o "$APP/Contents/MacOS/TodoGantt"

echo "· 写 Info.plist（版本 $VERSION）"
cp mac/Info.plist "$APP/Contents/Info.plist"
plutil -replace CFBundleShortVersionString -string "$VERSION" "$APP/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$VERSION" "$APP/Contents/Info.plist"

echo "· 同步页面（与源码保持一致，删掉已不存在的旧文件）"
# 只带浏览器能跑的两层：页面 src/web 和纯逻辑 src/domain；src/node（文件、MCP、服务）不进 App
rsync -a --delete --delete-excluded --include='index.html' --include='src/' --include='src/web/***' --include='src/domain/***' --exclude='*' ./ "$APP/Contents/Resources/web/"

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
if ! out=$(codesign --force --sign - "$APP" 2>&1); then
  echo "$out" >&2
  exit 1
fi

if [ "${1:-}" = "--install" ]; then
  mkdir -p "$HOME/Applications/时段待办.app"
  rsync -a --delete "$APP/" "$HOME/Applications/时段待办.app/"
  echo "已安装到 ~/Applications/时段待办.app（$VERSION）"
else
  echo "已生成 $APP（$VERSION）"
fi
