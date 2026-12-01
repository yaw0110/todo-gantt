#!/bin/sh
# 时段待办一键安装（macOS / Linux）：
#   curl -fsSL https://github.com/yaw0110/todo-gantt/releases/latest/download/install.sh | sh
#
# 做了什么：下载最新发布 → 用 SHA256SUMS.txt 校验 → 安装 → 去掉 macOS 的「来自网络」拦截标记。
#   macOS：Mac App 装到 /Applications（没权限就装到 ~/Applications），并安装命令行 todo-gantt（Apple 芯片）到 ~/.local/bin
#   Linux：命令行 todo-gantt 装到 ~/.local/bin
# 选项（用 `sh -s -- 选项` 传）：--app-only  --cli-only  --version v0.6.0  --app-dir 目录  --bin-dir 目录  --no-open  -h
# 环境变量 TODO_GANTT_RELEASE_BASE 可改下载地址（测试 / 内网镜像用）。
set -eu

REPO="yaw0110/todo-gantt"
VERSION=""
WHAT="auto"
APP_DIR=""
BIN_DIR="${HOME}/.local/bin"
OPEN=1

say() { printf '%s\n' "$*"; }
die() { printf '✗ %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --app-only) WHAT=app ;;
    --cli-only) WHAT=cli ;;
    --version) [ $# -ge 2 ] || die "--version 需要版本号，例如 v0.6.0"; VERSION="$2"; shift ;;
    --app-dir) [ $# -ge 2 ] || die "--app-dir 需要目录"; APP_DIR="$2"; shift ;;
    --bin-dir) [ $# -ge 2 ] || die "--bin-dir 需要目录"; BIN_DIR="$2"; shift ;;
    --no-open) OPEN=0 ;;
    -h|--help) sed -n '2,12p' "$0" 2>/dev/null | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "不认识的选项：$1（-h 看用法）" ;;
  esac
  shift
done

command -v curl >/dev/null 2>&1 || die "需要 curl"
OS=$(uname -s); ARCH=$(uname -m)
case "$ARCH" in arm64|aarch64) ARCH=arm64 ;; x86_64|amd64) ARCH=x64 ;; *) die "不支持的 CPU：$ARCH" ;; esac
case "$OS" in Darwin) PLAT=macos ;; Linux) PLAT=linux ;; *) die "这个脚本只支持 macOS / Linux；Windows 请用 install.ps1" ;; esac

if [ -n "${TODO_GANTT_RELEASE_BASE:-}" ]; then BASE="$TODO_GANTT_RELEASE_BASE"
elif [ -n "$VERSION" ]; then BASE="https://github.com/${REPO}/releases/download/${VERSION}"
else BASE="https://github.com/${REPO}/releases/latest/download"; fi

if [ "$WHAT" = auto ]; then
  if [ "$PLAT" = macos ]; then WHAT=all; else WHAT=cli; fi
fi
if [ "$PLAT" = linux ] && [ "$WHAT" = app ]; then die "Linux 没有图形 App，请用命令行版或 Docker 服务（见 README）"; fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT INT TERM

say "· 下载校验和（${BASE}）"
curl -fsSL -o "$TMP/SHA256SUMS.txt" "${BASE}/SHA256SUMS.txt" || die "下载不到发布文件。检查网络，或用 --version 指定一个存在的版本"

sha_of() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
  elif command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else die "需要 shasum 或 sha256sum 来校验文件"; fi
}

# 下载 $1 到 $TMP/$1 并按 SHA256SUMS.txt 校验
fetch() {
  name="$1"
  want=$(grep "  ${name}\$" "$TMP/SHA256SUMS.txt" | cut -d' ' -f1 | head -n 1)
  [ -n "$want" ] || die "发布里没有 ${name}（这个平台 / 版本可能没有对应文件）"
  say "· 下载 ${name}"
  curl -fL --progress-bar -o "$TMP/${name}" "${BASE}/${name}" || die "下载 ${name} 失败"
  got=$(sha_of "$TMP/${name}")
  [ "$got" = "$want" ] || die "${name} 校验失败（期望 ${want}，实际 ${got}），已中止，没有安装任何东西"
}

