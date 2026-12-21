import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { signSession } from '../auth/cookie.ts'
import { createExpenses } from '../expenses/service.ts'
import { HistoryService } from '../history/service.ts'
import { OAuthStore } from '../oauth/store.ts'
import { createApp } from '../routes/app.ts'
import { FakeAuth, MemoryHistory, MemoryPreferences, MemoryStorage, FakeFinder } from '../routes/fakes.test-util.ts'
import { SqliteConfirmations } from '../storage/confirmations.ts'
import { openDatabase, SqliteLedger } from '../storage/ledger-db.ts'
import { SqliteWelcome } from '../storage/welcome.ts'
import { SqlitePendingSetup } from '../storage/pending-setup.ts'
import { MigratingLedger } from '../storage/ledger.ts'
import { captureLogs, setupTestTelemetry } from './testing.test-util.ts'

const MARKER = 'zz-privacy-marker-7f3a'
const AMOUNT = 987654
const issuer = 'https://afterm.at'
const resource = `${issuer}/mcp`
const WEB = 'https://web.test'
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
const cookieSecret = 'x'.repeat(32)
const trip = 'did:plc:trip0000000000000000000000'
const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb'

const telemetry = setupTestTelemetry()

let app: ReturnType<typeof createApp>
let store: OAuthStore
let ledger: MigratingLedger
let memoryHistory: MemoryHistory

beforeEach(async () => {
  await telemetry.reset()
  const db = openDatabase(':memory:')
  store = new OAuthStore(db, () => Date.now())
  const auth = new FakeAuth()
  const storage = new MemoryStorage()
  storage.addMember(trip, alice, ['admin', 'member'])
  storage.addMember(trip, bob, ['member'])
  auth.connect(alice, trip)
  auth.handles.set(alice, 'alice.test')
  auth.handles.set(bob, 'bob.test')
  ledger = new MigratingLedger(new SqliteLedger(db), storage)
  memoryHistory = new MemoryHistory()
  const history = new HistoryService(new SqliteConfirmations(db), memoryHistory)
  const expenses = createExpenses({ auth, storage, ledger, history, historyTimeoutMs: 3000 })
  app = createApp({
    auth,
    finder: new FakeFinder(),
    welcome: new SqliteWelcome(openDatabase(':memory:')),
    pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
    storage,
    ledger,
    history,
    preferences: new MemoryPreferences(),
    config: { cookieSecret, webUrl: WEB, publicUrl: issuer },
    oauth: { store, issuer, resource, webUrl: WEB },
    mcp: {
      store,
      issuer,
      resource,
      tools: { auth, storage, expenses, displayNames: async () => ({ [alice]: 'Alice' }), webUrl: WEB }
    }
  })
})

const session = () => ({ cookie: `afterm_session=${signSession(alice, cookieSecret)}`, 'content-type': 'application/json' })

const tokenFor = () => {
  const client = { clientId: 'c1', kind: 'dcr' as const, name: 'Claude', redirectUris: [CALLBACK], createdAt: new Date().toISOString() }
  store.saveClient(client)
  const conn = store.connect(alice, client, CALLBACK)
  return store.issueTokens(conn.id, resource, 'expenses').accessToken
}

const mcp = (token: string, body: unknown) =>
  app.request('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
      authorization: `Bearer ${token}`
    },
    body: JSON.stringify(body)
  })

const expenseBody = {
  title: MARKER,
  description: MARKER,
  amount: AMOUNT,
  currency: 'EUR',
  paidBy: alice,
  split: { $type: 'at.afterm.expense#equal', participants: [alice] }
}
const paymentBody = { to: bob, amount: AMOUNT, currency: 'EUR', note: MARKER }

const post = (path: string, body: unknown) =>
  app.request(`/api/groups/${trip}/${path}`, { method: 'POST', headers: session(), body: JSON.stringify(body) })

const failWrites = (prefix: string, body: unknown) => {
  const stub = { calls: 0 }
  ledger.write = async () => {
    stub.calls++
    throw new Error(`${prefix} ` + JSON.stringify(body))
  }
  return stub
}

let logs: ReturnType<typeof captureLogs>

beforeEach(() => {
  logs = captureLogs()
})

afterEach(() => {
  logs.restore()
})

