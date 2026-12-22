param([ValidateSet("npm", "pnpm")][string]$PackageManager = "npm")
$ErrorActionPreference = "Stop"

Write-Host "=== Google 额度中心 (google-quota-hub) Windows 一键安装 ===" -ForegroundColor Cyan

# 1. 检查 Node.js 版本 (>= 20)
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "未检测到 Node.js，请先安装 Node.js 20 LTS 或更高版本: https://nodejs.org/"
    exit 1
}

$nodeVerRaw = (node -v).Trim().TrimStart("v")
$nodePath = (Get-Command node).Source
$nodeMajor = [int]($nodeVerRaw.Split(".")[0])
if ($nodeMajor -lt 20) {
    Write-Error "当前 Node.js 版本为 v$nodeVerRaw，需要 >= 20.0.0。"
    exit 1
}

if ($PackageManager -eq "pnpm" -and -not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
    Write-Error "未检测到 pnpm，请先安装 pnpm（https://pnpm.io/installation），或不带参数运行脚本以使用 npm。"
    exit 1
}

$repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $repoRoot

# 2. 安装依赖并构建
Write-Host "[1/4] 正在安装构建依赖..." -ForegroundColor Yellow
if ($PackageManager -eq "pnpm") {
    $lockFile = "pnpm-lock.yaml"
    pnpm install --frozen-lockfile
} else {
    $lockFile = "package-lock.json"
    npm ci
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[2/4] 正在构建服务端与单文件 UI..." -ForegroundColor Yellow
& $PackageManager run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 3. 复制插件文件到 Antigravity 插件目录
$targetDir = Join-Path $HOME ".gemini\config\plugins\google-quota-hub"
Write-Host "[3/4] 正在部署插件到 $targetDir ..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path $targetDir | Out-Null

Copy-Item -Force (Join-Path $repoRoot "plugin.json") $targetDir
Copy-Item -Force (Join-Path $repoRoot "mcp_config.json") $targetDir
Copy-Item -Force (Join-Path $repoRoot "package.json") $targetDir
Copy-Item -Force (Join-Path $repoRoot $lockFile) $targetDir
Copy-Item -Recurse -Force (Join-Path $repoRoot "assets") $targetDir
Copy-Item -Recurse -Force (Join-Path $repoRoot "skills") $targetDir
Copy-Item -Recurse -Force (Join-Path $repoRoot "dist") $targetDir
& $nodePath (Join-Path $repoRoot "scripts\patch-mcp-config.mjs") (Join-Path $targetDir "mcp_config.json") $nodePath
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 4. 在目标目录安装生产依赖
Write-Host "[4/4] 正在安装运行时生产依赖..." -ForegroundColor Yellow
Set-Location $targetDir
if ($PackageManager -eq "pnpm") {
    pnpm install --prod --frozen-lockfile --ignore-scripts
} else {
    npm ci --omit=dev
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
Write-Host "✅ Antigravity 插件已安装完成！" -ForegroundColor Green
Write-Host "下一步：" -ForegroundColor Cyan
Write-Host "  1. 重启或刷新 Google Antigravity，打开「Google 额度中心」面板。"
Write-Host "  2. 在「设置」→「浏览器扩展配对」复制 32 位 Token。"
Write-Host "  3. Chrome：在 chrome://extensions 开启开发者模式，加载已解压的扩展 $repoRoot\chrome-extension"
Write-Host "     Firefox / Zen：在 about:debugging#/runtime/this-firefox 临时加载 $repoRoot\firefox-extension\manifest.json"
Write-Host "  4. 在扩展中粘贴 Token 并保存，点击「立即全量同步」。"
