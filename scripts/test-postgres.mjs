// Always create a disposable instance. Never read a developer or production database URL.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { resolve, join } from 'node:path';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const password = randomBytes(24).toString('hex');
const docker = (...args) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    env: { ...process.env, POSTGRES_PASSWORD: password },
  }).trim();
const id = docker(
  'run',
  '--rm',
  '--detach',
  '--tmpfs',
  '/var/lib/postgresql',
  '--env',
  'POSTGRES_PASSWORD',
  '-p',
  '127.0.0.1::5432',
  'postgres:18.7-alpine@sha256:b6972e1115a4ff8eba5d7f7d19184926d1e16d7d1136ae1e1a7ebf286da0f015',
);
try {
  const port = docker('port', id, '5432/tcp').split(':').at(-1);
  for (let i = 0; ; i++) {
    try {
      docker('exec', id, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres');
      break;
    } catch (err) {
      if (i > 60) throw err;
      await delay(500);
    }
  }
  const url = 'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/postgres';
  const prisma = resolve('node_modules/prisma/build/index.js');
  execFileSync(process.execPath, [prisma, 'migrate', 'deploy'], {
    stdio: 'inherit',
    cwd: 'packages/database',
    env: { ...process.env, DATABASE_URL: url },
  });
  // Mirror the production grants. Keep migration and import credentials out
  // of the API test processes.
  const ownerSql = (sql) =>
    execFileSync('docker', ['exec', '-i', id, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], {
      input: sql,
    });
  ownerSql("CREATE ROLE portal LOGIN PASSWORD '" + password + "'");
  ownerSql(readFileSync('apps/infrastructure/portal-database/permissions.sql'));
  docker('exec', id, 'createdb', '-U', 'postgres', 'snapshot');
  const snapshotUrl = url.replace(/postgres$/, 'snapshot');
  execFileSync(process.execPath, [prisma, 'migrate', 'deploy'], {
    stdio: 'inherit',
    cwd: 'packages/database',
    env: { ...process.env, DATABASE_URL: snapshotUrl },
  });
  execFileSync(process.execPath, ['--test', 'packages/database/test/import.test.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, TEST_DATABASE_URL: snapshotUrl },
  });
  execFileSync(
    process.execPath,
    [
      '--test',
      '--test-concurrency=1',
      'apps/api/src/access.test.mjs',
      'packages/database/test/seat.test.mjs',
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, TEST_DATABASE_URL: url.replace('postgres:', 'portal:') },
    },
  );
  // A coordinated restore drill on disposable profiles. Never mount host saves.
  const checkVolume = readFileSync('scripts/check-portal-volume.sh', 'utf8').replaceAll('\r', '');
  const volume = execFileSync('docker', ['exec', '-i', id, 'sh'], {
    input: checkVolume,
    encoding: 'utf8',
  });
  assert.ok(JSON.parse(volume).usedKiB > 0);
  assert.throws(
    () =>
      execFileSync('docker', ['exec', '-i', '-e', 'PORTAL_BUDGET_KIB=1', id, 'sh'], {
        input: checkVolume,
      }),
    { status: 1 },
  );
  console.log('PASS volume budget and warning threshold');
  const started = Date.now();
  const scratch = mkdtempSync(join(tmpdir(), 'hp-restore-'));
  try {
    const rows = (database) =>
      docker(
        'exec',
        id,
        'psql',
        '-U',
        'postgres',
        '-d',
        database,
        '-At',
        '-c',
        'SELECT id,profile,status,admin FROM "User" ORDER BY id',
      );
    const before = rows('postgres');
    assert.ok(before);
    for (const row of before.split(/\r?\n/)) {
      const [uid, profile] = row.split('|');
      assert.match(profile, /^[a-f0-9]{32}$/);
      writeFileSync(join(scratch, profile), uid);
    }
    docker('exec', id, 'pg_dump', '-U', 'postgres', '-Fc', '-f', '/tmp/restore.dump', 'postgres');
    docker('exec', id, 'createdb', '-U', 'postgres', 'restored');
    docker(
      'exec',
      id,
      'pg_restore',
      '-U',
      'postgres',
      '--exit-on-error',
      '-d',
      'restored',
      '/tmp/restore.dump',
    );
    const recovered = rows('restored');
    assert.equal(recovered, before);
    for (const row of recovered.split(/\r?\n/)) {
      const [uid, profile] = row.split('|');
      cpSync(join(scratch, profile), join(scratch, 'restored', profile));
      assert.equal(readFileSync(join(scratch, 'restored', profile), 'utf8'), uid);
    }
    console.log('PASS restore, roles and synthetic profile mapping', Date.now() - started, 'ms');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
} finally {
  docker('stop', '-t', '1', id);
}
