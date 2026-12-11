# Advertise the assistant connector, with instructions

Date: 2026-12-11

## Intent

The MCP connector (`https://afterm.at/mcp`, see `2026-12-11-mcp-server-design.md`)
works, but people won't find it: the only mention is one empty-state line at the
bottom of Settings, which assumes they know what a "connector" is and where to
add one. ChatGPT hides custom connectors behind Developer mode, and nothing in
the app says a group must be connected in the web app first.

## Goals

- People learn they can use Afterm.at from ChatGPT or Claude: on the signed-out
  landing page, on Home, and in Settings.
- One page with steps they can follow for each assistant, readable signed out so
  it can be linked from anywhere.
- English and Spanish, like the rest of the app.

## Non-goals

- Changes to the MCP server or the OAuth flow.
- Screenshots of the assistants' UIs (they change too often).
- Syncing the Home card's dismissal across devices.

## Anti-goals

- A nudge that keeps nagging people who already connected an assistant or
  dismissed it.
- Steps that go stale with no way out: each assistant's section links to its
  official help article.

## Approaches

- **Dedicated public `/assistants` page, linked from landing, Home and Settings
  (picked).** One place to keep the steps right; every entry point is a link.
- Expand the Settings section into the full how-to: no new page, but signed-in
  only and still buried.
- Page reachable from Settings only: quieter, but doesn't fix discoverability.

## Design

- **`/assistants` page**, public like `/privacy` (same signed-out layout):
  - Title and one line on what it does, with an example exchange ("Add 10 € for
    beer to Household" → added, your balance now). It can list groups, add
    expenses and read balances; it can't edit or delete anything.
  - The connector URL (`${location.origin}/mcp`) with a Copy button.
  - Before you start: connect each group once in Afterm.at.
  - Claude: Settings → Connectors → Add custom connector → paste the URL → Add →
    Connect → approve on Afterm.at. Free plan allows one custom connector. Team
    and Enterprise: an owner adds it first. Link to Anthropic's help article.
  - ChatGPT: Settings → Apps → Advanced settings → Developer mode on → Create →
    name, URL, OAuth → approve on Afterm.at. Workspace accounts need an admin to
    allow it. Link to OpenAI's help article.
  - Other assistants: any MCP client with OAuth support, same URL.
  - Disconnect any time in Settings → Connected assistants (link; signed-out
    readers get sent to sign in).
- **Landing:** a fourth promise, "Works with ChatGPT and Claude", with a short
  line and a "How to connect" link to `/assistants`.
- **Home card:** "Add expenses by talking to ChatGPT or Claude" linking to
  `/assistants`, with a dismiss button. Hidden once dismissed (`localStorage`,
  like the sidebar and animations) or once any assistant is connected
  (`api.connections()`); hidden while that call hasn't answered, to avoid a flash.
- **Settings:** Connected assistants always shows a "How to connect" link to
  `/assistants`; the empty-state line points there too.
- **README:** the Assistants section links to the page.
- **Tests:** routing of `/assistants` signed in and out, the Home card's hide
  rules, the copy button.

## Left to the builder

- Exact copy and Spanish wording (rioplatense, like the existing `es.ts`).
- Icon for the new promise and the Home card, from the existing icon set.
- Layout of the four promises on narrow and wide screens.
