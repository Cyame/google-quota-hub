import type { App } from "@modelcontextprotocol/ext-apps";
import { useApp as useMcpApp } from "@modelcontextprotocol/ext-apps/react";

type DashboardClient = Pick<App,
  "callServerTool" | "getHostContext" | "getHostCapabilities" | "openLink" | "sendMessage"
>;

const localClient: DashboardClient = {
  getHostContext: () => undefined,
  getHostCapabilities: () => ({ openLinks: {} }),
  async openLink({ url }) {
    if (!/^https?:\/\//i.test(url)) throw new Error("仅支持 HTTP 或 HTTPS 链接");
    window.open(url, "_blank", "noopener,noreferrer");
    return {};
  },
  async sendMessage() {
    throw new Error("独立面板未连接对话");
  },
  async callServerTool({ name, arguments: args }) {
    const response = await fetch("/api/tool", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Quota-Dashboard": "1" },
      body: JSON.stringify({ name, arguments: args }),
      mode: "same-origin",
      redirect: "error",
    });
    if (!response.ok) throw new Error(`本地服务返回 HTTP ${response.status}`);
    return response.json();
  },
};

// Select once, before React mounts. An embedded MCP view always uses the SDK.
export const standalone = window.parent === window && location.hostname === "127.0.0.1";
export const useApp = standalone
  ? () => ({ app: localClient, isConnected: true, error: null })
  : useMcpApp;
