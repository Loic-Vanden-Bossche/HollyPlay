import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { digest, now, requireThat, token } from '../dist/identity.js';
export { digest };
export class Store {
  constructor(file, owner) {
    this.owner = owner.trim().toLowerCase();
    const db = (this.db = new DatabaseSync(file));
    db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON');
    db.exec(
      "CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, sub TEXT UNIQUE NOT NULL, email TEXT NOT NULL, name TEXT, picture TEXT, status TEXT NOT NULL CHECK(status IN ('pending','active','blocked')), admin INTEGER NOT NULL DEFAULT 0, profile TEXT UNIQUE NOT NULL, created INTEGER NOT NULL);" +
        'CREATE UNIQUE INDEX IF NOT EXISTS owner ON users(admin) WHERE admin=1;' +
        'CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, uid INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS seat(slot INTEGER PRIMARY KEY CHECK(slot=1), uid INTEGER NOT NULL REFERENCES users(id), sid TEXT NOT NULL, game TEXT NOT NULL, since INTEGER NOT NULL, until INTEGER NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS played(uid INTEGER REFERENCES users(id),game TEXT,at INTEGER,PRIMARY KEY(uid,game));' +
        'CREATE TABLE IF NOT EXISTS events(at INTEGER NOT NULL, actor INTEGER, action TEXT, target INTEGER)',
    );
  }
  atomic(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const value = fn();
      this.db.exec('COMMIT');
      return value;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  log(actor, action, target = null) {
    this.db.prepare('INSERT INTO events VALUES(?,?,?,?)').run(now(), actor, action, target);
  }
  signIn({ sub, email, hd, name = null, picture = null }) {
    return this.atomic(() => {
      const address = email.toLowerCase();
      // Google is authoritative for Gmail and Workspace accounts. Bind once to the immutable sub.
      const owner = address === this.owner && (address.endsWith('@gmail.com') || !!hd);
      if (address === this.owner) requireThat(owner);
      if (owner) {
        const previous = this.db.prepare('SELECT sub FROM users WHERE admin=1').get();
        requireThat(!previous || previous.sub === sub);
      }
      this.db
        .prepare(
          'INSERT INTO users(sub,email,name,picture,status,admin,profile,created) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(sub) DO UPDATE SET email=excluded.email,name=excluded.name,picture=excluded.picture',
        )
        .run(
          sub,
          address,
          name,
          picture,
          owner ? 'active' : 'pending',
          Number(owner),
          randomBytes(16).toString('hex'),
          now(),
        );
      const user = this.db.prepare('SELECT * FROM users WHERE sub=?').get(sub);
      requireThat(!!user.admin === owner && user.status !== 'blocked');
      this.db.prepare('DELETE FROM sessions WHERE expires<=?').run(now());
      const value = token();
      this.db
        .prepare('INSERT INTO sessions VALUES(?,?,?)')
        .run(digest(value), user.id, now() + 8 * 3600);
      this.log(user.id, 'login');
      return value;
    });
  }
  user(sid) {
    if (!sid) return;
    const user = this.db
      .prepare(
        "SELECT users.*,hash sid FROM users JOIN sessions ON uid=id WHERE hash=? AND expires>? AND status!='blocked'",
      )
      .get(sid, now());
    if (user?.admin && user.email !== this.owner) return;
    return user;
  }
  revoke(sid) {
    this.db.prepare('DELETE FROM sessions WHERE hash=?').run(sid);
  }
  change(actor, id, status) {
    requireThat(actor?.admin && ['active', 'blocked'].includes(status) && Number.isSafeInteger(id));
    this.atomic(() => {
      requireThat(
        this.db.prepare('UPDATE users SET status=? WHERE id=? AND admin=0').run(status, id).changes ===
          1,
      );
      if (status === 'blocked') this.db.prepare('DELETE FROM sessions WHERE uid=?').run(id);
      this.log(actor.id, status, id);
    });
  }
  otherSessions(user) {
    return this.db
      .prepare('SELECT COUNT(*) AS n FROM sessions WHERE uid=? AND hash<>? AND expires>?')
      .get(user.id, user.sid, now()).n;
  }
  revokeOthers(user) {
    this.db.prepare('DELETE FROM sessions WHERE uid=? AND hash<>?').run(user.id, user.sid);
  }
  users() {
    return this.db
      .prepare(
        'SELECT id,email,name,picture,status,created FROM users WHERE admin=0 ORDER BY created DESC',
      )
      .all();
  }
  seat() {
    return this.db.prepare('SELECT seat.*,email,name,picture FROM seat JOIN users ON uid=id').get();
  }
  claim(user, game, clean, previous) {
    return this.atomic(() => {
      requireThat(this.user(user.sid)?.status === 'active');
      const old = this.seat();
      // Expiration alone cannot hand a running Windows session to another identity.
      requireThat(
        !old ||
          (old.sid === previous?.sid &&
            old.since === previous.since &&
            (clean || old.uid === user.id)) ||
          (old.uid === user.id && (old.sid === user.sid || old.until <= now())) ||
          (old.until <= now() && clean),
        409,
      );
      this.db
        .prepare('INSERT OR REPLACE INTO seat VALUES(1,?,?,?,?,?)')
        .run(user.id, user.sid, game, now(), now() + (clean ? 60 : 600));
      this.log(user.id, 'claim');
    });
  }
  renew(sid, seconds = 600) {
    return (
      this.db.prepare('UPDATE seat SET until=? WHERE sid=?').run(now() + seconds, sid).changes === 1
    );
  }
  record(uid, game) {
    this.db.prepare('INSERT OR REPLACE INTO played VALUES(?,?,?)').run(uid, game, now());
  }
  played(uid) {
    return this.db.prepare('SELECT game,at FROM played WHERE uid=?').all(uid);
  }
  ownerPlayed() {
    return this.db
      .prepare(
        "SELECT game,at FROM played JOIN users ON uid=id WHERE admin=1 AND email=? AND status='active'",
      )
      .all(this.owner);
  }
  takeover(user, sid, uid) {
    this.atomic(() => {
      requireThat(this.user(user.sid)?.admin);
      requireThat(
        this.db
          .prepare('UPDATE seat SET sid=?,uid=?,until=? WHERE sid=? AND uid=?')
          .run(user.sid, user.id, now() + 600, sid, uid).changes === 1,
        409,
      );
      this.log(user.id, 'takeover', uid);
    });
  }
  close() {
    this.db.close();
  }
  release(sid) {
    this.db.prepare('DELETE FROM seat WHERE sid=?').run(sid);
  }
}
