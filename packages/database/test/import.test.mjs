import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, digest } from '../../../apps/api/test/sqlite.mjs';
import { importSnapshot } from '../../../apps/api/dist/import.js';
import { connect } from '../dist/index.js';

test(
  'snapshot preserves identities, consent, history and profile paths without restoring sessions',
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const url = process.env.TEST_DATABASE_URL;
    const folder = mkdtempSync(join(tmpdir(), 'hollyplay-test-'));
    t.after(() => rmSync(folder, { recursive: true }));
    const file = join(folder, 'users.sqlite'),
      owner = 'owner@gmail.com';
    const source = new Store(file, owner);
    const login = (email) => source.user(digest(source.signIn({ sub: email, email })));
    const admin = login(owner);
    const player = login('imported@example.com');
    source.change(admin, player.id, 'active');
    source.record(player.id, '730');
    source.claim(admin, '730', true);
    await assert.rejects(importSnapshot(file, url, owner), /Release/);
    source.release(admin.sid);
    source.close();
    await assert.rejects(importSnapshot(file, url, 'wrong@example.com'), /owner/);
    assert.deepEqual(await importSnapshot(file, url, owner), { users: 2, played: 1, events: 4 });
    await assert.rejects(importSnapshot(file, url, owner), /empty/);
    const db = connect(url);
    t.after(() => db.$disconnect());
    const imported = await db.user.findUniqueOrThrow({ where: { id: player.id } });
    assert.equal(imported.profile, player.profile);
    assert.equal(imported.status, 'active');
    assert.equal(await db.session.count(), 0);
    const next = await db.user.create({
      data: { sub: 'after', email: 'after@example.com', profile: 'abc', created: 1 },
    });
    assert.ok(next.id > player.id);
  },
);
