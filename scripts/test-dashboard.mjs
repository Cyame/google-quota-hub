import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('local dashboard and extension share a store but not access policies', { timeout: 15000 }, async t => {
  const temp = await mkdtemp(join(tmpdir(), 'quota-dashboard-'));
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['dist/server/index.js', '--web', '--data-dir=' + temp], {
    env: { ...process.env, GOOGLE_CLOUD_PROJECT: "", GCLOUD_PROJECT: "", QUOTA_HUB_BRIDGE_PORT: String(port) },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    await rm(temp, { recursive: true, force: true });
  });
  let log = '';
  for await (const data of child.stderr) {
    log += data;
    if (log.includes('Dashboard:')) break;
  }
  assert.match(log, /Dashboard:/);
  const page = await fetch(origin);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await page.text(), /Google 额度中心/);
  const call = (name, args = {}, headers = {}) => fetch(origin + '/api/tool', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', 'x-quota-dashboard': '1', ...headers },
    body: JSON.stringify({ name, arguments: args }),
  });
  for (const headers of [{ origin: 'https://example.org' }, { origin: 'null' }, { origin: 'null', 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { 'x-quota-dashboard': '' }]) {
    const response = await call('app_get_dashboard', {}, headers);
    assert.equal(response.status, 403);
    assert.equal(response.headers.has('access-control-allow-origin'), false);
  }
  const privacyHeaders = { origin: 'null', 'sec-fetch-site': 'same-origin' };
  const gcp = await call('app_sync_gcp', {}, privacyHeaders);
  assert.equal(gcp.status, 200);
  assert.equal((await gcp.json()).structuredContent.status, 'degraded');
  assert.equal((await call('open_quota_hub')).status, 400);
  const read = async () => (await (await call('app_get_dashboard')).json()).structuredContent;
  const { items, bridge } = await read();
  assert.ok(bridge.running && bridge.token);
  const id = items[0].id;
  await call('app_quick_adjust', { id, action: 'set_used', amount: 2 });
  assert.equal((await read()).items[0].used, 2);
  const sync = (token, updates = [{ id, used: 3 }]) => fetch(origin + '/sync', {
    method: 'POST',
    headers: { origin: 'moz-extension://test', 'x-quota-hub-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({ items: updates }),
  });
  assert.equal((await sync('wrong')).status, 401);
  assert.equal((await sync(bridge.token)).status, 200);
  const item = (await read()).items[0];
  assert.equal(item.source, 'browser_sync');
  assert.equal(item.used, 3);
  const pageNotes = [
    { id: 'gemini-web-flagship', statusNote: '已确认 网页端在线（网页端正常，Google 不展示精确剩余次数）' },
    { id: 'flow-credits', statusNote: '已确认 Google Flow 在线（当前首页未展示积分数，打开项目积分面板时自动同步）' },
  ];
  assert.deepEqual((await (await sync(bridge.token, pageNotes)).json()).updatedIds, []);
  const old = await read();
  for (const entry of pageNotes) assert.equal(old.items.find(i => i.id === entry.id).synced, false);
  const flow = { id: 'flow-credits', remaining: 1050, nextResetAt: '2031-01-11T02:48:00.000Z', statusNote: '已从 Google Flow 页面同步创意积分' };
  assert.deepEqual((await (await sync(bridge.token, [flow])).json()).updatedIds, [flow.id]);
  const before = (await read()).items.find(i => i.id === flow.id);
  await sync(bridge.token, pageNotes);
  const after = (await read()).items.find(i => i.id === flow.id);
  assert.equal(after.used, before.used);
  assert.equal(after.synced, true);
  assert.equal(after.statusNote, flow.statusNote);
  const gem = { id: "gemini-web-flagship", usagePercent5h: 53, usagePercentWeek: 3,
    reset5h: "2030-12-23T03:16:00.000Z", resetWeek: "2030-12-29T10:16:00.000Z" };
  const zero = { id: "extra-ai-credits", remaining: 0 };
  assert.equal((await sync(bridge.token, [gem, zero])).status, 200);
  const saved = (await read()).items;
  const web = saved.find(i => i.id === gem.id);
  assert.equal(web.nextResetAt, gem.reset5h);
  assert.equal(web.secondaryWindow.nextResetAt, gem.resetWeek);
  assert.equal(web.remaining, 47);
  assert.equal(web.secondaryComputed.remaining, 97);
  assert.equal(saved.find(i => i.id === zero.id).remaining, 0);
  const credits = saved.find(i => i.id === flow.id);
  assert.equal(credits.remaining, 1050);
  assert.equal(credits.nextResetAt, flow.nextResetAt);
  assert.equal(credits.balanceOnly, true);
  assert.equal(credits.officialUrl, 'https://flow.google.com/');
});
