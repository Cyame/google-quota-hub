#!/usr/bin/env bash
set -euo pipefail

echo "=== Google 额度中心 (google-quota-hub) macOS / Linux 一键安装 ==="

if ! command -v node >/dev/null 2>&1; then
  echo "错误: 未检测到 Node.js，请先安装 Node.js >= 20.0.0" >&2
  exit 1
fi

NODE_BIN="$(command -v node)"
NODE_MAJOR=$("$NODE_BIN" -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "错误: 当前 Node.js 主版本为 $NODE_MAJOR，需要 >= 20" >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$REPO_ROOT"

PM="${1:-npm}"
case "$PM" in
  npm) LOCK=package-lock.json; INSTALL=(npm ci); PROD=(npm ci --omit=dev) ;;
  pnpm)
    if ! command -v pnpm >/dev/null 2>&1; then
      echo "错误: 未检测到 pnpm，请先安装 pnpm（https://pnpm.io/installation），或不带参数运行脚本以使用 npm。" >&2
      exit 1
    fi
    LOCK=pnpm-lock.yaml
    INSTALL=(pnpm install --frozen-lockfile)
    PROD=("${INSTALL[@]}" --prod --ignore-scripts)
    ;;
  *) echo "用法: bash install.sh [npm|pnpm]" >&2; exit 2 ;;
esac

echo "[1/4] 正在使用 $PM 安装构建依赖..."
"${INSTALL[@]}"

echo "[2/4] 正在构建服务端与单文件 UI..."
"$PM" run build

TARGET_DIR="$HOME/.gemini/config/plugins/google-quota-hub"
echo "[3/4] 正在部署插件到 $TARGET_DIR ..."
mkdir -p "$TARGET_DIR"

cp -f "$REPO_ROOT/plugin.json" "$REPO_ROOT/mcp_config.json" "$REPO_ROOT/package.json" "$TARGET_DIR/"
cp -f "$LOCK" "$TARGET_DIR/"
"$NODE_BIN" "$REPO_ROOT/scripts/patch-mcp-config.mjs" "$TARGET_DIR/mcp_config.json" "$NODE_BIN"
cp -Rf "$REPO_ROOT/assets" "$REPO_ROOT/skills" "$REPO_ROOT/dist" "$TARGET_DIR/"

echo "[4/4] 正在安装运行时生产依赖..."
cd "$TARGET_DIR"
"${PROD[@]}"

echo ""
echo "✅ Antigravity 插件已安装完成！"
echo "下一步："
echo "  1. 重启或刷新 Google Antigravity，打开「Google 额度中心」面板。"
echo "  2. 在「设置」→「浏览器扩展配对」复制 32 位 Token。"
echo "  3. Chrome：在 chrome://extensions 开启开发者模式，加载已解压的扩展 $REPO_ROOT/chrome-extension"
echo "     Firefox / Zen：在 about:debugging#/runtime/this-firefox 临时加载 $REPO_ROOT/firefox-extension/manifest.json"
echo "  4. 在扩展中粘贴 Token 并保存，点击「立即全量同步」。"
