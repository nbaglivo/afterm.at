import type { HistoryEntry } from '@aftermath/shared';
import { ConsentRequired, StorageError } from './errors.ts';
import { spaceRef } from './names.ts';
import type { HistoryStorage, PersonalSession } from './types.ts';
import { xrpc } from './xrpc.ts';

const SPACE_TYPE = 'at.afterm.history';
const COLLECTION = 'at.afterm.historyEntry';

const notFound = (e: unknown) =>
  e instanceof StorageError && (e.error === 'RecordNotFound' || e.error === 'SpaceNotFound' || e.status === 404);

/** A scope refusal from the PDS becomes ConsentRequired. */
async function consenting<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if (e instanceof StorageError && e.error === 'ScopeMissingError') throw new ConsentRequired(e.message);
    throw e;
  }
}

/** A person's confirmed expenses, in a private personal space on their own PDS. */
export class PdsHistory implements HistoryStorage {
  private readonly known = new Set<string>();

  /** Creates the space first (once per person), so a missing record reads as a verified not-found. */
  async get(p: PersonalSession, rkey: string): Promise<HistoryEntry | null> {
    const { agent, user } = p;
    await this.ensureSpace(p);
    try {
      const res = await consenting(() =>
        xrpc(agent, 'com.atproto.space.getRecord', {
          params: { space: spaceRef(user, SPACE_TYPE), repo: user, collection: COLLECTION, rkey }
        })
      );
      return (res?.value as HistoryEntry) ?? null;
    } catch (e) {
      if (notFound(e)) return null;
      throw e;
    }
  }

  async put(p: PersonalSession, rkey: string, entry: HistoryEntry): Promise<string> {
    const { agent, user } = p;
    const space = spaceRef(user, SPACE_TYPE);
    await this.ensureSpace(p);
    const res = await consenting(() =>
      xrpc(agent, 'com.atproto.space.putRecord', {
        body: { space, repo: user, collection: COLLECTION, rkey, record: { ...entry, $type: COLLECTION } }
      })
    );
    return res.uri as string;
  }

  private async ensureSpace({ agent, user }: PersonalSession) {
    if (this.known.has(user)) return;
    try {
      await consenting(() =>
        xrpc(agent, 'com.atproto.space.createSpace', {
          body: { spaceType: SPACE_TYPE, skey: 'self', policy: { $type: 'com.atproto.personalspace.policy' } }
        })
      );
    } catch (e) {
      if (!(e instanceof StorageError && e.error === 'SpaceAlreadyExists')) throw e;
    }
    this.known.add(user);
  }
}
