import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const source = new URL('../chrome-extension/', import.meta.url);
const output = new URL('../firefox-extension/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', source), 'utf8'));

// Firefox MV3 uses a non-persistent background page, not a service worker.
manifest.background = { scripts: [manifest.background.service_worker] };
// Firefox requires this permission for tabs.create({cookieStoreId}).
manifest.optional_permissions = ['cookies'];
manifest.browser_specific_settings = {
  gecko: {
    id: 'google-quota-hub@antigravity.local',
    strict_min_version: '140.0',
    data_collection_permissions: { required: ['none'] },
  },
};
// Gecko match patterns cannot specify a port. Requests still target port 47921.
manifest.host_permissions = manifest.host_permissions.map(pattern =>
  pattern === 'http://127.0.0.1:47921/*' ? 'http://127.0.0.1/*' : pattern
);

await mkdir(output, { recursive: true });
for (const name of ['background.js', 'content.js', 'popup.html', 'popup.js', 'popup.css', 'icons']) {
  await cp(new URL(name, source), new URL(name, output), { recursive: true });
}
await writeFile(new URL('manifest.json', output), JSON.stringify(manifest, null, 2) + '\n');
