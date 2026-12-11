import type { Dict, Params } from './en.ts';
import { plural } from './plural.ts';

const n = (count: number, one: string, other: string) => plural('es', count, { one, other });

/** Rioplatense Spanish, with vos. */
export const es: Dict = {
  common: {
    you: 'Vos',
    and: 'y',
    cancel: 'Cancelar',
    save: 'Guardar',
    groups: 'Grupos',
    overview: 'Resumen',
    addExpense: 'Agregar gasto',
    settleUp: 'Saldar cuentas',
    startOne: 'Creá uno',
    newExpense: 'Nuevo gasto',
    newGroup: 'Nuevo grupo',
    amount: 'Monto',
    currency: 'Moneda',
    paidBy: 'Pagó',
    animations: 'Animaciones',
    loading: 'Cargando',
    loadingApp: 'Cargando Afterm.at',
    loadingGroups: 'Cargando grupos',
    loadingGroup: 'Cargando grupo'
  },
  language: {
    label: 'Idioma',
    en: 'English',
    es: 'Español'
  },
  authorize: {
    title: (name: string) => `Conectar ${name} a Afterm.at`,
    can: 'Va a poder:',
    seeGroups: 'Ver tus grupos y saldos',
    addExpenses: 'Agregar gastos en tu nombre',
    verified: (name: string, domain: string) => `${name} · verificado como ${domain}`,
    unverified: (name: string, redirectHost: string) =>
      `${name} (nombre dado por la app) · te va a devolver a ${redirectHost}`,
    allow: 'Permitir',
    deny: 'Rechazar',
    expired: 'Este pedido venció. Volvé a empezar la conexión desde tu asistente.'
  },
  login: {
    signIn: 'Ingresar',
    createAccount: 'Crear una cuenta',
    title: 'Una forma simple de compartir gastos con tu grupo',
    lede: { before: 'Sin publicidad. Sin límites de uso. Tus datos siguen siendo tuyos, gracias al ', after: '.' },
    createTitle: 'Creá tu cuenta',
    createLede: {
      before: 'Elegí un proveedor. Tu cuenta va a funcionar en Afterm.at, Bluesky y otras apps hechas sobre el ',
      after: '.'
    },
    createNote:
      'Al elegir uno vas a su sitio para crear tu cuenta, y después volvés acá con la sesión iniciada. Más adelante podés cambiar tu handle por tu propio dominio.',
    promises: {
      noAds: { title: 'Sin publicidad', text: 'No tenemos nada para venderte, y nadie mira en qué gastás.' },
      noLimits: { title: 'Sin límites de uso', text: 'Todos los grupos, gastos y amigos que quieras. Sin topes diarios.' },
      yours: {
        title: 'Tus datos siguen siendo tuyos',
        before: 'Tus gastos viven en tu propia cuenta del ',
        after: ', y van a donde vaya ella.'
      }
    },
    handle: 'Tu handle',
    chooseProvider: 'Elegí un proveedor',
    euroskyWhere: 'eurosky.social, con sede en la UE',
    otherProvider: 'Otro proveedor',
    otherWhere: 'cualquier servidor del AT Protocol',
    providerAddress: 'Dirección del proveedor',
    createButton: 'Crear cuenta'
  },
  shell: {
    collapse: 'Contraer la barra lateral',
    expand: 'Expandir la barra lateral',
    main: 'Principal',
    settings: 'Ajustes',
    signOut: 'Salir'
  },
  home: {
    owedHeadline: (amount: string) => `Te deben ${amount}`,
    oweHeadline: (amount: string) => `Debés ${amount}`,
    square: 'Estás al día',
    nothing: 'Todavía no hay nada para dividir',
    across: (count: number) => n(count, 'En tu grupo', 'En tus {n} grupos'),
    people: (count: number) => n(count, '{n} persona', '{n} personas'),
    pending: (count: number) => n(count, '{n} para confirmar', '{n} para confirmar'),
    connectToOpen: 'conectalo para abrirlo',
    allSettled: 'todo saldado',
    chipOwed: (amount: string) => `te deben ${amount}`,
    chipOwe: (amount: string) => `debés ${amount}`,
    owedToYou: 'Te deben',
    youOwe: 'Debés',
    spentIn: (month: string) => `Gastado juntos en ${month}`,
    invites: 'Invitaciones',
    invitedYou: 'te invitó',
    accept: 'Aceptar',
    yourGroups: 'Tus grupos',
    noGroups: 'Todavía no tenés grupos.'
  },
  newGroup: {
    title: 'Creá un grupo',
    intro: 'El grupo tiene su propio handle y lleva su propio registro privado. Cuando exista, podés invitar gente.',
    name: 'Nombre del grupo',
    namePlaceholder: 'Viaje a Bariloche',
    handle: 'Handle',
    handlePlaceholder: 'viaje-a-bariloche',
    handleHint: 'Minúsculas, números y guiones',
    submit: 'Crear el grupo'
  },
  group: {
    admins: (count: number) => n(count, 'admin', 'admins'),
    invitePeople: 'Invitar gente',
    expenses: 'Gastos',
    inviteAria: 'Invitar',
    inviteLabel: 'Invitar por handle',
    invite: 'Invitar',
    invited: (handle: string) => `Invitaste a @${handle}. Entra al grupo cuando acepte.`,
    connectTitle: 'Conectá este grupo',
    connectText: 'Conectá este grupo a Afterm.at para ver sus gastos. El servidor del grupo te va a pedir que lo apruebes.',
    connect: 'Conectar'
  },
  ledger: {
    empty: 'Todavía no hay nada. Agregá el primer gasto.',
    date: 'Fecha',
    what: 'Qué',
    total: 'Total',
    yourSide: 'Tu parte',
    deleted: 'borrado',
    edited: 'editado',
    status: { unconfirmed: 'Sin confirmar', changed: 'Modificado', removed: 'Eliminado' },
    confirm: 'Confirmar',
    acknowledge: 'Dar por visto',
    waitingOn: (names: string) => `Esperando a: ${names}`,
    paid: (from: string | null, to: string | null) =>
      from === null ? `Le pagaste a ${to}` : to === null ? `${from} te pagó` : `${from} le pagó a ${to}`,
    side: {
      lent: 'prestaste',
      justYou: 'solo vos',
      owe: 'debés',
      notInvolved: 'no participás',
      paid: 'pagaste',
      got: 'recibiste'
    }
  },
  balances: {
    aria: 'Saldos',
    yours: 'Tu saldo en este grupo',
    allSquare: 'Al día',
    owedHere: 'Te deben en este grupo',
    oweHere: 'Debés en este grupo',
    owesYou: (name: string) => `${name} te debe`,
    youOwe: (name: string) => `Le debés a ${name}`,
    betweenOthers: 'Entre los demás',
    pays: (from: string, to: string) => `${from} le paga a ${to}`
  },
  settle: {
    paysYou: (name: string) => `${name} te paga`,
    youPay: (name: string) => `Le pagás a ${name}`,
    clearsOwedYou: (name: string, group: string) => `Salda todo lo que ${name} te debe en ${group}`,
    clearsYouOwe: (name: string, group: string) => `Salda todo lo que le debés a ${name} en ${group}`,
    whoSettling: '¿Quién salda?',
    owes: 'te debe',
    youOwe: 'le debés',
    tallyOnly: 'Afterm.at solo lleva la cuenta. Ningún pago pasa por la app.',
    record: (amount: string) => `Registrar pago de ${amount}`,
    allSquare: (group: string) => `Estás al día en ${group}: nadie te debe y no le debés a nadie.`,
    different: 'Registrar otro pago',
    formTitle: 'Registrá un pago',
    formSubmit: 'Registrar pago'
  },
  addExpense: {
    title: '¿Qué pagaste?',
    formTitle: 'Agregá un gasto',
    submit: 'Guardar gasto',
    pickTitle: '¿Para qué grupo es?',
    noGroups: 'Todavía no estás en ningún grupo.'
  },
  expenseForm: {
    description: 'Descripción',
    descriptionPlaceholder: 'Cena, alquiler, entradas…',
    notes: 'Notas (opcional)',
    modes: {
      equal: { label: 'En partes iguales', heading: 'Dividir en partes iguales entre' },
      percent: { label: 'Por %', heading: 'Dividir por porcentaje' },
      absolute: { label: 'Por monto', heading: 'Dividir por monto' }
    },
    count: (count: number, of: number) => `${count} de ${of}`,
    split: 'División',
    percentOf: (name: string) => `% de ${name}`,
    shareOf: (name: string) => `Parte de ${name}`
  },
  paymentForm: {
    from: 'De',
    to: 'Para',
    note: 'Nota (opcional)'
  },
  item: {
    expenseSummary: (title: string, amount: string, payer: string) => `${title}: ${amount}, pagado por ${payer}`,
    paymentSummary: (from: string, to: string, amount: string) => `${from} le pagó ${amount} a ${to}`,
    step: { create: (who: string) => `Creado por ${who}`, update: (who: string) => `Editado por ${who}`, delete: (who: string) => `Borrado por ${who}` },
    history: 'Historial',
    notFound: 'No encontrado',
    notInLedger: 'Esto no está en el registro',
    payment: 'Pago',
    deletedCrumb: 'Borrado',
    editCrumb: 'Editar',
    deletedNotice: 'Esto se borró. Queda en el historial.',
    editExpense: 'Editar gasto',
    editPayment: 'Editar pago',
    confirmDelete: '¿Querés borrarlo? Queda en el historial.',
    delete: 'Borrar'
  },
  settings: {
    title: 'Ajustes',
    languageHint: 'Afterm.at muestra sus textos, fechas y números en este idioma. Los montos mantienen el formato de su moneda.',
    saved: 'Listo. Tu idioma te sigue a otros dispositivos.',
    signInAgain: 'Volvé a ingresar para guardar tu idioma. Hasta entonces vale solo para esta visita.',
    signInAgainButton: 'Volver a ingresar',
    visitOnly: 'Por ahora tu idioma vale solo para esta visita.',
    moreSoon: 'Pronto, más idiomas',
    moreComing: 'Pronto habrá más idiomas',
    moreComingNote: 'Por ahora, inglés y español',
    animationsHint: 'Las burbujas de gastos suben detrás del resumen y los interruptores ruedan.',
    pastTitle: 'Gastos anteriores',
    pastHint: 'Sumá a tu historial personal los gastos en los que participaste antes de que existiera la confirmación.',
    pastButton: 'Sumar gastos anteriores',
    pastRunning: (added: number, remaining: number) => `Se sumaron ${added}, faltan ${remaining}…`,
    pastDone: (added: number) => n(added, 'Listo. Se sumó {n} gasto.', 'Listo. Se sumaron {n} gastos.'),
    pastSkipped: (count: number) =>
      n(count, 'No se pudo sumar {n} gasto de un grupo al que no estás conectado.', 'No se pudieron sumar {n} gastos de grupos a los que no estás conectado.'),
    pastFailed: (count: number) =>
      n(count, 'No se pudo escribir {n} gasto en tu historial. Probá más tarde.', 'No se pudieron escribir {n} gastos en tu historial. Probá más tarde.'),
    consentText: 'Afterm.at necesita tu permiso para escribir en tu historial personal.',
    consentButton: 'Dar permiso',
    accountHint: 'Tus grupos y gastos viven en tu propia cuenta, y van adonde ella vaya.'
  },
  bubbles: [
    'noche de pizza',
    'tren a Rosario',
    'vermú',
    'súper',
    'Airbnb, dos noches',
    'factura de luz',
    'vuelos a Bariloche',
    'cafés',
    'taxi a casa',
    'torta de cumpleaños',
    'entradas del recital',
    'nafta'
  ],
  errors: {
    Error: 'Algo salió mal. Probá de nuevo.',
    LoginFailed: 'No se pudo ingresar. Probá de nuevo.',
    GroupFailed: 'No se pudo preparar el grupo. Probá de nuevo.',
    InternalError: 'Algo salió mal. Probá de nuevo.',
    AuthRequired: 'Tu sesión terminó. Volvé a ingresar.',
    InvalidName: 'Ponele al grupo un nombre de hasta 64 caracteres',
    InvalidHandle: 'No encontramos esa cuenta',
    InvalidGroupHandle: 'Usá minúsculas, números y guiones',
    InvalidProvider: 'No pudimos contactar a ese proveedor',
    SignupUnsupported: 'Ese proveedor no permite crear cuentas desde acá. Creá una en su sitio y después ingresá.',
    InvalidLanguage: 'Elegí English o Español',
    InvalidRequest: 'El pedido no es válido',
    InvalidRecord: 'No se pudo guardar así como está',
    InvalidInput: 'Revisá el formulario y probá de nuevo',
    NotConnected: 'Primero conectá este grupo',
    NotAMember: 'No sos miembro de este grupo.',
    Forbidden: 'Solo los admins pueden hacer eso',
    NotFound: 'Esto no está en el registro',
    Deleted: 'Lo borrado no se puede editar',
    NotAdmitted: 'El grupo todavía no te aceptó',
    JoinClosed: 'Este grupo no está sumando miembros',
    ConsentRequired: 'Afterm.at necesita tu permiso para hacer eso.',
    NotAParticipant: 'No participaste en este gasto.',
    Changed: 'Este gasto cambió. Revisalo y probá de nuevo.',
    UpstreamFailure: 'El servidor del grupo no respondió. Probá de nuevo.',
    TitleRequired: 'Falta la descripción',
    TitleTooLong: (p: Params) => `Como máximo ${p.max} caracteres`,
    DescriptionTooLong: (p: Params) => `Como máximo ${p.max} caracteres en las notas`,
    NoteTooLong: (p: Params) => `Como máximo ${p.max} caracteres en la nota`,
    InvalidAmount: 'El monto tiene que ser mayor que cero y no gigante',
    NotAnAmount: 'Escribí el monto como un número',
    TooManyDecimals: (p: Params) => n(Number(p.decimals), `${p.currency} tiene {n} decimal`, `${p.currency} tiene {n} decimales`),
    AmountTooLarge: 'Ese monto es demasiado grande',
    UnknownCurrency: 'Moneda desconocida',
    PayerNotMember: 'Quien paga tiene que ser miembro',
    RecipientNotMember: 'Quien recibe tiene que ser miembro',
    RecipientIsPayer: 'Quien recibe tiene que ser otra persona',
    NoParticipants: 'Elegí al menos un participante',
    DuplicateParticipant: 'Hay un participante repetido',
    ParticipantNotMember: 'Todos los participantes tienen que ser miembros',
    PercentNotWhole: 'Los porcentajes admiten hasta dos decimales',
    PercentsDontAddUp: 'Los porcentajes tienen que sumar exactamente 100%',
    PercentDecimals: 'Los porcentajes admiten hasta dos decimales',
    SharesNotWhole: 'Las partes tienen que ser montos enteros de la moneda',
    SharesDontAddUp: 'Las partes tienen que sumar exactamente el total',
    InvalidShare: 'Hay una parte inválida',
    InvalidSplit: 'La división no es válida'
  }
};
