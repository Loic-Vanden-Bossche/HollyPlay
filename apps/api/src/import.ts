import { DatabaseSync } from 'node:sqlite';
import { connect } from '@hollyplay/database';
import { snapshotSchema } from '@hollyplay/contracts';

// Run only against an offline snapshot. Ids are part of the save-profile mapping.
// Sessions and the seat are deliberately excluded. Everyone signs in again.
export async function importSnapshot(file: string, url: string, owner: string) {
  const source = new DatabaseSync(file, { readOnly: true });
  const read = (table: string) => source.prepare('SELECT * FROM ' + table).all();
  const snapshot = (() => {
    try {
      source.exec('BEGIN');
      if (source.prepare('SELECT slot FROM seat').get())
        throw new Error('Release the Windows gaming seat before migration');
      const data = snapshotSchema.safeParse({
        users: read('users'),
        played: read('played'),
        events: read('events'),
      });
      if (!data.success) throw new Error('Invalid SQLite snapshot');
      return data.data;
    } finally {
      source.close();
    }
  })();
  const admins = snapshot.users.filter((user) => user.admin);
  if (
    admins.length !== 1 ||
    admins[0]?.email !== owner.trim().toLowerCase() ||
    admins[0]?.status !== 'active'
  )
    throw new Error('Snapshot owner mismatch');
  const db = connect(url);
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`LOCK TABLE "User","Session","Seat","AuditEvent","PlayHistory" IN ACCESS EXCLUSIVE MODE`;
        if ((await tx.user.count()) || (await tx.auditEvent.count()))
          throw new Error('Destination must be empty');
        const users = await tx.user.createMany({ data: snapshot.users });
        const history = await tx.playHistory.createMany({ data: snapshot.played });
        const events = await tx.auditEvent.createMany({ data: snapshot.events });
        if (
          users.count !== snapshot.users.length ||
          history.count !== snapshot.played.length ||
          events.count !== snapshot.events.length
        )
          throw new Error('Incomplete import');
        await tx.$executeRaw`SELECT setval(pg_get_serial_sequence('"User"', 'id'), (SELECT MAX(id) FROM "User"))`;
        return { users: users.count, played: history.count, events: events.count };
      },
      { timeout: 60000 },
    );
  } finally {
    await db.$disconnect();
  }
}
if (import.meta.main) {
  const { DATABASE_URL, OWNER } = process.env;
  const file = process.argv[2];
  if (!file || !DATABASE_URL || !OWNER)
    throw new Error('Supply the snapshot path, DATABASE_URL and OWNER');
  try {
    console.log(await importSnapshot(file, DATABASE_URL, OWNER));
  } catch {
    console.error(
      'Import refused. Verify the offline snapshot, owner, released seat and empty destination.',
    );
    process.exitCode = 1;
  }
}
