import fs from "node:fs";
import path from "node:path";

const [configPath, nodePath] = process.argv.slice(2);
if (!configPath || !nodePath) {
  console.error("用法: node scripts/patch-mcp-config.mjs <mcp_config.json> <node 绝对路径>");
  process.exit(2);
}
if (!path.isAbsolute(nodePath) || !fs.existsSync(nodePath)) {
  console.error(`Node 路径无效或不存在: ${nodePath}`);
  process.exit(2);
}

const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const server = config?.mcpServers?.quota_hub;
if (!server) {
  console.error(`未找到 quota_hub 配置: ${configPath}`);
  process.exit(1);
}
server.command = nodePath;
fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
