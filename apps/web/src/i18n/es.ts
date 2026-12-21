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
    otherSite: (domain: string) => `Otro sitio: se verificó como ${domain}, pero te va a devolver a un sitio distinto.`,
    titleUnverified: 'Conectar un asistente a Afterm.at',
    unverifiedNote: 'Sin verificar: este nombre lo eligió la app, Afterm.at no lo comprobó',
    calledBy: (name: string) => `La app se presenta como ${name} (nombre dado por la app).`,
    sendsTo: { before: 'Te va a devolver a ', after: '. Ahí es donde va el acceso.' },
    allow: 'Permitir',
    deny: 'Rechazar',
    expired: 'Esta solicitud venció. Volvé a empezar la conexión desde tu asistente.'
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
      },
      assistants: { title: 'Funciona con ChatGPT y Claude', text: 'Sumá gastos y mirá saldos pidiéndoselo a tu asistente de IA.' }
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
    manage: 'Administrar grupos',
    noGroups: 'Todavía no tenés grupos. Creá uno o conectá uno en el que ya estés.'
  },
  welcome: {
    title: 'Te damos la bienvenida',
    close: 'Cerrar',
    skip: 'Omitir',
    continue: 'Continuar',
    done: 'Listo',
    steps: { find: 'Encontrá tus grupos', add: 'Agregá un grupo', assistant: 'Usá un asistente' },
    assistantTitle: 'Sumá gastos con solo decirlo',
    assistantText: 'Conectá ChatGPT o Claude una vez y contale qué pagaste.',
    assistantCan: 'Puede sumar gastos y consultar saldos. No puede editar ni borrar nada.',
    showMe: 'Mostrame cómo',
    findTitle: 'Encontrá los grupos en los que ya estás',
    findText: 'Los grupos pueden estar en distintos servidores. Podemos buscar los tuyos y traerlos acá.',
    asking: 'Les estamos preguntando a los otros servidores. Puede tardar hasta 15 segundos.',
    keepGoing: 'Seguir mientras buscamos',
    foundText: 'Conectá los que quieras tener acá. Cada uno abre su servidor en una pestaña nueva, para que lo apruebes.',
    noneText: 'Podés crear uno, o conectar uno con su handle, en el próximo paso.',
    addTitle: 'Agregá un grupo',
    addAgainTitle: '¿Querés agregar otro grupo?',
    addText: 'Creá uno para un viaje o una casa, o conectá uno en el que ya estés.',
    addAgainText: 'O continuá, y agregá más después desde Administrar grupos.',
    ready: (name: string) => `${name} está listo`,
    readyUnnamed: 'Tu grupo está listo',
    startHint: 'Para un viaje, una casa o una cena de siempre',
    connectHint: 'Con su handle o un enlace al grupo',
    back: 'Volver',
    approve: 'Lo vas a aprobar en el servidor del grupo, en una pestaña nueva.'
  },
  manage: {
    title: 'Administrar grupos',
    settings: 'Ajustes'
  },
  tiles: {
    connectHint: '¿No ves tu grupo? Conectalo con su handle.',
    automatic: (domain: string) => `Los grupos alojados en ${domain} te los mostramos automáticamente.`,
    start: 'Creá un grupo nuevo',
    looking: 'Buscando…',
    connect: 'Conectá un grupo',
    input: 'Su handle o un enlace al grupo',
    on: (host: string) => `en ${host}`,
    connectButton: 'Conectar',
    open: 'Abrir',
    alreadyIn: 'Ya está en tus grupos',
    notAGroup: 'Esto no parece un grupo',
    noGroup: (input: string) =>
      `Ningún grupo responde a ${input}. Revisá cómo está escrito, o pedile su handle a alguien del grupo.`,
    unfinished: (host: string, name: string) => `No terminaste de ingresar en ${host}, así que ${name} no quedó conectado.`,
    tryAgain: 'Probá de nuevo',
    notMember: (name: string) => `No estás en ${name}.`,
    notReady: (name: string) => `${name} se creó, pero todavía no está listo.`,
    footnote: 'Conectar abre el servidor del grupo en una pestaña nueva, para que lo apruebes.',
    nothingAdded: 'No se agrega nada al grupo.'
  },
  approval: {
    taking: (host: string) => `Te estamos llevando a ${host}…`,
    takingUnnamed: 'Te estamos llevando al servidor del grupo…',
    connected: (name: string) => `${name} quedó conectado`,
    connectedUnnamed: 'Tu grupo quedó conectado',
    notConnected: 'El grupo no quedó conectado',
    closeTab: 'Podés cerrar esta pestaña.',
    seeAfterm: 'Volvé a Afterm.at para probar de nuevo.',
    goTo: 'Ir a Afterm.at',
    waiting: 'Esperando que lo apruebes en la otra pestaña',
    openAgain: 'Abrir de nuevo',
    cancel: 'Cancelar',
    blocked: 'La pestaña nueva no está abierta.',
    openHost: 'Abrir el servidor del grupo',
    unsure: 'Revisá tu grupo en Afterm.at',
    unsureText: 'Afterm.at te muestra si quedó conectado.'
  },
  found: {
    offerTitle: 'Encontrá tus grupos en otros servidores',
    offerText:
      'Les vamos a preguntar a todos los servidores de grupos que conocemos, incluidos los que se sumen más adelante, en qué grupos estás. Cada servidor va a ver la dirección de tu cuenta (DID), aunque no tengas grupos ahí. Podés desactivarlo en Ajustes.',
    find: 'Buscar mis grupos',
    title: 'Encontrados en otros servidores',
    searching: 'Buscando tus grupos…',
    wait: 'Puede tardar hasta 15 segundos.',
    foundTitle: (count: number) => `Encontramos ${count} de tus grupos`,
    showMore: (count: number) => `Mostrar ${count} más`,
    none: 'No encontramos otros grupos',
    connected: 'Conectado',
    retry: 'Probá de nuevo',
    incomplete: 'Algunos servidores no respondieron. Igual podés conectar un grupo con su handle.'
  },
  newGroup: {
    title: 'Creá un grupo',
    intro: 'El grupo tiene su propio handle y lleva su propio registro privado. Cuando exista, podés invitar gente.',
    name: 'Nombre del grupo',
    namePlaceholder: 'Viaje a Bariloche',
    handle: 'Handle',
    handlePlaceholder: 'viaje-a-bariloche',
    handleHint: 'Minúsculas, números y guiones',
    submit: 'Crear el grupo',
    waitingTitle: (name: string) => `${name} se creó`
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
    connect: 'Conectar',
    settings: 'Ajustes del grupo'
  },
  groupSettings: {
    didTitle: 'DID del grupo',
    didHint: 'La dirección permanente del grupo en la Atmosphere. No cambia aunque el grupo cambie de nombre o de servidor.',
    copy: 'Copiar',
    copied: 'Copiado',
    manageTitle: 'Administrar en el servidor del grupo',
    manageHint: 'Los miembros, roles, reglas y la moderación viven en el servidor del grupo. Su consola se abre en otra pestaña.',
    manage: 'Abrir consola',
    leave: 'Salir del grupo',
    leaveTitle: (name: string) => `¿Salir de ${name}?`,
    leaveBody: 'Vas a salir del grupo en su servidor y va a desaparecer de Afterm.',
    leaveConfirm: 'Salir'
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
    deleteExpenseTitle: '¿Borrar este gasto?',
    deletePaymentTitle: '¿Borrar este pago?',
    deletedNow: 'Borrado por vos · ahora',
    deleteNote: 'No se pierde nada: pasa al historial y los saldos se actualizan.',
    keep: 'Dejarlo',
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
    findTitle: 'Encontrar mis grupos en otros servidores',
    findHint:
      'Les pregunta a todos los servidores de grupos que conocemos en qué grupos estás. Cada servidor ve la dirección de tu cuenta (DID).',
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
    assistantsTitle: 'Asistentes conectados',
    assistantsHint: 'Asistentes a los que dejaste sumar gastos por vos. Desconectá uno para frenarlo.',
    assistantsEmpty: 'Todavía no hay asistentes conectados.',
    assistantName: (name: string, domain: string | null) => (domain ? `${name} · ${domain}` : name),
    assistantDates: (connected: string, lastUsed: string | null) => `Conectado ${connected} · último uso ${lastUsed ?? 'nunca'}`,
    disconnect: 'Desconectar',
    signedInAs: 'Ingresaste como',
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
  assistants: {
    title: 'Usá Afterm.at desde tu asistente de IA',
    lede: 'Conectá ChatGPT o Claude una vez y mantené tus gastos compartidos al día contándole qué pagaste.',
    exampleAsk: 'Sumá 10 € de cerveza a Casa',
    exampleAnswer: 'Listo. Tu saldo en Casa ahora es −30 €.',
    can: 'Un asistente conectado puede listar tus grupos, sumar gastos (repartidos en partes iguales y pagados por vos, salvo que digas otra cosa) y decirte tu saldo. No puede editar ni borrar nada.',
    urlLabel: 'URL del conector',
    copy: 'Copiar',
    copied: 'Copiada',
    copyByHand: 'Seleccionala y copiala',
    beforeTitle: 'Antes de empezar',
    before: 'Abrí en Afterm.at cada grupo que quieras usar y conectalo una vez. El asistente solo puede usar grupos conectados.',
    claudeSteps: [
      'En Claude, abrí Configuración y después Conectores.',
      'Hacé clic en Agregar conector personalizado.',
      'Ponele de nombre Afterm.at, pegá la URL del conector y hacé clic en Agregar.',
      'Hacé clic en Conectar, entrá con tu usuario y aprobá el asistente en la página de Afterm.at.'
    ],
    claudeNote: 'Con el plan gratuito podés agregar un conector personalizado. En los planes Team y Enterprise primero lo agrega para la organización quien la administra.',
    chatgptSteps: [
      'En ChatGPT, abrí Configuración, después Apps y después Configuración avanzada.',
      'Activá el modo desarrollador.',
      'De vuelta en Apps, hacé clic en Crear. Ponele de nombre Afterm.at, pegá la URL del conector y dejá OAuth como autenticación.',
      'Entrá con tu usuario y aprobá el asistente en la página de Afterm.at.'
    ],
    chatgptNote: 'En los espacios Business, Enterprise y Edu, primero un admin tiene que permitir el modo desarrollador.',
    help: 'Ayuda oficial',
    otherTitle: 'Otros asistentes',
    other: 'Cualquier asistente que admita conectores MCP con inicio de sesión OAuth funciona con la misma URL.',
    disconnectBefore: 'Podés desconectar un asistente cuando quieras en ',
    disconnectLink: 'Ajustes → Asistentes conectados',
    disconnectAfter: '. Su acceso se corta al instante.',
    linkLabel: 'Cómo conectarlo'
  },
  support: {
    link: 'Ayuda',
    title: 'Ayuda y soporte',
    intro: [
      '¿Algo no funciona o tenés una pregunta sobre Afterm.at? Escribí a support@afterm.at. Contanos tu usuario, el grupo, qué hiciste y qué pasó, con una captura si tenés. Nunca te vamos a pedir tu contraseña.'
    ],
    sections: [
      {
        title: 'Ingresar',
        blocks: [
          {
            items: [
              'Ingresás con tu cuenta de AT Protocol, como una cuenta de Bluesky: escribí tu usuario (por ejemplo alice.bsky.social) y aprobá Afterm.at en tu proveedor.',
              '¿Te olvidaste la contraseña? Cambiala desde tu proveedor de cuenta (en Bluesky, en bsky.app). Afterm.at nunca la ve ni la guarda.',
              '¿Todavía no tenés cuenta? [Creá una](/signup) con Bluesky, Eurosky u otro proveedor.'
            ]
          }
        ]
      },
      {
        title: 'Grupos',
        blocks: [
          {
            items: [
              'Un grupo al que te invitaron aparece cuando aceptás la invitación.',
              'Abrí cada grupo una vez en Afterm.at para conectarlo. Hasta entonces no se pueden cargar sus gastos y los asistentes no lo pueden usar.',
              'Para corregir un gasto, abrilo en su grupo y editalo o borralo.'
            ]
          }
        ]
      },
      {
        title: 'Asistentes de IA (ChatGPT, Claude)',
        blocks: [
          {
            items: [
              '[Conectá ChatGPT o Claude](/assistants) agregando la URL del conector `https://afterm.at/mcp`.',
              'Si el asistente dice que un grupo no está conectado, abrí ese grupo en Afterm.at, conectalo y volvé a pedírselo.',
              'Si pedís el mismo gasto dos veces en menos de 2 minutos, no se agrega dos veces: el asistente te avisa que ya está y lo vuelve a agregar solo si se lo pedís.',
              'Los asistentes no pueden editar ni borrar gastos. Eso se hace en Afterm.at.',
              'Para frenar un asistente, desconectalo en [Ajustes](/settings), en Asistentes conectados. Cerrar sesión no lo desconecta.'
            ]
          }
        ]
      },
      {
        title: 'Tus datos',
        blocks: [
          {
            text: 'La [política de privacidad](/privacy) explica qué guarda Afterm.at. Para que borremos tus datos, escribí a privacy@afterm.at.'
          }
        ]
      }
    ]
  },
  privacy: {
    link: 'Privacidad',
    title: 'Política de privacidad',
    updated: 'Última actualización: 19 de diciembre de 2026',
    intro: [
      'Afterm.at es una app chica para compartir gastos con amigos, gente con la que vivís o grupos de viaje. Esta página explica qué guarda Afterm.at sobre vos, dónde lo guarda, quién más interviene y cómo pedir que lo borremos.',
      'En resumen: Afterm.at guarda solo lo que necesita para llevar los gastos de tus grupos, no muestra publicidad, no te rastrea y no vende ni comparte tus datos.'
    ],
    sections: [
      {
        title: 'Cómo ingresás',
        blocks: [
          {
            text: 'Ingresás con una cuenta que ya tenés en la red AT Protocol, como una cuenta de Bluesky. Afterm.at nunca ve tu contraseña. Tu proveedor de cuenta te pide que apruebes a Afterm.at y le da un acceso limitado a lo que la app necesita: tus grupos, tus preferencias de Afterm.at y tu historial privado de Afterm.at.'
          },
          {
            items: [
              'Afterm.at guarda esas sesiones en su servidor para que la app siga funcionando entre una visita y otra.',
              'Una cookie, `afterm_session`, mantiene tu sesión abierta hasta 30 días. Otras dos cookies de corta duración (10 minutos) se usan solo mientras ingresás. No hay otras cookies.',
              'Cerrar sesión termina tu sesión personal y la revoca en tu proveedor de cuenta.'
            ]
          }
        ]
      },
      {
        title: 'Qué guardamos y dónde',
        blocks: [
          { lead: 'En la base de datos de Afterm.at', text: ', en nuestro servidor:' },
          {
            items: [
              'Los gastos y pagos de tus grupos: para qué fue cada uno, la descripción si la hay, el monto y la moneda, la fecha, quién pagó, entre quiénes se dividió y quién lo agregó. También se guarda cada cambio, para que el grupo pueda ver qué se editó y quién lo hizo. Todo el grupo puede ver esto.',
              'Qué gastos confirmaste.',
              'Si conectás un asistente: cuál es, cuándo lo conectaste y cuándo se usó por última vez (ver más abajo).',
              'Si nos pediste encontrar tus grupos en otros servidores.',
              'Que viste la pantalla de bienvenida, y cuándo.'
            ]
          },
          {
            lead: 'En el host de grupos',
            text: ' (group.nbaglivo.dev, un host de Atmosphere Groups que administramos): el nombre de cada grupo, sus miembros, cómo se suma gente y sus invitaciones.'
          },
          { lead: 'En tu propia cuenta', text: ' (tu PDS, a cargo de tu proveedor de cuenta):' },
          {
            items: [
              'Tus preferencias de Afterm.at, como el idioma. Este registro es público, como todo lo que está en tu repositorio público de AT Protocol.',
              'Tu historial privado: una copia de cada gasto en el que participaste, guardada en un espacio privado de tu cuenta que solo podés leer vos y las apps que aprobás.'
            ]
          },
          {
            lead: 'Lo que no guardamos:',
            text: ' tu nombre, tu usuario y tu foto se piden al servicio público de perfiles de Bluesky cuando se los mostramos a tu grupo, y quedan en memoria unos 10 minutos. Nunca se guardan.'
          }
        ]
      },
      {
        title: 'Asistentes (ChatGPT, Claude)',
        blocks: [
          {
            text: 'Podés conectar un asistente de IA, como ChatGPT o Claude, para que agregue gastos por vos. No se comparte nada hasta que apruebes al asistente en una página de Afterm.at.'
          },
          {
            items: [
              'Un asistente conectado puede ver tus grupos, agregarles gastos y consultar tu saldo. No puede borrar ni editar nada, ni ver el historial privado de otras personas, ni hacer nada fuera de Afterm.at.',
              'Afterm.at recibe solo lo que el asistente manda para hacer eso: el grupo, el monto, para qué fue y entre quiénes se divide. Lo que le decís al asistente, y cómo se guarda, depende de quien lo ofrece y lo cubre su propia política de privacidad.',
              'Guardamos un registro de la conexión (el nombre del asistente, cuándo lo conectaste y cuándo se usó por última vez) y sus tokens de acceso. Los tokens se guardan solo cifrados (hasheados).',
              'Podés desconectar un asistente cuando quieras en Ajustes, en Asistentes conectados. Su acceso se corta en el momento. Cerrar sesión en Afterm.at no desconecta tus asistentes.'
            ]
          }
        ]
      },
      {
        title: 'Encontrar tus grupos en otros servidores',
        blocks: [
          {
            items: [
              'Esto está desactivado hasta que lo actives, en la pantalla de bienvenida, en Administrar grupos o en Ajustes.',
              'Cuando está activado, Afterm.at les pregunta a todos los servidores de grupos de nuestro directorio público de grupos (directory.nbaglivo.dev) en qué grupos estás. Los servidores los administra otra gente, y pueden sumarse servidores nuevos a la lista. Cada uno ve la dirección de tu cuenta (DID), aunque no tengas grupos ahí.',
              'Guardamos si lo activaste. Los grupos que encontramos quedan en memoria hasta una hora y nunca se escriben. Al desactivarlo se borran en el momento.'
            ]
          }
        ]
      },
      {
        title: 'Lo que no hacemos',
        blocks: [
          {
            items: [
              'Nada de publicidad, analíticas ni scripts de rastreo.',
              'No vendemos, alquilamos ni compartimos tus datos con nadie para que los use para sí.',
              'No usamos tus datos para entrenar modelos de IA.'
            ]
          },
          {
            lead: 'Registros del servidor.',
            text: ' Para que el servicio funcione y sea seguro, nuestro servidor registra eventos técnicos, por ejemplo que una cuenta conectó un asistente o que un asistente agregó un gasto y si salió bien. Esos registros nunca incluyen para qué fue un gasto, montos ni tokens de acceso. Nuestro servidor web también puede registrar direcciones IP y las páginas pedidas. Estos registros técnicos, incluidos los rastros de cómo se atendió cada pedido, se guardan en nuestros propios servidores durante 14 días.'
          }
        ]
      },
      {
        title: 'Quién más maneja tus datos',
        blocks: [
          {
            items: [
              { lead: 'Hetzner Online', text: ', nuestro proveedor de hosting. Nuestros servidores están en Núremberg, Alemania.' },
              {
                lead: 'Tu proveedor de cuenta',
                text: ' (por ejemplo Bluesky), que guarda tu cuenta, tus preferencias y tu historial privado según su propia política de privacidad.'
              },
              {
                lead: 'El servicio público de perfiles de Bluesky',
                text: ', al que le pedimos los nombres y las fotos de la gente de tus grupos.'
              },
              {
                lead: 'Quien ofrece tu asistente',
                text: ', como OpenAI o Anthropic, solo si conectás un asistente.'
              },
              {
                lead: 'Otros servidores de grupos',
                text: ', pero solo si activás la búsqueda de tus grupos o conectás un grupo que vive en uno.'
              }
            ]
          }
        ]
      },
      {
        title: 'Cuánto tiempo, y cómo borrarlo',
        blocks: [
          {
            items: [
              {
                lead: 'Los gastos y pagos',
                text: ' se guardan mientras exista su grupo, porque el resto de los miembros los necesita para saldar cuentas. Si dejás un grupo, los gastos en los que participaste quedan en sus registros.'
              },
              { lead: 'Las sesiones', text: ' duran hasta que cerrás sesión o vencen.' },
              { lead: 'Las conexiones de asistentes', text: ' duran hasta que las desconectás.' },
              { lead: 'Copias de seguridad:', text: ' hacemos una copia de la base de datos por día y guardamos las últimas 14.' },
              {
                lead: 'En tu propia cuenta',
                text: ', tus preferencias y tu historial privado son tuyos: los podés borrar desde tu proveedor de cuenta.'
              }
            ]
          },
          {
            text: 'Para que borremos tus datos de Afterm.at, escribí a privacy@afterm.at. Vamos a borrar lo que podamos en un plazo de 30 días. Si un gasto es compartido con otras personas, podemos quitar tu nombre, pero el grupo conserva los montos que necesita para saldar cuentas.'
          }
        ]
      },
      {
        title: 'Tus derechos',
        blocks: [
          {
            text: 'Podés pedirnos qué datos tenemos sobre vos, que los corrijamos, una copia o que los borremos. Si estás en la Unión Europea o en el Reino Unido, también tenés derecho a oponerte y a presentar un reclamo ante tu autoridad de protección de datos.'
          }
        ]
      },
      {
        title: 'Cambios',
        blocks: [
          {
            text: 'Si esta política cambia, vamos a actualizar la fecha de arriba. Si el cambio es importante, también lo vamos a avisar en la app.'
          }
        ]
      },
      { title: 'Contacto', blocks: [{ text: 'Consultas sobre privacidad: privacy@afterm.at.' }] }
    ]
  },
  errors: {
    Error: 'Algo salió mal. Probá de nuevo.',
    LoginFailed: 'No se pudo ingresar. Probá de nuevo.',
    GroupFailed: 'No se pudo preparar el grupo. Probá de nuevo.',
    GroupSignIn: 'No terminaste de ingresar en el servidor del grupo, así que no quedó conectado.',
    GroupNotReady: 'Tu grupo nuevo se creó, pero todavía no está listo.',
    InternalError: 'Algo salió mal. Probá de nuevo.',
    AuthRequired: 'Tu sesión terminó. Volvé a ingresar.',
    InvalidName: 'Ponele al grupo un nombre de hasta 64 caracteres',
    InvalidHandle: 'No encontramos esa cuenta',
    InvalidGroupHandle: 'Usá minúsculas, números y guiones',
    HandleTaken: 'Ese handle ya está en uso. Probá con otro.',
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
