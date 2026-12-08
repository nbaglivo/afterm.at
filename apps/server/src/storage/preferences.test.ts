import { describe, expect, it } from 'vitest';
import { getLanguage, setLanguage } from './preferences.ts';
import type { Agent } from './types.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

type Call = { method: string; nsid: string; params: Record<string, string>; body: any };

function fakeAgent(reply: { status?: number; json: unknown }) {
  const calls: Call[] = [];
  const agent: Agent = {
    did: alice,
    async fetchHandler(pathname, init) {
      const url = new URL(pathname, 'https://pds.test');
      calls.push({
        method: init?.method ?? 'GET',
        nsid: url.pathname.replace('/xrpc/', ''),
        params: Object.fromEntries(url.searchParams),
        body: init?.body ? JSON.parse(String(init.body)) : undefined
      });
      return new Response(JSON.stringify(reply.json), { status: reply.status ?? 200 });
    }
  };
  return { agent, calls };
}

describe('preferences in the person own repo', () => {
  it('reads the language from the self record', async () => {
    const { agent, calls } = fakeAgent({ json: { value: { $type: 'at.afterm.preferences', language: 'es' } } });
    expect(await getLanguage({ agent, user: alice })).toBe('es');
    expect(calls[0]).toMatchObject({
      method: 'GET',
      nsid: 'com.atproto.repo.getRecord',
      params: { repo: alice, collection: 'at.afterm.preferences', rkey: 'self' }
    });
  });

  it('answers null when there is no record yet', async () => {
    const { agent } = fakeAgent({ status: 400, json: { error: 'RecordNotFound' } });
    expect(await getLanguage({ agent, user: alice })).toBeNull();
  });

  it('answers null for a language it does not know', async () => {
    const { agent } = fakeAgent({ json: { value: { language: 'fr' } } });
    expect(await getLanguage({ agent, user: alice })).toBeNull();
  });

  it('passes on other failures', async () => {
    const { agent } = fakeAgent({ status: 500, json: { error: 'InternalServerError' } });
    await expect(getLanguage({ agent, user: alice })).rejects.toMatchObject({ error: 'InternalServerError' });
  });

  it('puts the self record with the language', async () => {
    const { agent, calls } = fakeAgent({ json: { uri: 'at://x', cid: 'y' } });
    await setLanguage({ agent, user: alice }, 'en', () => '2026-12-08T10:00:00.000Z');
    expect(calls[0]).toMatchObject({
      method: 'POST',
      nsid: 'com.atproto.repo.putRecord',
      body: {
        repo: alice,
        collection: 'at.afterm.preferences',
        rkey: 'self',
        record: { $type: 'at.afterm.preferences', language: 'en', createdAt: '2026-12-08T10:00:00.000Z' }
      }
    });
  });

  it('passes on a refused write, such as a missing scope', async () => {
    const { agent } = fakeAgent({ status: 403, json: { error: 'ScopeMissingError', message: 'Missing scope' } });
    await expect(setLanguage({ agent, user: alice }, 'en')).rejects.toMatchObject({ status: 403, error: 'ScopeMissingError' });
  });
});
