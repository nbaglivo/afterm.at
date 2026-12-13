import {
  type AuthInfo,
  type CallToolResult,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  bearerAuthChallengeResponse,
  createMcpHandler,
  verifyBearerToken
} from '@modelcontextprotocol/server';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import { Hono } from 'hono';
import * as z from 'zod';
import type { OAuthStore } from '../oauth/store.ts';
import { reportError } from '../telemetry/errors.ts';
import { log } from '../telemetry/log.ts';
import { mcpToolCalls } from '../telemetry/metrics.ts';
import { withSensitiveScope } from '../telemetry/redact.ts';
import {
  type AddedExpense,
  type Balance,
  type GroupListing,
  type Money,
  type PersonRef,
  type ToolDeps,
  type ToolError,
  addExpense,
  getBalance,
  listGroups
} from './tools.ts';

export type McpDeps = { store: OAuthStore; tools: ToolDeps; resource: string; issuer: string };

const SCOPE = 'expenses';

const nameOf = (p: PersonRef) => p.displayName ?? (p.handle ? `@${p.handle}` : p.did);
const moneyText = (balance: Money[], fallback: string) => (balance.length ? balance.map((m) => m.text).join(', ') : fallback);

function addedText(out: AddedExpense): string {
  const { expense, group } = out;
  const what = `"${expense.title}" (${expense.amount.text}) to ${group.name}, split among ${expense.participants.length}.`;
  const zero = `0.00 ${expense.amount.currency}`;
  const lead = out.status === 'duplicate' ? `Already added just now: ${what}` : `Added ${what}`;
  const text = `${lead} Your balance there: ${moneyText(out.balance, zero)}.`;
  return out.historyNote ? `${text} ${out.historyNote}` : text;
}

function balanceText(out: Balance): string {
  const lines = [
    out.balance.length ? `Your balance in ${out.group.name}: ${moneyText(out.balance, '')}.` : `You are settled up in ${out.group.name}.`
  ];
  for (const t of out.transfers) lines.push(`${nameOf(t.from)} pays ${nameOf(t.to)} ${t.amount.text}.`);
  return lines.join('\n');
}

function groupsText(groups: GroupListing[]): string {
  if (!groups.length) return 'No groups found.';
  return groups
    .map((g) => {
      const label = g.handle ? `${g.name} (${g.handle})` : g.name;
      if (!g.connected) return `- ${label}: not connected to Afterm.at yet; open ${g.url} to connect it.`;
      const members = g.members?.length ? `; members ${g.members.map(nameOf).join(', ')}` : '';
      const currency = g.usualCurrency ? `; usually ${g.usualCurrency}` : '';
      return `- ${label}${members}${currency}`;
    })
    .join('\n');
}

type Outcome = { ok: true } | ToolError;

function result<T extends Outcome>(out: T, text: (ok: Exclude<T, ToolError>) => string): CallToolResult {
  if (!out.ok) return { isError: true, content: [{ type: 'text', text: out.message }], structuredContent: out };
  return { content: [{ type: 'text', text: text(out as Exclude<T, ToolError>) }], structuredContent: out as Record<string, unknown> };
}

/** The group a result is about: the group acted on, or the one group a NotConnected or NotAMember error names. */
function groupOf(out: Outcome): string {
  if ('group' in out && out.group && typeof out.group === 'object') return (out.group as { id: string }).id;
  if (!out.ok && (out.code === 'NotConnected' || out.code === 'NotAMember')) return out.candidates?.[0]?.id ?? '-';
  return '-';
}

const outcomeOf = (out: Outcome) => (!out.ok ? out.code : 'status' in out && out.status === 'duplicate' ? 'duplicate' : 'ok');

const userOf = (authInfo: AuthInfo | undefined): string => {
  const user = authInfo?.extra?.user;
  if (typeof user !== 'string') throw new Error('No user on the request');
  return user;
};

/** Runs one tool for the request's user in its own span and logs one line, without titles or amounts. */
async function run<T extends Outcome>(
  tool: string,
  authInfo: AuthInfo | undefined,
  fn: (user: string) => Promise<T>,
  text: (ok: Exclude<T, ToolError>) => string
): Promise<CallToolResult> {
  const user = userOf(authInfo);
  return tracer.startActiveSpan(`mcp.tool ${tool}`, { attributes: { 'mcp.tool': tool, 'user.id': user } }, (span) =>
    withSensitiveScope(async () => {
      try {
        let out: T;
        try {
          out = await fn(user);
        } catch (e) {
          reportError('mcp.tool', e, { tool, user });
          span.setStatus({ code: SpanStatusCode.ERROR });
          span.setAttribute('mcp.outcome', 'InternalError');
          mcpToolCalls.add(1, { tool, outcome: 'InternalError' });
          return { isError: true, content: [{ type: 'text', text: 'Something went wrong in Afterm.at; try again in a moment.' }] } satisfies CallToolResult;
        }
        const outcome = outcomeOf(out);
        const group = groupOf(out);
        if (group !== '-') span.setAttribute('group', group);
        span.setAttribute('mcp.outcome', outcome);
        mcpToolCalls.add(1, { tool, outcome });
        log.info('mcp.tool', { tool, user, group, outcome });
        return result(out, text);
      } finally {
        span.end();
      }
    })
  );
}

