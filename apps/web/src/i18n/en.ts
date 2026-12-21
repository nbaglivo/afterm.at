import { plural } from './plural.ts';

export type Params = Record<string, string | number>;

/** Text for plain document pages: `code` in backticks, [words](/path) for an in-app link, and an @afterm.at address becomes a mail link. */
export type DocLine = string | { lead: string; text: string };
export type DocBlock = { text: string } | { lead: string; text: string } | { items: DocLine[] };
export type DocSection = { title: string; blocks: DocBlock[] };
const n = (count: number, one: string, other: string) => plural('en', count, { one, other });

/** The source dictionary: every other language has exactly these keys. */
export const en = {
  common: {
    you: 'You',
    and: 'and',
    cancel: 'Cancel',
    save: 'Save',
    groups: 'Groups',
    overview: 'Overview',
    addExpense: 'Add expense',
    settleUp: 'Settle up',
    startOne: 'Start one',
    newExpense: 'New expense',
    newGroup: 'New group',
    amount: 'Amount',
    currency: 'Currency',
    paidBy: 'Paid by',
    animations: 'Animations',
    loading: 'Loading',
    loadingApp: 'Loading Afterm.at',
    loadingGroups: 'Loading groups',
    loadingGroup: 'Loading group'
  },
  language: {
    label: 'Language',
    en: 'English',
    es: 'Español'
  },
  authorize: {
    title: (name: string) => `Connect ${name} to Afterm.at`,
    can: 'It will be able to:',
    seeGroups: 'See your groups and balances',
    addExpenses: 'Add expenses as you',
    verified: (name: string, domain: string) => `${name} · verified as ${domain}`,
    otherSite: (domain: string) => `Different site: it was verified as ${domain}, but it will send you back to another site.`,
    titleUnverified: 'Connect an assistant to Afterm.at',
    unverifiedNote: 'Unverified: this name was chosen by the app, not checked by Afterm.at',
    calledBy: (name: string) => `The app calls itself ${name} (name given by the app).`,
    sendsTo: { before: 'It will send you back to ', after: '. That is where the access goes.' },
    allow: 'Allow',
    deny: 'Deny',
    expired: 'This request has expired. Start connecting again from your assistant.'
  },
  login: {
    signIn: 'Sign in',
    createAccount: 'Create an account',
    title: 'A simple way to share expenses with your group',
    lede: { before: 'No ads. No usage limits. Your data stays yours, thanks to the ', after: '.' },
    createTitle: 'Create your account',
    createLede: {
      before: 'Pick a provider. Your account will work on Afterm.at, Bluesky and other apps built on the ',
      after: '.'
    },
    createNote:
      'Choosing one takes you to their site to create your account, then brings you back here signed in. You can switch your handle to your own domain later.',
    promises: {
      noAds: { title: 'No ads', text: 'Nothing to sell you, and nobody watching what you spend.' },
      noLimits: { title: 'No usage limits', text: 'As many groups, expenses and friends as you like. No daily caps.' },
      yours: {
        title: 'Your data stays yours',
        before: 'Your expenses live in your own account on the ',
        after: ', and go wherever it goes.'
      },
      assistants: { title: 'Works with ChatGPT and Claude', text: 'Add expenses and check balances by asking your AI assistant.' }
    },
    handle: 'Your handle',
    chooseProvider: 'Choose a provider',
    euroskyWhere: 'eurosky.social, based in the EU',
    otherProvider: 'Other provider',
    otherWhere: 'any AT Protocol host',
    providerAddress: 'Provider address',
    createButton: 'Create account'
  },
  shell: {
    collapse: 'Collapse sidebar',
    expand: 'Expand sidebar',
    main: 'Main',
    settings: 'Settings',
    signOut: 'Sign out'
  },
  home: {
    owedHeadline: (amount: string) => `You're owed ${amount}`,
    oweHeadline: (amount: string) => `You owe ${amount}`,
    square: "You're all square",
    nothing: 'Nothing to split yet',
    across: (count: number) => n(count, 'Across your group', 'Across your {n} groups'),
    people: (count: number) => n(count, '{n} person', '{n} people'),
    pending: (count: number) => n(count, '{n} to confirm', '{n} to confirm'),
    connectToOpen: 'connect to open',
    allSettled: 'all settled up',
    chipOwed: (amount: string) => `you're owed ${amount}`,
    chipOwe: (amount: string) => `you owe ${amount}`,
    owedToYou: 'Owed to you',
    youOwe: 'You owe',
    spentIn: (month: string) => `Spent together in ${month}`,
    invites: 'Invites',
    invitedYou: 'invited you',
    accept: 'Accept',
    yourGroups: 'Your groups',
    manage: 'Manage groups',
    noGroups: 'No groups yet. Start one, or connect one you’re in.'
  },
  welcome: {
    title: 'Welcome',
    close: 'Close',
    skip: 'Skip',
    continue: 'Continue',
    done: 'Done',
    steps: { find: 'Find your groups', add: 'Add a group', assistant: 'Use an assistant' },
    assistantTitle: 'Add expenses by just saying so',
    assistantText: 'Connect ChatGPT or Claude once, then tell it what you paid.',
    assistantCan: 'It can add expenses and check balances. It can’t edit or delete anything.',
    showMe: 'Show me how',
    findTitle: 'Find the groups you’re already in',
    findText: 'Groups can live on different hosts. We can look for yours and bring them here.',
    asking: 'We’re asking the other hosts. This can take up to 15 seconds.',
    keepGoing: 'Keep going while we look',
    foundText: 'Connect the ones you want here. Each opens its host in a new tab, for you to approve.',
    noneText: 'You can start one, or connect one with its handle, in the next step.',
    addTitle: 'Add a group',
    addAgainTitle: 'Add another group?',
    addText: 'Start one for a trip or a home, or connect one you’re already in.',
    addAgainText: 'Or continue, and add more later from Manage groups.',
    ready: (name: string) => `${name} is ready`,
    readyUnnamed: 'Your group is ready',
    startHint: 'For a trip, a home or a regular dinner',
    connectHint: 'With its handle or a link to it',
    back: 'Back',
    approve: 'You’ll approve it on the group’s host, in a new tab.'
  },
  manage: {
    title: 'Manage groups',
    settings: 'Settings'
  },
  tiles: {
    connectHint: 'Don’t see your group? Connect it with its handle.',
    automatic: (domain: string) => `We show you groups hosted on ${domain} automatically.`,
    start: 'Start a new group',
    looking: 'Looking…',
    connect: 'Connect a group',
    input: 'Its handle or a link to it',
    on: (host: string) => `on ${host}`,
    connectButton: 'Connect',
    open: 'Open',
    alreadyIn: 'Already in your groups',
    notAGroup: 'This doesn’t look like a group',
    noGroup: (input: string) =>
      `No group answers to ${input}. Check the spelling, or ask someone in the group for its handle.`,
    unfinished: (host: string, name: string) => `You didn’t finish signing in to ${host}, so ${name} isn’t connected.`,
    tryAgain: 'Try again',
    notMember: (name: string) => `You’re not in ${name}.`,
    notReady: (name: string) => `${name} was created, but it isn’t ready yet.`,
    footnote: 'Connect opens the group’s host in a new tab, for you to approve.',
    nothingAdded: 'Nothing is added to the group.'
  },
  approval: {
    taking: (host: string) => `Taking you to ${host}…`,
    takingUnnamed: 'Taking you to the group’s host…',
    connected: (name: string) => `${name} is connected`,
    connectedUnnamed: 'Your group is connected',
    notConnected: 'The group isn’t connected',
    closeTab: 'You can close this tab.',
    seeAfterm: 'Go back to Afterm.at to try again.',
    goTo: 'Go to Afterm.at',
    waiting: 'Waiting for you to approve it in the other tab',
    openAgain: 'Open again',
    cancel: 'Cancel',
    blocked: 'The new tab isn’t open.',
    openHost: 'Open the group’s host',
    unsure: 'Check your group in Afterm.at',
    unsureText: 'Afterm.at shows whether it is connected.'
  },
  found: {
    offerTitle: 'Find your groups on other hosts',
    offerText:
      'We’ll ask every group host we know of, including ones added later, which groups you’re in. Each host will see your account’s address (DID), even if you have no groups there. You can turn this off in Settings.',
    find: 'Find my groups',
    title: 'Found on other hosts',
    searching: 'Looking for your groups…',
    wait: 'This can take up to 15 seconds.',
    foundTitle: (count: number) => `We found ${count} of your groups`,
    showMore: (count: number) => `Show ${count} more`,
    none: 'No other groups found',
    connected: 'Connected',
    retry: 'Try again',
    incomplete: 'Some hosts didn’t answer. You can still connect a group with its handle.'
  },
  newGroup: {
    title: 'Start a group',
    intro: 'The group gets its own handle and keeps its own private ledger. You can invite people once it exists.',
    name: 'Group name',
    namePlaceholder: 'Ski trip',
    handle: 'Handle',
    handlePlaceholder: 'ski-trip',
    handleHint: 'Lowercase letters, digits and hyphens',
    submit: 'Create a group',
    waitingTitle: (name: string) => `${name} was created`
  },
  group: {
    admins: (count: number) => n(count, 'admin', 'admins'),
    invitePeople: 'Invite people',
    expenses: 'Expenses',
    inviteAria: 'Invite',
    inviteLabel: 'Invite by handle',
    invite: 'Invite',
    invited: (handle: string) => `Invited @${handle}. They join once they accept.`,
    connectTitle: 'Connect this group',
    connectText: 'Connect this group to Afterm.at to see its ledger. The group host asks you to approve it.',
    connect: 'Connect',
    settings: 'Group settings'
  },
  groupSettings: {
    didTitle: 'Group DID',
    didHint: 'The group’s permanent address on the Atmosphere. It stays the same if the group changes its name or host.',
    copy: 'Copy',
    copied: 'Copied',
    manageTitle: 'Manage on the group host',
    manageHint: 'Members, roles, rules and moderation live on the group host. Its console opens in a new tab.',
    manage: 'Open console',
    leave: 'Leave group',
    leaveTitle: (name: string) => `Leave ${name}?`,
    leaveBody: 'You’ll leave the group on its host and it will disappear from Afterm.',
    leaveConfirm: 'Leave'
  },
  ledger: {
    empty: 'Nothing here yet. Add the first expense.',
    date: 'Date',
    what: 'What',
    total: 'Total',
    yourSide: 'Your side',
    deleted: 'deleted',
    edited: 'edited',
    status: { unconfirmed: 'Unconfirmed', changed: 'Changed', removed: 'Removed' },
    confirm: 'Confirm',
    acknowledge: 'Acknowledge',
    waitingOn: (names: string) => `Waiting on: ${names}`,
    /** A payment; a null name is you. */
    paid: (from: string | null, to: string | null) => `${from ?? 'You'} paid ${to ?? 'you'}`,
    side: {
      lent: 'you lent',
      justYou: 'just you',
      owe: 'you owe',
      notInvolved: 'not involved',
      paid: 'you paid',
      got: 'you got'
    }
  },
  balances: {
    aria: 'Balances',
    yours: 'Your balance in this group',
    allSquare: 'All square',
    owedHere: "You're owed in this group",
    oweHere: 'You owe in this group',
    owesYou: (name: string) => `${name} owes you`,
    youOwe: (name: string) => `You owe ${name}`,
    betweenOthers: 'Between the others',
    pays: (from: string, to: string) => `${from} pays ${to}`
  },
  settle: {
    paysYou: (name: string) => `${name} pays you`,
    youPay: (name: string) => `You pay ${name}`,
    clearsOwedYou: (name: string, group: string) => `Clears everything ${name} owes you in ${group}`,
    clearsYouOwe: (name: string, group: string) => `Clears everything you owe ${name} in ${group}`,
    whoSettling: "Who's settling?",
    owes: 'owes',
    youOwe: 'you owe',
    tallyOnly: 'Afterm.at only keeps the tally. No money moves through the app.',
    record: (amount: string) => `Record ${amount} payment`,
    allSquare: (group: string) => `You're all square in ${group}: nobody owes you, and you owe nobody.`,
    different: 'Record a different payment',
    formTitle: 'Record a payment',
    formSubmit: 'Record payment'
  },
  addExpense: {
    title: 'What did you pay for?',
    formTitle: 'Add an expense',
    submit: 'Save expense',
    pickTitle: 'Which group is it for?',
    noGroups: "You're in no group yet."
  },
  expenseForm: {
    description: 'Description',
    descriptionPlaceholder: 'Dinner, rent, tickets…',
    notes: 'Notes (optional)',
    modes: {
      equal: { label: 'Equally', heading: 'Split equally between' },
      percent: { label: 'By %', heading: 'Split by percentage' },
      absolute: { label: 'By amount', heading: 'Split by amount' }
    },
    count: (count: number, of: number) => `${count} of ${of}`,
    split: 'Split',
    percentOf: (name: string) => `% ${name}`,
    shareOf: (name: string) => `Share ${name}`
  },
  paymentForm: {
    from: 'From',
    to: 'To',
    note: 'Note (optional)'
  },
  item: {
    expenseSummary: (title: string, amount: string, payer: string) => `${title}: ${amount}, paid by ${payer}`,
    paymentSummary: (from: string, to: string, amount: string) => `${from} paid ${to} ${amount}`,
    step: { create: (who: string) => `Created by ${who}`, update: (who: string) => `Edited by ${who}`, delete: (who: string) => `Deleted by ${who}` },
    history: 'History',
    notFound: 'Not found',
    notInLedger: 'This item is not in the ledger',
    payment: 'Payment',
    deletedCrumb: 'Deleted',
    editCrumb: 'Edit',
    deletedNotice: 'This was deleted. It stays in the history.',
    editExpense: 'Edit expense',
    editPayment: 'Edit payment',
    deleteExpenseTitle: 'Delete this expense?',
    deletePaymentTitle: 'Delete this payment?',
    deletedNow: 'Deleted by you · now',
    deleteNote: 'Nothing is erased: it moves to the history and balances update.',
    keep: 'Keep it',
    delete: 'Delete'
  },
  settings: {
    title: 'Settings',
    languageHint: 'Afterm.at shows its text, dates and numbers in this language. Amounts keep their currency’s own format.',
    saved: 'Saved. Your language follows you to other devices.',
    signInAgain: 'Sign in again to save your language. Until then it applies for this visit only.',
    signInAgainButton: 'Sign in again',
    visitOnly: 'For now your language applies for this visit only.',
    moreSoon: 'More languages soon',
    moreComing: 'More languages are coming',
    moreComingNote: 'English and Spanish for now',
    findTitle: 'Find my groups on other hosts',
    findHint: 'Asks every group host we know of which groups you’re in. Each host sees your account’s address (DID).',
    animationsHint: 'Expense bubbles float up behind the overview, and the switches roll.',
    pastTitle: 'Past expenses',
    pastHint: 'Add the expenses you took part in before confirming existed to your personal history.',
    pastButton: 'Add past expenses',
    pastRunning: (added: number, remaining: number) => `Added ${added}, ${remaining} to go…`,
    pastDone: (added: number) => n(added, 'Done. Added {n} expense.', 'Done. Added {n} expenses.'),
    pastSkipped: (count: number) =>
      n(count, "{n} expense from a group you're not connected to couldn't be added.", "{n} expenses from groups you're not connected to couldn't be added."),
    pastFailed: (count: number) =>
      n(count, "{n} expense couldn't be written to your history. Try again later.", "{n} expenses couldn't be written to your history. Try again later."),
    consentText: 'Afterm.at needs your permission to write to your personal history.',
    consentButton: 'Give permission',
    assistantsTitle: 'Connected assistants',
    assistantsHint: 'Assistants you let add expenses for you. Disconnect one to stop it.',
    assistantsEmpty: 'No assistants connected yet.',
    assistantName: (name: string, domain: string | null) => (domain ? `${name} · ${domain}` : name),
    assistantDates: (connected: string, lastUsed: string | null) => `Connected ${connected} · last used ${lastUsed ?? 'never'}`,
    disconnect: 'Disconnect',
    signedInAs: 'Signed in as',
    accountHint: 'Your groups and expenses live in your own account, and go wherever it goes.'
  },
  bubbles: [
    'pizza night',
    'train to Lyon',
    'aperitivo',
    'groceries',
    'Airbnb, two nights',
    'electricity bill',
    'flights to Porto',
    'coffees',
    'taxi home',
    'birthday cake',
    'concert tickets',
    'fuel'
  ],
  assistants: {
    title: 'Use Afterm.at from your AI assistant',
    lede: 'Connect ChatGPT or Claude once, then keep your shared expenses up to date by just telling it what you paid.',
    exampleAsk: 'Add 10 € for beer to Household',
    exampleAnswer: 'Added. Your balance in Household is now −30 €.',
    can: 'A connected assistant can list your groups, add expenses (split equally, paid by you unless you say otherwise) and tell you your balance. It can’t edit or delete anything.',
    urlLabel: 'Connector URL',
    copy: 'Copy',
    copied: 'Copied',
    copyByHand: 'Select and copy it',
    beforeTitle: 'Before you start',
    before: 'Open each group you want to use in Afterm.at and connect it once. The assistant can only use connected groups.',
    claudeSteps: [
      'In Claude, open Settings, then Connectors.',
      'Click Add custom connector.',
      'Name it Afterm.at, paste the connector URL and click Add.',
      'Click Connect, sign in with your handle and approve the assistant on the Afterm.at page.'
    ],
    claudeNote: 'On the Free plan you can add one custom connector. On Team and Enterprise plans an owner adds it for the organization first.',
    chatgptSteps: [
      'In ChatGPT, open Settings, then Apps, then Advanced settings.',
      'Turn on Developer mode.',
      'Back in Apps, click Create. Name it Afterm.at, paste the connector URL and keep OAuth as the authentication.',
      'Sign in with your handle and approve the assistant on the Afterm.at page.'
    ],
    chatgptNote: 'On Business, Enterprise and Edu workspaces an admin has to allow developer mode first.',
    help: 'Official help',
    otherTitle: 'Other assistants',
    other: 'Any assistant that supports MCP connectors with OAuth sign-in works with the same URL.',
    disconnectBefore: 'You can disconnect an assistant any time in ',
    disconnectLink: 'Settings → Connected assistants',
    disconnectAfter: '. Its access stops at once.',
    linkLabel: 'How to connect'
  },
  support: {
    link: 'Help',
    title: 'Help and support',
    intro: [
      "Something not working, or a question about Afterm.at? Write to support@afterm.at. Tell us your handle, the group, what you did and what happened, with a screenshot if you have one. We'll never ask for your password."
    ],
    sections: [
      {
        title: 'Signing in',
        blocks: [
          {
            items: [
              'You sign in with your AT Protocol account, such as a Bluesky account: type your handle (for example alice.bsky.social), then approve Afterm.at with your provider.',
              'Forgot your password? Reset it with your account provider (for Bluesky, at bsky.app). Afterm.at never sees or stores it.',
              'No account yet? [Create one](/signup) with Bluesky, Eurosky or another provider.'
            ]
          }
        ]
      },
      {
        title: 'Groups',
        blocks: [
          {
            items: [
              'A group you were invited to shows up once you accept the invite.',
              "Open each group once in Afterm.at to connect it. Until then its expenses can't be loaded, and assistants can't use it.",
              'To fix a wrong expense, open it in its group and edit or delete it.'
            ]
          }
        ]
      },
      {
        title: 'AI assistants (ChatGPT, Claude)',
        blocks: [
          {
            items: [
              '[Connect ChatGPT or Claude](/assistants) by adding the connector URL `https://afterm.at/mcp`.',
              "If the assistant says a group isn't connected, open that group in Afterm.at and connect it, then ask again.",
              "Asking twice for the same expense within 2 minutes doesn't add it twice: the assistant says it's already there, and adds it again only if you tell it to.",
              "Assistants can't edit or delete expenses. Do that in Afterm.at.",
              "To stop an assistant, disconnect it in [Settings](/settings), under Connected assistants. Signing out doesn't disconnect it."
            ]
          }
        ]
      },
      {
        title: 'Your data',
        blocks: [
          {
            text: 'The [privacy policy](/privacy) explains what Afterm.at keeps. To have your data removed, write to privacy@afterm.at.'
          }
        ]
      }
    ] as DocSection[]
  },
  privacy: {
    link: 'Privacy',
    title: 'Privacy policy',
    updated: 'Last updated 19 December 2026',
    intro: [
      'Afterm.at is a small app for sharing expenses with friends, housemates and travel groups. This page explains what Afterm.at keeps about you, where it keeps it, who else is involved and how to get it removed.',
      "The short version: Afterm.at keeps only what it needs to keep your groups' expenses, it shows no ads, it doesn't track you, and it doesn't sell or share your data."
    ],
    sections: [
      {
        title: 'Signing in',
        blocks: [
          {
            text: 'You sign in with an account you already have on the AT Protocol network, such as a Bluesky account. Afterm.at never sees your password. Your account provider asks you to approve Afterm.at, and gives it access limited to what the app needs: your groups, your Afterm.at preferences and your private Afterm.at history.'
          },
          {
            items: [
              'Afterm.at keeps those sign-in sessions on its server so the app keeps working between visits.',
              'A cookie, `afterm_session`, keeps you signed in for up to 30 days. Two short-lived cookies (10 minutes) are used only while you sign in. There are no other cookies.',
              'Signing out ends your personal session and revokes it with your account provider.'
            ]
          }
        ]
      },
      {
        title: 'What we keep and where',
        blocks: [
          { lead: "In Afterm.at's database", text: ', on our server:' },
          {
            items: [
              'The expenses and payments in your groups: what each was for, any description, the amount and currency, the date, who paid, who shared it and who added it. Every change is kept too, so a group can see what was edited and by whom. Everyone in the group can see these.',
              'Which expenses you have confirmed.',
              'If you connect an assistant: which assistant, when you connected it and when it was last used (see below).',
              'Whether you asked us to find your groups on other hosts.',
              'That you have seen the welcome screen, and when.'
            ]
          },
          {
            lead: 'On the group host',
            text: " (group.nbaglivo.dev, an Atmosphere Groups host we run): each group's name, its members, its join settings and its invites."
          },
          { lead: 'On your own account', text: ' (your PDS, run by your account provider):' },
          {
            items: [
              'Your Afterm.at preferences, such as your language. This record is public, like everything else in your public AT Protocol repository.',
              'Your private history: a copy of each expense you took part in, kept in a private space on your account that only you and apps you approve can read.'
            ]
          },
          {
            lead: 'Not kept:',
            text: " your name, handle and avatar are fetched from Bluesky's public profile service when we show them to your group, and held in memory for about 10 minutes, never written down."
          }
        ]
      },
      {
        title: 'Assistants (ChatGPT, Claude)',
        blocks: [
          {
            text: 'You can connect an AI assistant, such as ChatGPT or Claude, so it can add expenses for you. Nothing is shared until you approve the assistant on an Afterm.at page.'
          },
          {
            items: [
              "A connected assistant can list your groups, add expenses to them and read your balance. It can't delete or edit anything, see other people's private history or act outside Afterm.at.",
              "Afterm.at receives only what the assistant sends to do those things: the group, the amount, what it was for and who shared it. What you say to the assistant, and how it is stored, is up to the assistant's provider and covered by their privacy policy.",
              "We store a record of the connection (the assistant's name, when you connected it and when it was last used) and its access tokens. Tokens are stored only in scrambled (hashed) form.",
              "You can disconnect an assistant at any time in Settings, under Connected assistants. Its access stops at once. Signing out of Afterm.at doesn't disconnect your assistants."
            ]
          }
        ]
      },
      {
        title: 'Finding your groups on other hosts',
        blocks: [
          {
            items: [
              'This is off until you turn it on, in the welcome screen, on Manage groups or in Settings.',
              'When it’s on, Afterm.at asks every group host listed in our public group directory (directory.nbaglivo.dev) which groups you’re in. Hosts are run by other people, and new ones can join the list. Each one sees your account’s address (DID), even if you have no groups there.',
              'We store whether you turned it on. The groups we find are held in memory for up to an hour and never written down. Turning it off clears them at once.'
            ]
          }
        ]
      },
      {
        title: "What we don't do",
        blocks: [
          {
            items: [
              'No ads, no analytics and no tracking scripts.',
              "We don't sell, rent or share your data with anyone for their own use.",
              "We don't use your data to train AI models."
            ]
          },
          {
            lead: 'Server logs.',
            text: ' To keep the service running and safe, our server records technical events, for example that an account connected an assistant or that an assistant added an expense and whether it worked. These records never include what an expense was for, amounts or access tokens. Our web server may also record IP addresses and the pages requested. These technical records, including traces of how each request was handled, are kept on our own servers for 14 days.'
          }
        ]
      },
      {
        title: 'Who else handles your data',
        blocks: [
          {
            items: [
              { lead: 'Hetzner Online', text: ', our hosting provider. Our servers are in Nuremberg, Germany.' },
              {
                lead: 'Your account provider',
                text: ' (for example Bluesky), which holds your account, your preferences and your private history under its own privacy policy.'
              },
              { lead: "Bluesky's public profile service", text: ', which we ask for the names and avatars of people in your groups.' },
              { lead: "Your assistant's provider", text: ', such as OpenAI or Anthropic, but only if you connect an assistant.' },
              { lead: 'Other group hosts', text: ', but only if you turn on finding your groups, or connect a group that lives on one.' }
            ]
          }
        ]
      },
      {
        title: 'How long, and deleting it',
        blocks: [
          {
            items: [
              {
                lead: 'Expenses and payments',
                text: ' stay as long as their group does, because the other members rely on them to settle up. If you leave a group, the expenses you took part in stay in its records.'
              },
              { lead: 'Sign-in sessions', text: ' last until you sign out or they expire.' },
              { lead: 'Assistant connections', text: ' last until you disconnect them.' },
              { lead: 'Backups:', text: ' we take a copy of the database every day and keep the last 14.' },
              {
                lead: 'On your own account',
                text: ', your preferences and private history are yours: you can delete them through your account provider.'
              }
            ]
          },
          {
            text: "To have your data removed from Afterm.at, write to privacy@afterm.at. We'll remove what we can within 30 days. Where an expense is shared with other people, we can remove your name from it, but the group keeps the amounts it needs to settle up."
          }
        ]
      },
      {
        title: 'Your rights',
        blocks: [
          {
            text: 'You can ask us what we hold about you, ask us to correct it, ask for a copy, or ask us to delete it. If you are in the European Union or the UK, you also have the right to object and to complain to your data protection authority.'
          }
        ]
      },
      {
        title: 'Changes',
        blocks: [
          {
            text: "If this policy changes, we'll update the date at the top. For important changes, we'll also say so in the app."
          }
        ]
      },
      { title: 'Contact', blocks: [{ text: 'Questions about privacy: privacy@afterm.at.' }] }
    ] as DocSection[]
  },
  errors: {
    Error: 'Something went wrong. Try again.',
    LoginFailed: 'Signing in did not work. Try again.',
    GroupFailed: 'Setting up the group did not work. Try again.',
    GroupSignIn: 'You didn’t finish signing in to the group’s host, so it isn’t connected.',
    GroupNotReady: 'Your new group was created, but it isn’t ready yet.',
    InternalError: 'Something went wrong. Try again.',
    AuthRequired: 'Your session ended. Sign in again.',
    InvalidName: 'Give the group a name of up to 64 characters',
    InvalidHandle: 'Could not find that account',
    InvalidGroupHandle: 'Use lowercase letters, digits and hyphens',
    HandleTaken: 'That handle is taken. Try another one.',
    InvalidProvider: 'Could not reach that provider',
    SignupUnsupported: "That provider can't create accounts from here. Make one on its site, then sign in.",
    InvalidLanguage: 'Choose English or Español',
    InvalidRequest: 'That request was not valid',
    InvalidRecord: 'That entry could not be saved as it is',
    InvalidInput: 'Check the form and try again',
    NotConnected: 'Connect this group first',
    NotAMember: 'You are not a member of this group.',
    Forbidden: 'Only admins can do that',
    NotFound: 'This item is not in the ledger',
    Deleted: 'Deleted items cannot be edited',
    NotAdmitted: 'The group has not admitted you yet',
    JoinClosed: 'This group is not taking new members',
    ConsentRequired: 'Afterm.at needs your permission to do that.',
    NotAParticipant: 'You did not take part in this expense.',
    Changed: 'This expense changed. Review it and try again.',
    UpstreamFailure: 'The group host did not answer. Try again.',
    TitleRequired: 'A title is required',
    TitleTooLong: (p: Params) => `At most ${p.max} characters`,
    DescriptionTooLong: (p: Params) => `At most ${p.max} characters in the notes`,
    NoteTooLong: (p: Params) => `At most ${p.max} characters in the note`,
    InvalidAmount: 'The amount must be more than zero and not huge',
    NotAnAmount: 'Enter the amount as a number',
    TooManyDecimals: (p: Params) => n(Number(p.decimals), `${p.currency} has {n} decimal`, `${p.currency} has {n} decimals`),
    AmountTooLarge: 'That amount is too large',
    UnknownCurrency: 'Unknown currency',
    PayerNotMember: 'The payer must be a member',
    RecipientNotMember: 'The recipient must be a member',
    RecipientIsPayer: 'The recipient must differ from the payer',
    NoParticipants: 'Pick at least one participant',
    DuplicateParticipant: 'A participant is listed twice',
    ParticipantNotMember: 'Every participant must be a member',
    PercentNotWhole: 'Percentages take up to two decimals',
    PercentsDontAddUp: 'Percentages must add up to exactly 100%',
    PercentDecimals: 'Percentages take up to two decimals',
    SharesNotWhole: 'Shares must be whole amounts in the currency',
    SharesDontAddUp: 'Shares must add up to exactly the total',
    InvalidShare: 'Invalid share for a participant',
    InvalidSplit: 'Invalid split'
  }
};

export type Dict = typeof en;
