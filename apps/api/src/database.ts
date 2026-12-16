import { PostgresStore, connect } from '@hollyplay/database';
export function openDatabase(url: string, owner: string) {
  if (!url || !owner) throw new Error('DATABASE_URL and OWNER are required');
  return new PostgresStore(connect(url), owner);
}
