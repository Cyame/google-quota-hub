import { test } from "node:test";
import assert from "node:assert/strict";
import { parseUsage } from "../dist/server/antigravity.js";
import { QuotaStore } from "../dist/server/store.js";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const fixture = groups => JSON.stringify({ command: { data: { groups } } });
test("official CLI grouped percentages, missing data, other groups", async t => {
  const dir = await mkdtemp(join(tmpdir(), "hub-usage-"));
  t.after(() => rm(dir, { recursive:true, force:true }));
  const store = new QuotaStore(dir);
  const usage = parseUsage(fixture([
    { name: "Other", buckets: [{ window: "weekly", remaining_fraction: 0.22 }, {window:"5h", remaining_fraction:1}] },
    { name: "Gemini Models", buckets: [{ id: "gemini-weekly", remaining_fraction: 0.975 }, {id:"gemini-5h", remaining_fraction:0.91, reset_time:"2030-01-01T00:00:00Z"}] },
  ]));
  store.applyAntigravityUsage(usage);
  const agy = store.getDashboard().items.find(i => i.id === "antigravity-quota");
  assert.equal(agy.usagePercent,9);
  assert.equal(agy.secondaryComputed.usagePercent,2.5);
  assert.equal(agy.metaMetrics[0].label,"Other");
  assert.throws(() => parseUsage(fixture([{name:"Missing"}])));
  const credit = {id:"gcp-credits-billing",billingAccountId:"111111-222222-333333", remaining:300,limit:300,statusNote:"赠金 ¥47,762"};
  const sync = entry => store.applyBrowserSync({items:[entry]}).dashboard.items.find(i => i.id===entry.id);
  assert.match(sync(credit).statusNote,/币种未确认/);
  await writeFile(join(dir,"billing-currencies.json"), JSON.stringify({[credit.billingAccountId]:"JPY"}));
  assert.match(sync(credit).statusNote,/JPY 47,762/);
  assert.match(sync({...credit,billingCurrency:"CNY"}).statusNote,/CNY 47,762/);
  assert.match(sync({...credit,billingAccountId:"AAAAAA-AAAAAA-AAAAAA"}).statusNote,/币种未确认/);
  const gemini = sync({id:"gemini-web-flagship",usagePercent5h:3.4,usagePercentWeek:15});
  assert.equal(gemini.unit,"%");
  assert.equal(gemini.used,3.4);
  assert.equal(gemini.secondaryComputed.usagePercent,15);
  assert.equal(sync({id:"flow-credits",remaining:25000}).remaining,25000);
  assert.equal(sync({id:"extra-ai-credits",remaining:0}).balanceOnly,true);
});

test("proxy applies only to agy, accepts host:port, reloads and protects loopback", async t => {
  const { agyEnvironment } = await import("../dist/server/antigravity.js");
  const dir = await mkdtemp(join(tmpdir(), "hub-proxy-"));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const path = join(dir, "quota-hub.local.json");
  const parent = { HTTP_PROXY:"http://localhost:1234" };
  assert.equal(agyEnvironment(path, parent).HTTP_PROXY, parent.HTTP_PROXY);
  for (const proxy of ["127.0.0.1:7897", "http://localhost:8765"]) {
    await writeFile(path, JSON.stringify({agyProxy:proxy}));
    const env = agyEnvironment(path, parent);
    const target = proxy.includes("://") ? proxy : "http://" + proxy;
    for (const k of ["http_proxy","https_proxy","HTTP_PROXY","HTTPS_PROXY"]) assert.equal(env[k],target);
    assert.equal(env.no_proxy,env.NO_PROXY);
    assert.match(env.NO_PROXY,/127\.0\.0\.1/);
    assert.deepEqual(parent,{HTTP_PROXY:"http://localhost:1234"});
  }
  await writeFile(path, '{"agyProxy":"http://example.org:7897"}');
  assert.throws(() => agyEnvironment(path, parent));
});
