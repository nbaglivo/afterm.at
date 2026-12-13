import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { reportError } from '../telemetry/errors.ts';

const BACKUP_NAME = /^afterm-\d{4}-\d{2}-\d{2}\.db$/;
const HOUR_MS = 60 * 60 * 1000;

/** Snapshots the database into `dir` as `afterm-YYYY-MM-DD.db` (UTC) unless today's exists, then prunes to the `keep` newest. */
export function backupDatabase(db: DatabaseSync, dir: string, date: Date, keep = 14): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `afterm-${date.toISOString().slice(0, 10)}.db`);
  if (!existsSync(path)) {
    // Vacuum to a temp name and rename, so an interrupted run never leaves a truncated final file.
    const tmp = `${path}.tmp`;
    rmSync(tmp, { force: true });
    try {
      db.exec(`VACUUM INTO '${tmp.replaceAll("'", "''")}'`);
      renameSync(tmp, path);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
  }
  const names = readdirSync(dir).filter((n) => BACKUP_NAME.test(n)).sort();
  for (const name of names.slice(0, Math.max(0, names.length - keep))) {
    rmSync(join(dir, name), { force: true });
  }
  return path;
}

/** Backs up now and then hourly (the file-exists check makes it daily). Logs failures; never throws. */
export function scheduleBackups(db: DatabaseSync, dir: string): NodeJS.Timeout {
  const run = () => {
    try {
      backupDatabase(db, dir, new Date());
    } catch (e) {
      reportError('backup.failed', e);
    }
  };
  run();
  return setInterval(run, HOUR_MS).unref();
}
