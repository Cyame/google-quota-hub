import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const script = await readFile(new URL("../chrome-extension/content.js", import.meta.url), "utf8");
function extract(url, text, hasSignInLink = false, now = Date.now()) {
  let listener;
  let result;
  vm.runInNewContext(script, {
    Date: class extends Date { constructor(time = now) { super(time); } },
    location: new URL(url),
    document: {
      body: { innerText: text, querySelectorAll: () => [] },
      querySelector: () => hasSignInLink ? {} : null,
    },
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    chrome: { runtime: { onMessage: { addListener: fn => listener = fn } } },
    setTimeout: () => {},
  });
  listener({ type: "EXTRACT_QUOTA" }, {}, data => result = data);
  return JSON.parse(JSON.stringify(result));
}

test("shared storage introduction must not override per-service usage", () => {
  const { items: [storage] } = extract("https://one.google.com/storage",
    "存储空间由 Google 相册、Google 云端硬盘和 Gmail 共用 清理存储空间 已使用 6 GB，共 5 TB 我的存储空间 Google 云端硬盘 4.52 GB Gmail 1.48 GB Google 相册 0 GB");
  assert.equal(storage.used, 6);
  assert.equal(storage.limit, 5120);
  assert.deepEqual(Object.fromEntries(storage.metaMetrics.map(m => [m.label, m.value])),
    { Drive: "4.52 GB", Gmail: "1.48 GB", Photos: "0 GB" });
});

test("recognize both welcome and monthly credits in a localized billing table", () => {
  const { items } = extract("https://console.cloud.google.com/billing",
    "迎新赠金 可用 100% ¥47,762.00 ¥47,762.00 一次性 Google Developer Program premium benefit - CREDIT_TYPE_MONTHLY 可用 100% ¥1,593.00 ¥1,593.00");
  assert.deepEqual(items.map(i => i.id), ["gcp-credits-billing", "dev-program-credit"]);
  assert.deepEqual(items.map(i => i.metaMetrics[0].value), ["¥47,762 / ¥47,762", "¥1,593 / ¥1,593"]);
  const usd = extract("https://console.cloud.google.com/billing", "GCP Free Credit Available 50% $150 $300");
  assert.equal(usd.items[0].remaining, 150);
});

test("offers do not imply a point balance, explicit balances do", () => {
  const url = "https://one.google.com/ai";
  assert.deepEqual(extract(url, "订阅 Google AI Pro 5 TB CA$26.99 /月 每月 1000 AI 点数").items, []);
  assert.equal(extract(url, "剩余 AI 点数：1,234").items[0].remaining, 1234);
});

test("Gemini login or an empty chat is not an observed quota", () => {
  const url = "https://gemini.google.com/app";
  assert.equal(extract(url, "下载应用 登录", true).reason, "not_logged_in");
  assert.deepEqual(extract(url, "发起新对话 下载应用").items, []);
  assert.match(extract("https://gemini.google.com/usage", "已达到模型上限").items[0].statusNote, /上限/);
});

test("Flow requires actual credits, not marketing text or a greeting", () => {
  const url = "https://flow.google.com/";
  assert.equal(extract(url + "about", "Google Flow 1,000 AI credits").reason, "public_page");
  assert.deepEqual(extract(url, "Google Flow 您好 新建项目").items, []);
  assert.equal(extract(url, "Google Flow 剩余积分 321").items[0].remaining, 321);
});

test("split Google One activity balances and ignore history, including zero", () => {
  const url = "https://one.google.com/ai/activity";
  const cn = extract(url, "AI 点数活动记录 Google Flow 点数 1,025 AI 点数余额 0 交易记录 今天 -50 AI 点数");
  assert.deepEqual(cn.items.map(i => [i.id, i.remaining]), [["flow-credits", 1025], ["extra-ai-credits", 0]]);
  const en = extract(url, "Remaining AI credits: 500 Google Flow credits remaining: 250 Recent activity 300 AI credits");
  assert.deepEqual(en.items.map(i => i.remaining), [250, 500]);
  assert.deepEqual(extract(url, "交易日期 2026-10-10 付款 200 AI 点数").items, []);
});

test("Gemini usage distinguishes used from remaining and ignores chat text", () => {
  const url = "https://gemini.google.com/usage";
  const [cn] = extract(url, "用量限额 当前用量 已使用 3% 3 小时后重置 每周限额 剩余 92%").items;
  assert.deepEqual([cn.usagePercent5h, cn.usagePercentWeek], [3, 8]);
  const [en] = extract(url, "Current usage 0% Weekly limit 10.5% used").items;
  assert.deepEqual([en.usagePercent5h, en.usagePercentWeek], [0, 10.5]);
  assert.deepEqual(extract(url, "Weekly limit 10%").items, []);
  assert.deepEqual(extract("https://gemini.google.com/app", "Usage limits Current usage 50% Weekly limit 75%").items, []);
});

test("prefer explicit billing currency, then billing country, never interface language", () => {
  const url = "https://console.cloud.google.com/billing/111111-222222-333333/credits/all";
  const row = " 迎新赠金 可用 100% ¥12,345 ¥12,345";
  assert.equal(extract(url, "语言 中文" + row).items[0].billingCurrency, undefined);
  assert.equal(extract(url, row).items[0].billingAccountId, "111111-222222-333333");
  assert.equal(extract(url, "结算国家/地区：日本" + row).items[0].billingCurrency, "JPY");
  assert.equal(extract(url, "结算国家/地区：日本 结算币种 CNY" + row).items[0].billingCurrency, "CNY");
  assert.match(extract(url, row.replaceAll("¥", "CN¥")).items[0].metaMetrics[0].value, /^CNY /);
});

