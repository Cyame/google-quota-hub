import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const read = name => readFile(new URL("../chrome-extension/" + name, import.meta.url), "utf8");
const source = await read("background.js");
const popup = await read("popup.js");
const id = "firefox-container-1";
const site = { key: "google_one", label: "Storage", url: "https://one.google.com/storage" };
const login = "https://accounts.google.com/v3/signin?continue=private";
const noop = () => {};
const event = { addListener: noop };

function fixture({ granted = true, store = id, urls = [site.url] } = {}) {
  let listener;
  const saved = { syncStoreId: id, token: "test", autoSyncEnabled: true };
  const created = [], removed = [], requests = [];
  const browser = {
    permissions: { contains: async () => granted, request: async () => granted, remove: noop },
    storage: { local: {
      get: async keys => ({ ...(Array.isArray(keys) ? {} : keys), ...saved }),
      set: async patch => Object.assign(saved, patch),
    } },
    runtime: { onInstalled: event, onStartup: event, onMessage: { addListener: fn => listener = fn },
      getManifest: () => ({ version: "test", optional_permissions: ["cookies"] }), sendMessage: noop },
    alarms: { onAlarm: event },
    tabs: {
      query: async () => [{ cookieStoreId: store }],
      create: async opts => { created.push(opts); return { id: 42, cookieStoreId: store }; },
      get: async () => ({ url: urls.length > 1 ? urls.shift() : urls[0] }),
      sendMessage: async () => ({ items: [{ id: "google-one-storage", used: 1 }] }),
      remove: async tab => removed.push(tab),
    },
  };
  const context = vm.createContext({
    browser, chrome: browser, URL, AbortController, setTimeout, clearTimeout,
    document: { getElementById: () => ({ addEventListener: noop }) },
    fetch: async url => {
      requests.push(url);
      return { ok: true, json: async () => ({ ok: true, authenticated: true }) };
    },
  });
  vm.runInContext(source + "\nsleep = waitForTabLoad = async () => {};", context);
  vm.runInContext(popup, context);
  const collect = () => context.collectSiteInBackground(site, saved);
  return { context, saved, created, removed, requests, listener, collect };
}

test("binding persists, clears previous billing shortcut and follows the selected store", async () => {
  const f = fixture();
  Object.assign(f.saved, { syncStoreId: "", cachedBillingAccountId: "old" });
  await f.context.changeContainer(true);
  assert.equal(f.saved.syncStoreId, id);
  assert.equal(f.saved.cachedBillingAccountId, "");
  assert.equal((await f.collect()).status, "ok");
  assert.deepEqual({ ...f.created[0] }, { url: site.url, cookieStoreId: id, active: false });
  await f.context.changeContainer(false);
  await f.collect();
  assert.deepEqual({ ...f.created[1] }, { url: site.url, active: false });
});

test("denial, private windows and ordinary tabs cannot replace a binding", async () => {
  for (const opts of [{ granted: false, store: "firefox-container-4" }, { store: "firefox-private" }, { store: "firefox-default" }]) {
    const f = fixture(opts);
    await f.context.changeContainer(true);
    assert.equal(f.saved.syncStoreId, id);
  }
});

test("revoked permission stops before opening any tab or spending a sync", async () => {
  const f = fixture({ granted: false });
  assert.equal((await f.context.runFullBackgroundSync()).blocked, true);
  assert.equal(f.created.length, 0);
  assert.equal(f.saved.dailySyncCount, undefined);
});

test("mismatched tabs are closed without extracting data", async () => {
  const f = fixture({ store: "firefox-default" });
  assert.equal((await f.collect()).status, "error");
  assert.deepEqual(f.removed, [42]);
});

test("ignore temporary login redirects, strip query on persistent login", async () => {
  assert.equal((await fixture({ urls: [login, site.url] }).collect()).status, "ok");
  const result = await fixture({ urls: [login] }).collect();
  assert.equal(result.status, "skipped");
  assert.equal(result.debug.finalUrl, "https://accounts.google.com/");
});

test("passive updates from other stores are ignored", async () => {
  const f = fixture();
  for (const cookieStoreId of ["firefox-container-4", id]) {
    f.listener({ type: "PASSIVE_QUOTA_UPDATE", payload: { host: "one.google.com", items: [{ id: "test" }] } },
      { tab: { cookieStoreId } }, noop);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.requests.length, cookieStoreId === id ? 2 : 0);
  }
});