install_app() {
  zip=$(grep -o 'TodoGantt-[^ ]*-macos-universal\.zip' "$TMP/SHA256SUMS.txt" | head -n 1)
  [ -n "$zip" ] || die "发布里没有 Mac App 包"
  fetch "$zip"
  SYS_APPS="${TODO_GANTT_SYSTEM_APP_DIR:-/Applications}"
  dir="$APP_DIR"
  if [ -z "$dir" ]; then
    # 已经装过就更新原来那一份，不要在另一个位置再装一个（会变成系统里两个「时段待办」）
    if [ -d "${HOME}/Applications/时段待办.app" ]; then dir="${HOME}/Applications"
    elif [ -d "${SYS_APPS}/时段待办.app" ]; then dir="$SYS_APPS"
    elif [ -w "$SYS_APPS" ]; then dir="$SYS_APPS"
    else dir="${HOME}/Applications"; fi
  fi
  mkdir -p "$dir"
  rm -rf "$TMP/app" && mkdir -p "$TMP/app"
  if command -v ditto >/dev/null 2>&1; then ditto -x -k "$TMP/$zip" "$TMP/app"; else unzip -q "$TMP/$zip" -d "$TMP/app"; fi
  [ -d "$TMP/app/时段待办.app" ] || die "压缩包里没找到 时段待办.app"
  osascript -e 'tell application id "local.todogantt.app" to quit' >/dev/null 2>&1 || true
  sleep 1
  rm -rf "${dir}/时段待办.app"
  mv "$TMP/app/时段待办.app" "${dir}/时段待办.app"
  xattr -cr "${dir}/时段待办.app" 2>/dev/null || true
  say "✓ Mac App 已安装：${dir}/时段待办.app（在启动台 / 应用程序里找「时段待办」）"
  for other in "${HOME}/Applications" "$SYS_APPS"; do
    if [ "$other" != "$dir" ] && [ -d "${other}/时段待办.app" ]; then
      say "  ! 另一个位置还有一份旧的：${other}/时段待办.app。系统里会显示成两个应用，确认不要了可以删掉它（数据是共用的，不会丢）。"
    fi
  done
  if [ "$OPEN" = 1 ]; then open "${dir}/时段待办.app" >/dev/null 2>&1 || true; fi
}

install_cli() {
  name="todo-gantt-${PLAT}-${ARCH}"
  if ! grep -q "  ${name}\$" "$TMP/SHA256SUMS.txt"; then
    if [ "$WHAT" = cli ]; then die "没有适合 ${PLAT}/${ARCH} 的命令行版本（现在提供 macOS arm64、Linux x64、Windows x64）。有 Node 的话可以直接：node bin/todo-gantt.js"; fi
    say "· 跳过命令行版：没有适合 ${PLAT}/${ARCH} 的版本（Mac App 不受影响）"
    return 0
  fi
  fetch "$name"
  mkdir -p "$BIN_DIR"
  mv "$TMP/${name}" "${BIN_DIR}/todo-gantt"
  chmod +x "${BIN_DIR}/todo-gantt"
  xattr -d com.apple.quarantine "${BIN_DIR}/todo-gantt" 2>/dev/null || true
  say "✓ 命令行已安装：${BIN_DIR}/todo-gantt（$("${BIN_DIR}/todo-gantt" --version 2>/dev/null || echo '版本未知')）"
  case ":${PATH}:" in
    *":${BIN_DIR}:"*) ;;
    *) say "  ! ${BIN_DIR} 还不在 PATH 里。把这行加到 ~/.zshrc 或 ~/.bashrc：  export PATH=\"${BIN_DIR}:\$PATH\"" ;;
  esac
  say "  让 agent 能用（Claude Code）：  claude mcp add --scope user todo-gantt -- ${BIN_DIR}/todo-gantt mcp"
}

case "$WHAT" in
  app) install_app ;;
  cli) install_cli ;;
  all) install_app; install_cli ;;
esac
if [ "$PLAT" = macos ]; then DATA="~/Library/Application Support/TodoGantt"; else DATA="~/.local/share/TodoGantt"; fi
say "完成。卸载：删掉上面的安装路径即可（数据在 ${DATA}，不会被删）。"
