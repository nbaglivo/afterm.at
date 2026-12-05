import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** The shape @atproto/oauth-client-node takes for its state and session stores. */
export interface Store<T> {
  get(key: string): Promise<T | undefined>;
  set(key: string, value: T): Promise<void>;
  del(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export class MemoryStore<T> implements Store<T> {
  protected data = new Map<string, T>();
  async get(key: string) {
    return this.data.get(key);
  }
  async set(key: string, value: T) {
    this.data.set(key, value);
  }
  async del(key: string) {
    this.data.delete(key);
  }
  async keys() {
    return [...this.data.keys()];
  }
}

/** OAuth session state only, kept in one JSON file, written atomically. */
export class FileStore<T> extends MemoryStore<T> {
  private readonly file: string;
  constructor(file: string) {
    super();
    this.file = file;
    try {
      this.data = new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8'))));
    } catch {
      this.data = new Map();
    }
  }
  private flush() {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.data)), { mode: 0o600 });
    renameSync(tmp, this.file);
  }
  override async set(key: string, value: T) {
    await super.set(key, value);
    this.flush();
  }
  override async del(key: string) {
    await super.del(key);
    this.flush();
  }
}

/** A view of `store` under `prefix`: one user's group sessions. */
export function prefixed<T>(store: Store<T>, prefix: string): Store<T> {
  return {
    get: (key) => store.get(prefix + key),
    set: (key, value) => store.set(prefix + key, value),
    del: (key) => store.del(prefix + key),
    keys: async () =>
      (await store.keys()).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))
  };
}
