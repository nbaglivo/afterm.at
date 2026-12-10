import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { backupDatabase } from './backup.ts';
import { openDatabase, SqliteLedger } from './ledger-db.ts';

const group = 'did:plc:group0000000000000000';
const alice = 'did:plc:alice000000000000000';

const expense = {
  $type: 'at.afterm.expense',
  title: 'Taxi',
  amount: 1000,
  currency: 'EUR',
  paidBy: alice,
  split: { $type: 'at.afterm.expense#equal', participants: [alice] }
} as any;

const roots: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'afterm-backup-'));
  roots.push(d);
  return d;
};
afterEach(() => {
  for (const d of roots.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('backupDatabase', () => {
  it('writes a copy that opens with the same ledger', () => {
    const source = openDatabase(join(tempDir(), 'afterm.db'));
    const ledger = new SqliteLedger(source);
    ledger.append(group, alice, expense);
    const dir = join(tempDir(), 'backups');
    const path = backupDatabase(source, dir, new Date('2026-12-10T03:00:00Z'));
    expect(path).toBe(join(dir, 'afterm-2026-12-10.db'));
    const copy = openDatabase(path);
    expect(new SqliteLedger(copy).list(group)).toEqual(ledger.list(group));
    copy.close();
  });

  it('makes one file for two runs on the same date', () => {
    const source = openDatabase(':memory:');
    const dir = tempDir();
    backupDatabase(source, dir, new Date('2026-12-10T01:00:00Z'));
    backupDatabase(source, dir, new Date('2026-12-10T23:00:00Z'));
    expect(readdirSync(dir)).toEqual(['afterm-2026-12-10.db']);
  });

  it('replaces a stale temp file left by an interrupted run', () => {
    const source = openDatabase(':memory:');
    const dir = tempDir();
    writeFileSync(join(dir, 'afterm-2026-12-10.db.tmp'), 'truncated');
    backupDatabase(source, dir, new Date('2026-12-10T01:00:00Z'));
    expect(readdirSync(dir)).toEqual(['afterm-2026-12-10.db']);
    openDatabase(join(dir, 'afterm-2026-12-10.db')).close();
  });

  it('leaves no file behind when the vacuum fails', () => {
    const source = openDatabase(':memory:');
    source.close();
    const dir = tempDir();
    expect(() => backupDatabase(source, dir, new Date('2026-12-10T01:00:00Z'))).toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('keeps only the 14 newest', () => {
    const source = openDatabase(':memory:');
    const dir = tempDir();
    for (let day = 1; day <= 16; day++) {
      backupDatabase(source, dir, new Date(Date.UTC(2026, 11, day, 12)));
    }
    const files = readdirSync(dir).sort();
    expect(files).toHaveLength(14);
    expect(files[0]).toBe('afterm-2026-12-03.db');
    expect(files[13]).toBe('afterm-2026-12-16.db');
    expect(existsSync(join(dir, 'afterm-2026-12-02.db'))).toBe(false);
  });
});