test("Google One activity: real zero AI balance, Flow not present, ignore history", () => {
  const page = extract("https://one.google.com/ai/activity", [
    "AI 点数活动记录", "AI 点数可让您在达到方案用量限额时继续使用 AI 模型和功能。",
    "详细了解 AI 点数的消耗方式", "AI 点数", "0", "添加", "您的近期活动",
    "近期无活动", "升级方案可享更高的用量限额", "Flow 点数 1000"
  ].join("\n"));
  assert.deepEqual(page.items.map(i => [i.id, i.remaining]), [["extra-ai-credits", 0]]);
});

test("Gemini CN screenshot includes two different reset formats and an upgrade offer", () => {
  const page = extract("https://gemini.google.com/usage", [
    "侧栏私人标题", "用量限额 PRO", "刚刚更新", "当前用量", "已使用 53%", "重置时间：11:16",
    "每周限额", "重置时间：12月29日18:16", "已使用 3%", "使用 AI Ultra，用量限额是原来的 5 倍", "CA$139.99/月"
  ].join("\n"), false, new Date(2026,11,23,8,59,19));
  const [item] = page.items;
  assert.deepEqual([item.usagePercent5h,item.usagePercentWeek],[53,3]);
  assert.equal(item.reset5h, new Date(2026,11,23,11,16).toISOString());
  assert.equal(item.resetWeek, new Date(2026,11,29,18,16).toISOString());
  assert.equal(page.snippet,"");
});

test("Gemini reset across midnight and new year; don't infer an implausible reset", () => {
  const read = clock => extract("https://gemini.google.com/usage",
    "当前用量 已使用 0% 重置时间：" + clock + " 每周限额 已使用 1% 重置时间：1月2日 01:12",
    false, new Date(2026,11,31,23,59)).items[0];
  assert.equal(read("03:00").reset5h, new Date(2027,0,1,3).toISOString());
  assert.equal(read("03:00").resetWeek, new Date(2027,0,2,1,12).toISOString());
  assert.equal(read("20:22").reset5h, undefined);
});

test("only an inactive sync tab can expand a Flow profile, once and without touching other controls", () => {
  let opened = 0;
  let listener;
  const document = {
    visibilityState: "visible",
    body: { innerText: "Google Flow 新建项目", querySelectorAll: () => [] },
    querySelectorAll: () => ["设置", "个人资料", "订阅"].map(label => ({
      getAttribute: name => name === "aria-label" ? label : "false",
      getClientRects: () => [1],
      click() { assert.equal(label, "个人资料"); opened++; },
    })),
  };
  vm.runInNewContext(script, {
    location: new URL("https://flow.google.com/"), document, Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    chrome: { runtime: { onMessage: { addListener: fn => listener = fn } } },
    setTimeout: () => {},
  });
  function poll(openFlowMenu) {
    let result;
    listener({ type: "EXTRACT_QUOTA", openFlowMenu }, {}, data => result = data);
    assert.equal(result.skipped,false);
    return result;
  }
  poll(true);
  document.visibilityState = "hidden";
  poll(false);
  assert.equal(opened,0);
  assert.equal(poll(true).loading,true);
  poll(true);
  assert.equal(opened,1);
  document.body.innerText += " Google Flow 点数 987 AI 点数 0";
  assert.equal(poll(true).items[0].remaining,987);
});

const flowMenu = [
  "1,050 个 Google Flow 点数", "重置时间：1月11日10:48", "升级",
  "创建虚拟形象", "管理订阅", "退出所有账号", "可见水印", "隐私权条款 · 服务条款 · 许可",
  "本网站受到 reCAPTCHA 保护并适用 Google《隐私权政策》和《服务条款》。"
].join("\n");

test("Flow profile: distinguish the legal footer from challenges and parse next January", () => {
  const url = "https://flow.google.com/";
  const now = new Date(2026,11,23,9,4);
  const result = extract(url, flowMenu, false, now);
  assert.equal(result.skipped, false);
  assert.equal(result.snippet, "");
  assert.equal(result.items.length, 1);
  const [flow] = result.items;
  assert.equal(flow.id, "flow-credits");
  assert.equal(flow.remaining, 1050);
  assert.equal(flow.nextResetAt, new Date(2027,0,11,10,48).toISOString());
  assert.equal(extract(url, flowMenu.replace("1,050", "0")).items[0].remaining, 0);
  assert.equal(extract(url, flowMenu.replace("1月11日", "2月31日"), false, now).items[0].nextResetAt, undefined);
  assert.equal(extract(url, "verify you are human " + flowMenu).reason, "verification_or_login");
  assert.equal(extract(url, "reCAPTCHA " + flowMenu).reason, "verification_or_login");
  assert.deepEqual(extract(url, "0 个 AI 点数").items, []);
});

test("a later user click can sync a visible Flow menu without sending its contents", () => {
  let click;
  const callbacks = [], sent = [];
  const document = {
    visibilityState: "visible",
    body: { innerText: "Google Flow", querySelectorAll: () => [] },
    addEventListener: (type, fn) => { if (type === "click") click = fn; },
  };
  vm.runInNewContext(script, {
    location: new URL("https://flow.google.com/"), document, Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    chrome: { runtime: { id: "test", onMessage: { addListener() {} }, sendMessage: msg => sent.push(msg) } },
    setTimeout: fn => callbacks.push(fn), clearTimeout() {},
  });
  callbacks.shift()();
  assert.equal(sent.length, 0);
  click({ isTrusted: true });
  document.body.innerText += "\n" + flowMenu;
  callbacks.shift()();
  assert.equal(sent[0].payload.items[0].remaining, 1050);
  assert.equal(sent[0].payload.snippet, "");
  assert.doesNotMatch(JSON.stringify(sent), /管理订阅/);
});
