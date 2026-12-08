import { StorageError } from './errors.ts';
import type { PersonalSession } from './types.ts';
import { xrpc } from './xrpc.ts';

export const LANGUAGES = ['en', 'es'] as const;
export type Language = (typeof LANGUAGES)[number];
export const isLanguage = (v: unknown): v is Language => LANGUAGES.includes(v as Language);

const COLLECTION = 'at.afterm.preferences';

/** The person's saved UI language, from the self record in their own repo; null when unset or unknown. */
export async function getLanguage({ agent, user }: PersonalSession): Promise<Language | null> {
  try {
    const res = await xrpc(agent, 'com.atproto.repo.getRecord', {
      params: { repo: user, collection: COLLECTION, rkey: 'self' }
    });
    const language = res?.value?.language;
    return isLanguage(language) ? language : null;
  } catch (e) {
    if (e instanceof StorageError && (e.error === 'RecordNotFound' || e.status === 404)) return null;
    throw e;
  }
}

/** Saves the UI language as the self record in the person's own repo. */
export async function setLanguage(
  { agent, user }: PersonalSession,
  language: Language,
  now: () => string = () => new Date().toISOString()
): Promise<void> {
  await xrpc(agent, 'com.atproto.repo.putRecord', {
    body: {
      repo: user,
      collection: COLLECTION,
      rkey: 'self',
      record: { $type: COLLECTION, language, createdAt: now() }
    }
  });
}