const tracer = trace.getTracer('afterm-server');

const UNSURE = 'Call list_groups first when you are unsure which group the person means.';
const group = z.string().describe('The group: its name, handle or DID, as list_groups gives them');

function buildServer(d: ToolDeps): McpServer {
  const server = new McpServer({ name: 'afterm-at', version: '1.0.0' });

  server.registerTool(
    'list_groups',
    {
      title: 'List groups',
      description:
        "List the person's Afterm.at groups, with members and usual currency for connected ones. Call this when you are unsure of a group's name, or to find who is in a group.",
      inputSchema: z.object({ query: z.string().optional().describe('Part of a group name or handle, to filter by') }),
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    async ({ query }, ctx) =>
      run('list_groups', ctx.http?.authInfo, (user) => listGroups(d, user, query), (out) => groupsText(out.groups))
  );

  server.registerTool(
    'add_expense',
    {
      title: 'Add expense',
      description: [
        "Add a shared expense to one of the person's Afterm.at groups.",
        UNSURE,
        'By default the person paid and the expense is split equally among all members.',
        'Pass participants only when the person named the people who share it, and paidBy only when someone else paid.',
        'If the result has status "duplicate", the same expense was just added: send allowDuplicate only after the person confirms they want a second identical expense.',
        'Tell the person their new balance from the result.'
      ].join(' '),
      inputSchema: z.object({
        group,
        title: z.string().describe('What it was for, e.g. "Groceries"'),
        amount: z.string().describe("Decimal amount in the currency's units, digits only, e.g. 12.50"),
        currency: z.string().optional().describe("ISO 4217 code, e.g. EUR; defaults to the group's usual currency"),
        paidBy: z.string().optional().describe("Who paid, by handle or DID; defaults to the person"),
        participants: z
          .array(z.string())
          .optional()
          .describe('Who shares it, by handle or DID; only when the person named them. Defaults to every member'),
        allowDuplicate: z
          .boolean()
          .optional()
          .describe('Only after the person confirms they want a second identical expense')
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    async (input, ctx) => run('add_expense', ctx.http?.authInfo, (user) => addExpense(d, user, input), addedText)
  );

  server.registerTool(
    'get_balance',
    {
      title: 'Get balance',
      description: `Show the person's balance in one Afterm.at group and the payments that would settle it. ${UNSURE}`,
      inputSchema: z.object({ group }),
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    async (input, ctx) => run('get_balance', ctx.http?.authInfo, (user) => getBalance(d, user, input), balanceText)
  );

  return server;
}

/** The MCP endpoint: stateless, one server per request, behind an access token for `resource`. */
export function mcpRoutes({ store, tools, resource, issuer }: McpDeps): Hono {
  const app = new Hono();
  const origin = new URL(issuer).origin;
  const resourceMetadataUrl = `${issuer}/.well-known/oauth-protected-resource/mcp`;
  const challenge = `Bearer resource_metadata="${resourceMetadataUrl}", scope="${SCOPE}"`;
  const handler = createMcpHandler(() => buildServer(tools));

  const verifier = {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      const grant = store.verifyAccess(token);
      if (!grant || !URL.canParse(grant.resource)) throw new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid or expired token');
      return {
        token,
        clientId: grant.clientId,
        scopes: grant.scope.split(' ').filter(Boolean),
        expiresAt: Math.floor(grant.expiresAt / 1000),
        resource: new URL(grant.resource),
        extra: { user: grant.user }
      };
    }
  };
  const options = { verifier, requiredScopes: [SCOPE], resourceMetadataUrl, expectedResource: new URL(resource) };

  app.all('/mcp', async (c) => {
    const from = c.req.header('origin');
    if (from !== undefined && from !== origin) return c.json({ error: 'Forbidden', message: 'Origin not allowed' }, 403);
    let authInfo: AuthInfo;
    try {
      authInfo = await verifyBearerToken(c.req.header('authorization'), options);
    } catch (e) {
      if (e instanceof OAuthError && e.code === OAuthErrorCode.InvalidToken) {
        return c.json(e.toResponseObject(), 401, { 'WWW-Authenticate': challenge });
      }
      return bearerAuthChallengeResponse(e, options);
    }
    return handler.fetch(c.req.raw, { authInfo });
  });

  return app;
}
