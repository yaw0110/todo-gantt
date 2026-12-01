#!/usr/bin/env bash
# 构建 macOS App：dist/时段待办.app。
#   --install    再同步到 ~/Applications
#   --universal  同时编译 Apple 芯片（arm64）和 Intel（x86_64），合成一个通用二进制（发布用；默认只编译本机架构，更快）
#   --zip        再打成 dist/TodoGantt-<版本>-macos[-universal].zip（发布用）
# 版本号只在 package.json 里维护，构建时写进 Info.plist。
set -euo pipefail
cd "$(dirname "$0")/.."

INSTALL=0; UNIVERSAL=0; ZIP=0
for arg in "$@"; do
  case "${arg}" in
    --install) INSTALL=1 ;;
    --universal) UNIVERSAL=1 ;;
    --zip) ZIP=1 ;;
    *) echo "未知参数：${arg}（可用 --install --universal --zip）" >&2; exit 2 ;;
  esac
done

APP="dist/时段待办.app"
BUILD="dist/.build"
VERSION=$(node -p "require('./package.json').version")
mkdir -p "${APP}/Contents/MacOS" "${APP}/Contents/Resources/web" "${BUILD}"
# 构建产物放在 dist/ 里，只是中间品：告诉 Spotlight 不要索引它，否则系统里会多出一个「重复的应用」
touch dist/.metadata_never_index

compile() { # 架构 输出文件
  swiftc -O -swift-version 5 -target "$1-apple-macos13.0" \
    -framework Cocoa -framework WebKit -framework UniformTypeIdentifiers \
    mac/main.swift -o "$2"
}
if [ "${UNIVERSAL}" = 1 ]; then
  echo "· 编译 Swift 外壳（arm64 + x86_64）"
  compile arm64 "${BUILD}/TodoGantt-arm64"
  compile x86_64 "${BUILD}/TodoGantt-x86_64"
  lipo -create "${BUILD}/TodoGantt-arm64" "${BUILD}/TodoGantt-x86_64" -output "${APP}/Contents/MacOS/TodoGantt"
  rm -f "${BUILD}/TodoGantt-arm64" "${BUILD}/TodoGantt-x86_64"
else
  echo "· 编译 Swift 外壳（$(uname -m)）"
  compile "$(uname -m)" "${APP}/Contents/MacOS/TodoGantt"
fi

echo "· 写 Info.plist（版本 ${VERSION}）"
cp mac/Info.plist "${APP}/Contents/Info.plist"
plutil -replace CFBundleShortVersionString -string "${VERSION}" "${APP}/Contents/Info.plist"
plutil -replace CFBundleVersion -string "${VERSION}" "${APP}/Contents/Info.plist"

echo "· 同步页面（与源码保持一致，删掉已不存在的旧文件）"
# 只带浏览器能跑的两层：页面 src/web 和纯逻辑 src/domain；src/node（文件、MCP、服务）不进 App
rsync -a --delete --delete-excluded --include='index.html' --include='src/' --include='src/web/***' --include='src/domain/***' --exclude='*' ./ "${APP}/Contents/Resources/web/"

if [ ! -f "${BUILD}/AppIcon.icns" ] || [ mac/make-icon.swift -nt "${BUILD}/AppIcon.icns" ]; then
  echo "· 生成图标"
  swift mac/make-icon.swift "${BUILD}/icon-1024.png"
  ICONSET="${BUILD}/AppIcon.iconset"
  mkdir -p "${ICONSET}"
  for s in 16 32 128 256 512; do
    sips -z ${s} ${s} "${BUILD}/icon-1024.png" --out "${ICONSET}/icon_${s}x${s}.png" >/dev/null
    sips -z $((s * 2)) $((s * 2)) "${BUILD}/icon-1024.png" --out "${ICONSET}/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "${ICONSET}" -o "${BUILD}/AppIcon.icns"
fi
cp "${BUILD}/AppIcon.icns" "${APP}/Contents/Resources/AppIcon.icns"

echo "· 本机签名（ad-hoc）"
if ! out=$(codesign --force --sign - "${APP}" 2>&1); then
  echo "${out}" >&2
  exit 1
fi

ARCHS=$(lipo -archs "${APP}/Contents/MacOS/TodoGantt")
echo "已生成 ${APP}（${VERSION}，${ARCHS}）"

if [ "${ZIP}" = 1 ]; then
  SUFFIX=macos; [ "${UNIVERSAL}" = 1 ] && SUFFIX=macos-universal
  ZIPFILE="dist/TodoGantt-${VERSION}-${SUFFIX}.zip"
  rm -f "${ZIPFILE}"
  ditto -c -k --sequesterRsrc --keepParent "${APP}" "${ZIPFILE}"
  echo "已打包 ${ZIPFILE}（$(du -h "${ZIPFILE}" | cut -f1)）"
fi

if [ "${INSTALL}" = 1 ]; then
  mkdir -p "${HOME}/Applications/时段待办.app"
  rsync -a --delete "${APP}/" "${HOME}/Applications/时段待办.app/"
  echo "已安装到 ~/Applications/时段待办.app（${VERSION}）"
fi
