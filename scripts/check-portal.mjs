import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const root = new URL(process.argv[2]);
assert.equal(root.protocol, 'https:');
assert.equal(root.href, root.origin + '/', 'Provide only the HTTPS origin');
const dist = new URL('../apps/web/dist/', import.meta.url);

async function check(path, status, target = path) {
  const response = await fetch(new URL(path, root), {
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, status, path + ' returned ' + response.status);
  if (status === 302) {
    assert.equal(new URL(response.headers.get('location'), root).href, new URL(target, root).href);
  }
  console.log(status, path);
  return Buffer.from(await response.arrayBuffer());
}

await check('/', 302, '/hollygaming.html');
for (const path of ['/hollygaming.html', '/stream.html', '/api/auth/config']) await check(path, 200);
for (const path of [
  '/api/library.json',
  '/api/user',
  '/api/account/sessions',
  '/api/admin/users',
  '/api/admin/notifications',
  '/api/seat',
  '/admin-pair.js',
])
  await check(path, 401);
await check('/api/owner/next', 403);
for (const file of ['manifest.webmanifest', 'hollyplay-192.png', 'hollyplay-512.png']) {
  const bytes = await check('/' + file, 200);
  assert(bytes.equals(readFileSync(new URL(file, dist))), file + ' differs from the local build');
}
for (const file of readdirSync(dist).filter(
  (file) => /\.(css|js)$/.test(file) && file !== 'admin-pair.js',
)) {
  const bytes = await check('/' + file, 200);
  assert(bytes.equals(readFileSync(new URL(file, dist))), file + ' differs from the local build');
  if (['locale.js', 'launch.js'].includes(file)) new Script(bytes.toString());
}
new Script((await check('/stream.js', 200)).toString());
