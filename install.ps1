# 时段待办一键安装（Windows，命令行版 todo-gantt.exe）：
#   irm https://github.com/yaw0110/todo-gantt/releases/latest/download/install.ps1 | iex
#
# 做了什么：下载最新发布 → 用 SHA256SUMS.txt 校验 → 装到 %LOCALAPPDATA%\todo-gantt → 加进用户 PATH。
# 想指定版本 / 目录：先设环境变量再运行，例如
#   $env:TODO_GANTT_VERSION = 'v0.6.0'; irm https://github.com/yaw0110/todo-gantt/releases/latest/download/install.ps1 | iex
# 环境变量：TODO_GANTT_VERSION、TODO_GANTT_DIR、TODO_GANTT_RELEASE_BASE（改下载地址，测试 / 内网镜像用）
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Windows PowerShell 5.1 里进度条会让下载慢几十倍
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$repo = 'yaw0110/todo-gantt'
$version = $env:TODO_GANTT_VERSION
$dir = if ($env:TODO_GANTT_DIR) { $env:TODO_GANTT_DIR } else { Join-Path $env:LOCALAPPDATA 'todo-gantt' }
$base = if ($env:TODO_GANTT_RELEASE_BASE) { $env:TODO_GANTT_RELEASE_BASE }
        elseif ($version) { "https://github.com/$repo/releases/download/$version" }
        else { "https://github.com/$repo/releases/latest/download" }

if (-not [Environment]::Is64BitOperatingSystem) { throw '只提供 64 位 Windows 的版本' }
if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { Write-Host '· 提示：这是 ARM 版 Windows，x64 程序靠系统自带的模拟运行' }

$name = 'todo-gantt-windows-x64.exe'
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("todo-gantt-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
    Write-Host "· 下载校验和（$base）"
    try { Invoke-WebRequest -UseBasicParsing -Uri "$base/SHA256SUMS.txt" -OutFile (Join-Path $tmp 'SHA256SUMS.txt') }
    catch { throw '下载不到发布文件。检查网络，或设置 TODO_GANTT_VERSION 指定一个存在的版本' }
    $line = Get-Content (Join-Path $tmp 'SHA256SUMS.txt') | Where-Object { $_ -match ("\s" + [regex]::Escape($name) + "$") } | Select-Object -First 1
    if (-not $line) { throw "发布里没有 $name" }
    $want = ($line -split '\s+')[0].ToLower()

    Write-Host "· 下载 $name"
    $file = Join-Path $tmp $name
    Invoke-WebRequest -UseBasicParsing -Uri "$base/$name" -OutFile $file
    $got = (Get-FileHash -Algorithm SHA256 -Path $file).Hash.ToLower()
    if ($got -ne $want) { throw "$name 校验失败（期望 $want，实际 $got），已中止，没有安装任何东西" }

    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $dest = Join-Path $dir 'todo-gantt.exe'
    Move-Item -Force -Path $file -Destination $dest
    Unblock-File -Path $dest -ErrorAction SilentlyContinue
    Write-Host "✓ 已安装：$dest（$(& $dest --version)）"

    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    if (-not $userPath) { $userPath = '' }   # 用户从没设过自己的 PATH 时是空值
    if (($userPath -split ';') -notcontains $dir) {
        $newPath = if ($userPath) { $userPath.TrimEnd(';') + ';' + $dir } else { $dir }
        [Environment]::SetEnvironmentVariable('Path', $newPath, 'User')
        Write-Host "✓ 已加进用户 PATH（新开的终端窗口里直接输入 todo-gantt 就能用）"
    }
    Write-Host "  让 agent 能用（Claude Code）：  claude mcp add --scope user todo-gantt -- `"$dest`" mcp"
    Write-Host '  Windows 上想要带界面的版本：用 Docker 跑服务后，在 Edge / Chrome 里「安装为应用」（见 README）。'
    Write-Host "完成。卸载：删掉 $dir 并从 PATH 里去掉（数据在 %APPDATA%\TodoGantt，不会被删）。"
}
finally {
    Remove-Item -Recurse -Force -Path $tmp -ErrorAction SilentlyContinue
}