const noLeak = async (prefix?: string) => {
  const spans = JSON.stringify(
    telemetry.spans().map((s) => ({ name: s.name, attributes: s.attributes, events: s.events, status: s.status }))
  )
  const points = JSON.stringify(await telemetry.metrics())
  const lines = JSON.stringify(logs.entries())
  const everything = [spans, points, lines, logs.text()].join('\n')
  if (prefix) {
    expect(spans).toContain(prefix)
    expect(lines).toContain(prefix)
    expect(everything).toContain('[redacted]')
  }
  expect(everything).not.toContain(MARKER)
  for (const amount of [String(AMOUNT), String(AMOUNT * 100), (AMOUNT / 100).toFixed(2)])
    expect(everything).not.toContain(amount)
}

describe('privacy: marker never leaves the process', () => {
  it('expense write that echoes the record', async () => {
    const stub = failWrites('rejected expense record', expenseBody)
    expect((await post('expenses', expenseBody)).status).toBe(500)
    expect(stub.calls).toBeGreaterThanOrEqual(1)
    await noLeak('rejected expense record')
  })

  it('expense with a padded title whose failing write echoes the stored record', async () => {
    const padded = { ...expenseBody, title: `  ${MARKER}  `, description: undefined }
    let calls = 0
    ledger.write = async (_s, record) => {
      calls++
      throw new Error('rejected stored record ' + JSON.stringify(record))
    }
    expect((await post('expenses', padded)).status).toBe(500)
    expect(calls).toBeGreaterThanOrEqual(1)
    await noLeak('rejected stored record')
  })

  it('expense history write that echoes the record', async () => {
    const stub = { calls: 0 }
    memoryHistory.put = async () => {
      stub.calls++
      throw new Error('rejected history ' + JSON.stringify(expenseBody))
    }
    expect((await post('expenses', expenseBody)).status).toBe(201)
    expect(stub.calls).toBeGreaterThanOrEqual(1)
    await noLeak('rejected history')
  })

  it('payment add that echoes the record', async () => {
    const stub = failWrites('rejected payment record', paymentBody)
    expect((await post('payments', paymentBody)).status).toBe(500)
    expect(stub.calls).toBeGreaterThanOrEqual(1)
    await noLeak('rejected payment record')
  })

  it('payment edit that echoes the record', async () => {
    const made = await post('payments', { to: bob, amount: 100, currency: 'EUR' })
    expect(made.status).toBe(201)
    const { uri } = (await made.json()) as { uri: string }
    const editBody = { uri, ...paymentBody }
    const stub = failWrites('rejected payment edit', editBody)
    const edited = await app.request(`/api/groups/${trip}/items`, { method: 'PUT', headers: session(), body: JSON.stringify(editBody) })
    expect(edited.status).toBe(500)
    expect(stub.calls).toBeGreaterThanOrEqual(1)
    await noLeak('rejected payment edit')
  })

  it('mcp add_expense that echoes the input', async () => {
    const token = tokenFor()
    const init = await mcp(token, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } }
    })
    expect(init.status).toBe(200)
    const stub = failWrites('rejected mcp record', { title: MARKER, amount: String(AMOUNT), group: trip })
    const res = await mcp(token, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'add_expense', arguments: { group: trip, title: MARKER, amount: String(AMOUNT), currency: 'EUR' } }
    })
    expect(res.status).toBe(200)
    const answer = await res.text()
    expect(answer).toContain('Something went wrong')
    expect(stub.calls).toBeGreaterThanOrEqual(1)
    await noLeak('rejected mcp record')
  })

  it('oauth callback with marker code and state', async () => {
    const res = await app.request(`/oauth/callback?code=${MARKER}&state=${MARKER}`)
    expect(res.status).toBe(302)
    expect(telemetry.spans().some((s) => s.attributes['http.route'] === '/oauth/callback')).toBe(true)
    await noLeak()
  })

  it('marker cookie and bearer header', async () => {
    const res = await app.request(`/api/groups/${trip}`, {
      headers: { cookie: `afterm_session=${MARKER}`, authorization: `Bearer ${MARKER}` }
    })
    expect(res.status).toBe(401)
    expect(telemetry.spans().some((s) => s.attributes['http.response.status_code'] === 401)).toBe(true)
    await noLeak()
  })
})
