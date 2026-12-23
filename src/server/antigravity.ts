import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { QuotaStore } from "./store.js";

const bucket = z.object({
  id: z.string().optional(),
  window: z.string().optional(),
  remaining_fraction: z.number().min(0).max(1).optional(),
  reset_time: z.string().optional(),
});
const groups = z.array(z.object({ name: z.string(), buckets: z.array(bucket).optional() }));
const run = promisify(execFile);
const configFile = new URL("../../quota-hub.local.json", import.meta.url);

// Resolve relative to dist/server, not the shell's working directory. Read on
// every uncached query so a port change does not require a relaunch.
export function agyEnvironment(file: URL | string = configFile, parent = process.env) {
  const env: NodeJS.ProcessEnv = { ...parent, AGY_CLI_DISABLE_AUTO_UPDATE: "1" };
  let config: unknown;
  try {
    config = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return env;
    throw err;
  }
  const { agyProxy } = z.object({ agyProxy: z.string().trim().optional() }).strict().parse(config);
  if (!agyProxy) return env;
  const proxy = new URL(agyProxy.includes("://") ? agyProxy : "http://" + agyProxy);
  if (!["http:", "https:"].includes(proxy.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(proxy.hostname) ||
      proxy.username || proxy.password || proxy.pathname !== "/" || proxy.search || proxy.hash) {
    throw new Error("Invalid local agy proxy");
  }
  env.HTTP_PROXY = env.HTTPS_PROXY = env.http_proxy = env.https_proxy = proxy.origin;
  env.NO_PROXY = env.no_proxy = "localhost,127.0.0.1,::1";
  return env;
}

export function parseUsage(json: string) {
  const response = JSON.parse(json);
  const parsed = groups.parse(response.command?.data?.groups ?? response.groups);
  const windows = parsed.flatMap(group => {
    const buckets = group.buckets ?? [];
    const hours = buckets.find(b => b.window === "5h" || b.id?.endsWith("-5h"));
    const week = buckets.find(b => b.window === "weekly" || b.id?.endsWith("-weekly"));
    if (hours?.remaining_fraction == null || week?.remaining_fraction == null) return [];
    const used = (fraction: number) => Math.round((1 - fraction) * 10000) / 100;
    const reset = (time?: string) => time && Number.isFinite(Date.parse(time)) ? time : undefined;
    return [{
      name: group.name,
      gemini: hours.id === "gemini-5h" || /gemini/i.test(group.name),
      used5h: used(hours.remaining_fraction), usedWeek: used(week.remaining_fraction),
      reset5h: reset(hours.reset_time), resetWeek: reset(week.reset_time),
    }];
  });
  const primary = windows.find(w => w.gemini) ?? windows[0];
  if (!primary) throw new Error("missing quotas");
  return {
    ...primary,
    others: windows.filter(w => w !== primary).map(w => ({
      label: w.name, value: `5 小时已用 ${w.used5h}% · 每周已用 ${w.usedWeek}%`,
    })),
  };
}

export type Usage = ReturnType<typeof parseUsage>;

async function query(store: QuotaStore) {
  const home = homedir();
  const cli = [join(home, ".local/bin/agy"), "/opt/homebrew/bin/agy", "/usr/local/bin/agy"].find(existsSync);
  if (!cli) return { ok: false, message: "未找到 agy，请先安装 Antigravity CLI。" };
  let env: NodeJS.ProcessEnv;
  try {
    env = agyEnvironment();
  } catch {
    return { ok: false, message: "请检查 quota-hub.local.json 中的 agyProxy，需填写本机 HTTP(S) 代理地址。" };
  }
  try {
    const { stdout } = await run(cli, ["usage", "--json"], {
      cwd: home, timeout: 45000, maxBuffer: 1024 * 1024,
      env,
    });
    const usage = parseUsage(stdout);
    store.applyAntigravityUsage(usage);
    return { ok: true, message: `Antigravity · ${usage.name} 已刷新` };
  } catch (err) {
    const failure = err as { stderr?: string; message?: string };
    const login = /sign in|not logged in|please login/i.test(failure.stderr ?? "");
    return { ok: false, message: login
      ? "agy 未能验证登录。请先检查本地代理和终端 agy usage，再确认账号登录状态。"
      : "暂时无法读取 Antigravity 双窗口用量，已保留上次数据。请检查 agy usage --json。" };
  }
}

// Share in-flight requests across open dashboard tabs. Never run CLI commands supplied by the browser.
export function createUsageSync(store: QuotaStore) {
  let last = 0;
  let running = false;
  let request: ReturnType<typeof query> | undefined;
  return (manual: boolean) => {
    if (!request || (!running && Date.now() - last > (manual ? 15000 : 300000))) {
      last = Date.now();
      running = true;
      request = query(store).finally(() => { running = false; });
    }
    return request;
  };
}
