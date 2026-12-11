import { plural } from './plural.ts';

export type Params = Record<string, string | number>;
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
      }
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
    noGroups: 'No groups yet.'
  },
  newGroup: {
    title: 'Start a group',
    intro: 'The group gets its own handle and keeps its own private ledger. You can invite people once it exists.',
    name: 'Group name',
    namePlaceholder: 'Ski trip',
    handle: 'Handle',
    handlePlaceholder: 'ski-trip',
    handleHint: 'Lowercase letters, digits and hyphens',
    submit: 'Create a group'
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
    connect: 'Connect'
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
    confirmDelete: 'Delete this? It stays in the history.',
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
  errors: {
    Error: 'Something went wrong. Try again.',
    LoginFailed: 'Signing in did not work. Try again.',
    GroupFailed: 'Setting up the group did not work. Try again.',
    InternalError: 'Something went wrong. Try again.',
    AuthRequired: 'Your session ended. Sign in again.',
    InvalidName: 'Give the group a name of up to 64 characters',
    InvalidHandle: 'Could not find that account',
    InvalidGroupHandle: 'Use lowercase letters, digits and hyphens',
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
