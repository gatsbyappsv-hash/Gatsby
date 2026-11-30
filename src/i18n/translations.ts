export type Locale = 'es' | 'en';

export interface Translations {
  common: {
    ok: string;
    cancel: string;
    close: string;
    save: string;
    edit: string;
    delete: string;
    back: string;
    yes: string;
    no: string;
    clear: string;
    optional: string;
    none: string;
    noCategory: string;
    noAccount: string;
    noMerchant: string;
    manual: string;
    email: string;
    confirmed: string;
    toReview: string;
    daySingular: string;
    dayPlural: string;
    txSingular: string;
    txPlural: string;
    txShort: string;
  };
  nav: {
    home: string;
    transactions: string;
    budget: string;
    more: string;
    mainNavLabel: string;
    switchLanguageLabel: string;
  };
  screens: {
    home: string;
    transactions: string;
    newTransaction: string;
    editTransaction: string;
    accounts: string;
    budget: string;
    goals: string;
    reports: string;
    review: string;
    settings: string;
    more: string;
  };
  shortcuts: {
    title: string;
    transactions: string;
    accounts: string;
    budget: string;
    categories: string;
    goals: string;
    reports: string;
    review: string;
    backup: string;
    settings: string;
  };
  summary: {
    currentPeriod: string;
    noBudget: string;
    ofBudget: (total: string, percent: number) => string;
    alert100: string;
    alert80: string;
    availableMoney: string;
    daysRemaining: string;
    configureBudget: string;
    addExpense: string;
    backupReminder: string;
    backupNow: string;
    latestFive: string;
    emptyTitle: string;
    emptyHint: string;
    viewAllTransactions: string;
    pendingBadgeLabel: (count: number) => string;
  };
  txForm: {
    amountAria: string;
    keypadAria: string;
    categoryLegend: string;
    allCategories: string;
    noCategoryOption: string;
    saveChanges: string;
    saveTransaction: string;
    hideDetails: string;
    moreDetails: string;
    detailsLegend: string;
    merchantLabel: string;
    merchantPlaceholder: string;
    ruleApplied: (merchant: string, category: string) => string;
    rememberRule: (withAccount: boolean) => string;
    typeLabel: string;
    accountLabel: string;
    noAccountOption: string;
    dateLabel: string;
    timeLabel: string;
    noteLabel: string;
    notePlaceholder: string;
    originLine: string;
    deleteTransaction: string;
    amountRequiredTitle: string;
    amountRequiredMsg: string;
    deleteConfirmTitle: string;
    deleteConfirmMsg: (amount: string) => string;
  };
  txList: {
    searchPlaceholder: string;
    newTransactionAria: string;
    hideFilters: string;
    filters: string;
    filtersActive: string;
    filterLegend: string;
    from: string;
    to: string;
    category: string;
    allFeminine: string;
    account: string;
    type: string;
    allMasculine: string;
    emptyFiltered: string;
    emptyAll: string;
    addTransactionBtn: string;
    reviewTag: string;
  };
  accounts: {
    heading: (count: number) => string;
    newBtn: string;
    editLegend: string;
    newLegend: string;
    nameLabel: string;
    namePlaceholder: string;
    bankLabel: string;
    typeLabel: string;
    last4Label: string;
    holderLabel: string;
    includeInMyExpenses: string;
    includeInMyExpensesState: (included: boolean) => string;
    holderPrefix: string;
    emptyMsg: string;
    addAccountBtn: string;
    nameRequiredTitle: string;
    nameRequiredMsg: string;
    deleteTitle: string;
    deleteMsg: string;
  };
  budget: {
    tabBudget: string;
    tabCategories: string;
    tabRules: (count: number) => string;
    paydaysLegend: string;
    currentPeriodPrefix: string;
    start1Label: string;
    start2Label: string;
    savePaydays: string;
    amountsLegend: string;
    expectedIncome: string;
    totalBudget: string;
    discretionaryLabel: string;
    saveBudget: string;
    discretionaryLegend: string;
    noLimitDefined: string;
    essentialSpentPrefix: string;
    byCategoryLegend: string;
    discretionaryShort: string;
    alert100Short: string;
    alert80Short: string;
    spentPrefix: string;
    noLimit: string;
    limitUsdLabel: string;
    saveAllLimits: string;
    invalidDatesTitle: string;
    invalidDatesMsg: string;
    invalidAmountTitle: string;
    invalidAmountMsg: string;
    invalidCatLimitTitle: string;
    invalidCatLimitMsg: string;
    savedTitle: string;
    savedMsg: string;
    categoriesHeading: (count: number) => string;
    newCategoryBtn: string;
    editCategoryLegend: string;
    newCategoryLegend: string;
    categoryNameLabel: string;
    markDiscretionary: string;
    discretionaryType: string;
    essentialType: string;
    categoryNameRequiredTitle: string;
    categoryNameRequiredMsg: string;
    deleteCategoryTitle: string;
    deleteCategoryMsg: string;
    rulesEmptyTitle: string;
    rulesEmptyHint: string;
    ruleCategoryPrefix: string;
    ruleAccountPrefix: string;
    deleteRuleTitle: string;
    deleteRuleMsg: string;
  };
  goals: {
    heading: (count: number) => string;
    newBtn: string;
    editLegend: string;
    newLegend: string;
    nameLabel: string;
    namePlaceholder: string;
    targetLabel: string;
    emptyTitle: string;
    emptyHint: string;
    createBtn: string;
    addContributionBtn: string;
    noContributions: string;
    contributionLegend: (goalName: string) => string;
    amountUsdLabel: string;
    dateLabel: string;
    noteOptionalLabel: string;
    notePlaceholder: string;
    saveContribution: string;
    requiredTitle: string;
    requiredMsg: string;
    deleteGoalTitle: string;
    deleteGoalMsg: string;
    contribAmountTitle: string;
    contribAmountMsg: string;
    deleteContribTitle: string;
    deleteContribMsg: string;
  };
  reports: {
    prevPeriodAria: string;
    nextPeriodAria: string;
    periodLabel: string;
    comparisonLegend: string;
    thisPeriod: string;
    previousPeriod: string;
    sameAsPrevious: string;
    moreThanPrevious: (diff: string) => string;
    lessThanPrevious: (diff: string) => string;
    byCategoryLegend: string;
    noExpensesPeriod: string;
    topMerchantsLegend: string;
    noMerchantsPeriod: string;
  };
  review: {
    emptyTitle: string;
    emptyMsg: string;
    emptyHint: string;
    pendingBanner: (count: number) => string;
    originPrefix: string;
    missingPrefix: string;
    missingCategory: string;
    missingAccount: string;
    andWord: string;
    categoryLabel: string;
    selectCategory: string;
    accountLabel: string;
    selectAccount: string;
    rememberFor: (merchant: string) => string;
    confirmBtn: string;
    missingFieldsTitle: string;
    missingFieldsMsg: string;
  };
  more: {
    legend: string;
    accountsSub: string;
    goalsSub: string;
    reportsSub: string;
    reviewSub: string;
    settingsSub: string;
  };
  settings: {
    regionLegend: string;
    appLabel: string;
    currencyLabel: string;
    currencyValue: string;
    dateFormatLabel: string;
    dateFormatValue: string;
    timezoneLabel: string;
    languageLabel: string;
    langEs: string;
    langEn: string;
    interfaceLegend: string;
    soundsLabel: string;
    hideInRecentsLabel: string;
    backupReminderLabel: string;
    lastBackupPrefix: string;
    never: string;
    securityLegend: string;
    pinLockPrefix: string;
    pinActive: string;
    pinDisabled: string;
    changePin: string;
    enablePin: string;
    disablePin: string;
    newPinLabel: string;
    confirmPinLabel: string;
    savePin: string;
    biometricLabel: string;
    backupsLegend: string;
    exportJsonBtn: string;
    importJsonBtn: string;
    exportCsvBtn: string;
    dangerLegend: string;
    dangerHint: string;
    wipeAllBtn: string;
    androidOnlyTitle: string;
    androidOnlyMsg: string;
    bioUnavailableTitle: string;
    bioUnavailableMsg: string;
    invalidPinTitle: string;
    invalidPinMsg: string;
    pinMismatchTitle: string;
    pinMismatchMsg: string;
    pinSavedTitle: string;
    pinSavedMsg: string;
    disablePinTitle: string;
    disablePinMsg: string;
    exportedTitle: string;
    exportedMsg: string;
    importConfirmTitle: string;
    importConfirmMsg: string;
    importConfirmBtn: string;
    importedTitle: string;
    importedMsg: string;
    importErrorTitle: string;
    importErrorFallback: string;
    wipe1Title: string;
    wipe1Msg: string;
    wipe1Confirm: string;
    wipe2Title: string;
    wipe2Msg: string;
    wipe2Confirm: string;
    wipe2Cancel: string;
    wipedTitle: string;
    wipedMsg: string;
  };
  lockScreen: {
    titleSuffix: string;
    prompt: string;
    pinAria: string;
    wrongPin: string;
    unlockBtn: string;
    useBiometricBtn: string;
  };
  enums: {
    txType: Record<
      | 'compra'
      | 'retiro'
      | 'transferencia_enviada'
      | 'transferencia_recibida'
      | 'deposito'
      | 'pago_servicio'
      | 'ingreso',
      string
    >;
    accountType: Record<'debito' | 'credito' | 'por_confirmar' | 'ahorro' | 'corriente' | 'efectivo', string>;
    accountHolder: Record<'propia' | 'adicional', string>;
    bank: Record<'BAC' | 'Cuscatlán' | 'Efectivo' | 'Otro', string>;
    systemCategory: Record<string, string>;
  };
}

export const TRANSLATIONS: Record<Locale, Translations> = {
  es: {
    common: {
      ok: 'Aceptar',
      cancel: 'Cancelar',
      close: 'Cerrar',
      save: 'Guardar',
      edit: 'Editar',
      delete: 'Borrar',
      back: 'Volver',
      yes: 'Sí',
      no: 'No',
      clear: 'Limpiar',
      optional: 'Opcional',
      none: 'Ninguno',
      noCategory: 'Sin categoría',
      noAccount: 'Sin cuenta',
      noMerchant: 'Sin comercio',
      manual: 'Manual',
      email: 'Correo',
      confirmed: 'Confirmado',
      toReview: 'Por revisar',
      daySingular: 'día',
      dayPlural: 'días',
      txSingular: 'movimiento',
      txPlural: 'movimientos',
      txShort: 'mov.',
    },
    nav: {
      home: 'Inicio',
      transactions: 'Movimientos',
      budget: 'Presupuesto',
      more: 'Más',
      mainNavLabel: 'Navegación principal',
      switchLanguageLabel: 'Cambiar idioma',
    },
    screens: {
      home: 'Inicio',
      transactions: 'Movimientos',
      newTransaction: 'Registrar gasto',
      editTransaction: 'Editar movimiento',
      accounts: 'Cuentas y tarjetas',
      budget: 'Presupuesto',
      goals: 'Metas de ahorro',
      reports: 'Reportes',
      review: 'Por revisar',
      settings: 'Configuración',
      more: 'Más opciones',
    },
    shortcuts: {
      title: 'Accesos',
      transactions: 'Movimientos',
      accounts: 'Cuentas',
      budget: 'Presupuesto',
      categories: 'Categorías',
      goals: 'Metas',
      reports: 'Reportes',
      review: 'Por revisar',
      backup: 'Respaldo',
      settings: 'Configuración',
    },
    summary: {
      currentPeriod: 'Quincena actual',
      noBudget: 'Sin presupuesto',
      ofBudget: (total, percent) => `de ${total} (${percent} %)`,
      alert100: '100 % o más',
      alert80: '80 % o más',
      availableMoney: 'Dinero disponible',
      daysRemaining: 'Días restantes',
      configureBudget: 'Configurar presupuesto quincenal',
      addExpense: 'Registrar gasto',
      backupReminder: 'Han pasado más de 7 días desde tu último respaldo.',
      backupNow: 'Respaldar',
      latestFive: 'Últimos 5 movimientos',
      emptyTitle: 'Aún no hay movimientos registrados.',
      emptyHint: 'Toca Registrar gasto para anotar tu primer movimiento en pocos toques.',
      viewAllTransactions: 'Ver todos los movimientos',
      pendingBadgeLabel: (count) => `${count} por revisar`,
    },
    txForm: {
      amountAria: 'Monto en dólares',
      keypadAria: 'Teclado numérico',
      categoryLegend: 'Categoría (toca una)',
      allCategories: 'Todas las categorías',
      noCategoryOption: '— Sin categoría (irá a Por revisar) —',
      saveChanges: 'Guardar cambios',
      saveTransaction: 'Guardar movimiento',
      hideDetails: 'Ocultar detalles',
      moreDetails: 'Más detalles',
      detailsLegend: 'Detalles del movimiento',
      merchantLabel: 'Comercio o descripción',
      merchantPlaceholder: '',
      ruleApplied: (merchant, category) => `Regla aplicada para "${merchant}": ${category}.`,
      rememberRule: (withAccount) =>
        `Recordar para este comercio (aplicar categoría${withAccount ? ' y cuenta' : ''} a futuros movimientos)`,
      typeLabel: 'Tipo',
      accountLabel: 'Cuenta o tarjeta',
      noAccountOption: '— Sin cuenta (irá a Por revisar) —',
      dateLabel: 'Fecha',
      timeLabel: 'Hora',
      noteLabel: 'Nota',
      notePlaceholder: 'Opcional...',
      originLine: 'Origen: Manual · Moneda: USD',
      deleteTransaction: 'Eliminar este movimiento',
      amountRequiredTitle: 'Monto requerido',
      amountRequiredMsg: 'Ingresa un monto mayor a $0.00 usando el teclado numérico.',
      deleteConfirmTitle: 'Eliminar movimiento',
      deleteConfirmMsg: (amount) => `¿Seguro que deseas eliminar este movimiento de ${amount}?`,
    },
    txList: {
      searchPlaceholder: 'Buscar por comercio...',
      newTransactionAria: 'Nuevo movimiento',
      hideFilters: 'Ocultar filtros',
      filters: 'Filtros',
      filtersActive: 'Filtros (activos)',
      filterLegend: 'Filtrar movimientos',
      from: 'Desde',
      to: 'Hasta',
      category: 'Categoría',
      allFeminine: 'Todas',
      account: 'Cuenta',
      type: 'Tipo',
      allMasculine: 'Todos',
      emptyFiltered: 'No hay movimientos que coincidan con los filtros.',
      emptyAll: 'Todavía no tienes movimientos.',
      addTransactionBtn: 'Registrar movimiento',
      reviewTag: 'Por revisar',
    },
    accounts: {
      heading: (count) => `Cuentas y tarjetas (${count})`,
      newBtn: '+ Nueva cuenta',
      editLegend: 'Editar cuenta / tarjeta',
      newLegend: 'Nueva cuenta / tarjeta',
      nameLabel: 'Nombre',
      namePlaceholder: '',
      bankLabel: 'Banco',
      typeLabel: 'Tipo',
      last4Label: 'Últimos 4 dígitos (opc.)',
      holderLabel: 'Titular',
      includeInMyExpenses: 'Incluir en mis gastos',
      includeInMyExpensesState: (included) =>
        `Incluir en mis gastos (${included ? 'Sí' : 'No'})`,
      holderPrefix: 'Titular:',
      emptyMsg: 'No tienes cuentas ni tarjetas configuradas.',
      addAccountBtn: 'Agregar cuenta',
      nameRequiredTitle: 'Nombre requerido',
      nameRequiredMsg: 'Escribe un nombre para la cuenta o tarjeta.',
      deleteTitle: 'Eliminar cuenta',
      deleteMsg:
        '¿Eliminar esta cuenta? Los movimientos asociados quedarán sin cuenta y pasarán a Por revisar.',
    },
    budget: {
      tabBudget: 'Presupuesto',
      tabCategories: 'Categorías',
      tabRules: (count) => `Reglas (${count})`,
      paydaysLegend: 'Fechas de quincena',
      currentPeriodPrefix: 'Quincena actual:',
      start1Label: 'Inicio 1 (día)',
      start2Label: 'Inicio 2 (día)',
      savePaydays: 'Guardar fechas de quincena',
      amountsLegend: 'Montos de la quincena (USD)',
      expectedIncome: 'Ingreso esperado',
      totalBudget: 'Presupuesto total',
      discretionaryLabel: 'Gasto discrecional',
      saveBudget: 'Guardar presupuesto',
      discretionaryLegend: 'Gasto discrecional (separado)',
      noLimitDefined: 'Sin límite definido',
      essentialSpentPrefix: 'Esencial/fijo gastado:',
      byCategoryLegend: 'Presupuesto por categoría',
      discretionaryShort: '(Disc.)',
      alert100Short: '¡100 %!',
      alert80Short: '80 %+',
      spentPrefix: 'Gastado:',
      noLimit: 'Sin límite',
      limitUsdLabel: 'Límite USD:',
      saveAllLimits: 'Guardar todos los límites',
      invalidDatesTitle: 'Fechas inválidas',
      invalidDatesMsg: 'Ingresa dos días distintos entre 1 y 31 para iniciar cada quincena.',
      invalidAmountTitle: 'Monto inválido',
      invalidAmountMsg:
        'Verifica que los montos del presupuesto sean valores positivos en USD (máximo 2 decimales).',
      invalidCatLimitTitle: 'Límite de categoría inválido',
      invalidCatLimitMsg: 'Uno de los límites por categoría tiene un formato inválido.',
      savedTitle: 'Presupuesto guardado',
      savedMsg: 'El presupuesto quincenal se actualizó correctamente.',
      categoriesHeading: (count) => `Categorías (${count})`,
      newCategoryBtn: '+ Nueva',
      editCategoryLegend: 'Editar categoría',
      newCategoryLegend: 'Nueva categoría',
      categoryNameLabel: 'Nombre',
      markDiscretionary: 'Contar como gasto discrecional',
      discretionaryType: 'Gasto discrecional',
      essentialType: 'Gasto fijo / esencial',
      categoryNameRequiredTitle: 'Nombre requerido',
      categoryNameRequiredMsg: 'Escribe un nombre para la categoría.',
      deleteCategoryTitle: 'Eliminar categoría',
      deleteCategoryMsg:
        '¿Eliminar esta categoría? Los movimientos que la usaban quedarán sin categoría y pasarán a Por revisar.',
      rulesEmptyTitle: 'Sin reglas de comercio',
      rulesEmptyHint:
        'Al registrar o editar un movimiento con comercio, marca Recordar para este comercio para crear una regla automática.',
      ruleCategoryPrefix: 'Categoría:',
      ruleAccountPrefix: 'Cuenta:',
      deleteRuleTitle: 'Eliminar regla',
      deleteRuleMsg: '¿Eliminar esta regla automática de comercio?',
    },
    goals: {
      heading: (count) => `Metas de ahorro (${count})`,
      newBtn: '+ Nueva meta',
      editLegend: 'Editar meta',
      newLegend: 'Nueva meta de ahorro',
      nameLabel: 'Nombre',
      namePlaceholder: '',
      targetLabel: 'Monto objetivo (USD)',
      emptyTitle: 'Aún no tienes metas de ahorro.',
      emptyHint: 'Crea una meta y registra tus aportes quincenales para ver el avance.',
      createBtn: 'Crear meta',
      addContributionBtn: '+ Aportar',
      noContributions: 'Sin aportes registrados todavía.',
      contributionLegend: (name) => `Registrar aporte — ${name}`,
      amountUsdLabel: 'Monto (USD)',
      dateLabel: 'Fecha',
      noteOptionalLabel: 'Nota (opcional)',
      notePlaceholder: '',
      saveContribution: 'Guardar aporte',
      requiredTitle: 'Datos requeridos',
      requiredMsg: 'Ingresa un nombre y un monto objetivo mayor a $0.00.',
      deleteGoalTitle: 'Eliminar meta',
      deleteGoalMsg: '¿Eliminar esta meta y todos sus aportes registrados?',
      contribAmountTitle: 'Monto requerido',
      contribAmountMsg: 'Ingresa un monto de aporte mayor a $0.00.',
      deleteContribTitle: 'Eliminar aporte',
      deleteContribMsg: '¿Eliminar este aporte de ahorro?',
    },
    reports: {
      prevPeriodAria: 'Quincena anterior',
      nextPeriodAria: 'Quincena siguiente',
      periodLabel: 'Quincena',
      comparisonLegend: 'Comparación con quincena anterior',
      thisPeriod: 'Esta quincena',
      previousPeriod: 'Quincena anterior',
      sameAsPrevious: 'Igual que la quincena anterior',
      moreThanPrevious: (diff) => `+${diff} más`,
      lessThanPrevious: (diff) => `${diff} menos`,
      byCategoryLegend: 'Gasto por categoría',
      noExpensesPeriod: 'No hay gastos registrados en esta quincena.',
      topMerchantsLegend: 'Comercios con más gasto',
      noMerchantsPeriod: 'No hay comercios con gastos en esta quincena.',
    },
    review: {
      emptyTitle: 'Bandeja vacía',
      emptyMsg: 'No hay movimientos pendientes por revisar.',
      emptyHint:
        'Aquí aparecerán los movimientos sin categoría o sin cuenta (y en fases posteriores, los correos que requieran confirmación).',
      pendingBanner: (count) =>
        `${count} ${count === 1 ? 'movimiento incompleto o por revisar' : 'movimientos incompletos o por revisar'}.`,
      originPrefix: 'Origen:',
      missingPrefix: 'Falta:',
      missingCategory: 'sin categoría',
      missingAccount: 'sin cuenta',
      andWord: 'y',
      categoryLabel: 'Categoría',
      selectCategory: '— Seleccionar categoría —',
      accountLabel: 'Cuenta o tarjeta',
      selectAccount: '— Seleccionar cuenta —',
      rememberFor: (merchant) => `Recordar para ${merchant}`,
      confirmBtn: 'Confirmar',
      missingFieldsTitle: 'Datos faltantes',
      missingFieldsMsg: 'Selecciona una categoría y una cuenta para confirmar el movimiento.',
    },
    more: {
      legend: 'Herramientas y módulos',
      accountsSub: 'Débito, crédito, efectivo y tarjetas adicionales',
      goalsSub: 'Objetivos, aportes y progreso por bloques',
      reportsSub: 'Gasto por categoría, comparación quincenal y comercios',
      reviewSub: 'Movimientos incompletos o pendientes de confirmar',
      settingsSub: 'Idioma, PIN, huella, respaldos JSON/CSV y privacidad',
    },
    settings: {
      regionLegend: 'Región, idioma y formato',
      appLabel: 'Aplicación',
      currencyLabel: 'Moneda',
      currencyValue: 'USD (Dólar estadounidense)',
      dateFormatLabel: 'Formato de fecha',
      dateFormatValue: 'DD/MM/AAAA',
      timezoneLabel: 'Zona horaria',
      languageLabel: 'Idioma',
      langEs: 'Español',
      langEn: 'English',
      interfaceLegend: 'Interfaz y privacidad',
      soundsLabel: 'Sonidos retro al interactuar',
      hideInRecentsLabel: 'Ocultar contenido en vista de apps recientes',
      backupReminderLabel: 'Recordatorio semanal de respaldo',
      lastBackupPrefix: 'Último respaldo exportado:',
      never: 'Nunca',
      securityLegend: 'Seguridad al abrir la app',
      pinLockPrefix: 'Bloqueo con PIN:',
      pinActive: 'Activo',
      pinDisabled: 'Desactivado',
      changePin: 'Cambiar PIN',
      enablePin: 'Activar PIN',
      disablePin: 'Desactivar PIN',
      newPinLabel: 'Nuevo PIN (4 a 6 dígitos)',
      confirmPinLabel: 'Confirmar PIN',
      savePin: 'Guardar PIN',
      biometricLabel: 'Usar huella digital (requiere PIN activo y dispositivo Android)',
      backupsLegend: 'Respaldos y exportación',
      exportJsonBtn: 'Exportar respaldo completo (JSON)',
      importJsonBtn: 'Importar respaldo (JSON)',
      exportCsvBtn: 'Exportar movimientos (CSV)',
      dangerLegend: 'Zona de peligro',
      dangerHint:
        'Elimina todos los movimientos, cuentas, presupuesto, reglas y metas guardados en este dispositivo.',
      wipeAllBtn: 'Borrar todos los datos',
      androidOnlyTitle: 'Solo en Android',
      androidOnlyMsg:
        'El desbloqueo con huella digital funciona únicamente en la app instalada en un teléfono Android compatible.',
      bioUnavailableTitle: 'Huella no disponible',
      bioUnavailableMsg: 'Este dispositivo no tiene biometría configurada o compatible.',
      invalidPinTitle: 'PIN inválido',
      invalidPinMsg: 'El PIN debe tener entre 4 y 6 dígitos numéricos.',
      pinMismatchTitle: 'No coincide',
      pinMismatchMsg: 'Ambos campos de PIN deben coincidir exactamente.',
      pinSavedTitle: 'PIN guardado',
      pinSavedMsg: 'Se solicitará tu PIN la próxima vez que abras la aplicación.',
      disablePinTitle: 'Desactivar PIN',
      disablePinMsg: '¿Deseas quitar el bloqueo con PIN (y huella si estaba activa)?',
      exportedTitle: 'Respaldo exportado',
      exportedMsg: 'Se descargó tu archivo de respaldo JSON completo.',
      importConfirmTitle: 'Importar respaldo',
      importConfirmMsg:
        'Importar un respaldo reemplazará los datos actuales por los del archivo seleccionado. ¿Deseas continuar?',
      importConfirmBtn: 'Importar',
      importedTitle: 'Respaldo restaurado',
      importedMsg: 'Todos tus datos fueron importados correctamente sin pérdida.',
      importErrorTitle: 'Error al importar',
      importErrorFallback: 'No se pudo leer el archivo de respaldo.',
      wipe1Title: 'Borrar todos los datos (1/2)',
      wipe1Msg:
        'Esto eliminará TODOS tus movimientos, cuentas, presupuesto, reglas y metas. ¿Estás seguro?',
      wipe1Confirm: 'Sí, continuar',
      wipe2Title: 'Confirmación final (2/2)',
      wipe2Msg:
        'Esta acción NO se puede deshacer a menos que tengas un archivo JSON respaldado. ¿Confirmas borrar todo?',
      wipe2Confirm: 'Borrar todo definitivamente',
      wipe2Cancel: 'Conservar datos',
      wipedTitle: 'Datos borrados',
      wipedMsg: 'Todos los datos locales fueron eliminados y se restauró la configuración inicial.',
    },
    lockScreen: {
      titleSuffix: 'Acceso',
      prompt: 'Ingresa tu PIN para abrir la aplicación.',
      pinAria: 'PIN ingresado',
      wrongPin: 'PIN incorrecto. Intenta de nuevo.',
      unlockBtn: 'Entrar',
      useBiometricBtn: 'Usar huella digital',
    },
    enums: {
      txType: {
        compra: 'Compra',
        retiro: 'Retiro',
        transferencia_enviada: 'Transferencia enviada',
        transferencia_recibida: 'Transferencia recibida',
        deposito: 'Depósito',
        pago_servicio: 'Pago de servicio',
        ingreso: 'Ingreso',
      },
      accountType: {
        debito: 'Débito',
        credito: 'Crédito',
        por_confirmar: 'Por confirmar',
        ahorro: 'Ahorro',
        corriente: 'Corriente',
        efectivo: 'Efectivo',
      },
      accountHolder: {
        propia: 'Propia',
        adicional: 'Adicional',
      },
      bank: {
        BAC: 'BAC',
        Cuscatlán: 'Cuscatlán',
        Efectivo: 'Efectivo',
        Otro: 'Otro',
      },
      systemCategory: {
        'cat-comida': 'Comida',
        'cat-supermercado': 'Supermercado',
        'cat-transporte': 'Transporte y gasolina',
        'cat-servicios': 'Servicios (agua, luz, internet, teléfono)',
        'cat-suscripciones': 'Suscripciones',
        'cat-salud': 'Salud',
        'cat-educacion': 'Educación',
        'cat-ocio': 'Ocio',
        'cat-hogar': 'Hogar',
        'cat-ahorro': 'Ahorro',
        'cat-ingresos': 'Ingresos',
        'cat-otros': 'Otros',
      },
    },
  },

  en: {
    common: {
      ok: 'OK',
      cancel: 'Cancel',
      close: 'Close',
      save: 'Save',
      edit: 'Edit',
      delete: 'Delete',
      back: 'Back',
      yes: 'Yes',
      no: 'No',
      clear: 'Clear',
      optional: 'Optional',
      none: 'None',
      noCategory: 'Uncategorized',
      noAccount: 'No account',
      noMerchant: 'No merchant',
      manual: 'Manual',
      email: 'Email',
      confirmed: 'Confirmed',
      toReview: 'To review',
      daySingular: 'day',
      dayPlural: 'days',
      txSingular: 'transaction',
      txPlural: 'transactions',
      txShort: 'tx.',
    },
    nav: {
      home: 'Home',
      transactions: 'Activity',
      budget: 'Budget',
      more: 'More',
      mainNavLabel: 'Main navigation',
      switchLanguageLabel: 'Switch language',
    },
    screens: {
      home: 'Home',
      transactions: 'Transactions',
      newTransaction: 'Add expense',
      editTransaction: 'Edit transaction',
      accounts: 'Accounts & cards',
      budget: 'Budget',
      goals: 'Savings goals',
      reports: 'Reports',
      review: 'To review',
      settings: 'Settings',
      more: 'More options',
    },
    shortcuts: {
      title: 'Shortcuts',
      transactions: 'Activity',
      accounts: 'Accounts',
      budget: 'Budget',
      categories: 'Categories',
      goals: 'Goals',
      reports: 'Reports',
      review: 'To review',
      backup: 'Backup',
      settings: 'Settings',
    },
    summary: {
      currentPeriod: 'Current pay period',
      noBudget: 'No budget set',
      ofBudget: (total, percent) => `of ${total} (${percent}%)`,
      alert100: '100% or more',
      alert80: '80% or more',
      availableMoney: 'Available money',
      daysRemaining: 'Days left',
      configureBudget: 'Set up pay period budget',
      addExpense: 'Add expense',
      backupReminder: 'More than 7 days have passed since your last backup.',
      backupNow: 'Back up',
      latestFive: 'Latest 5 transactions',
      emptyTitle: 'No transactions recorded yet.',
      emptyHint: 'Tap "Add expense" to log your first transaction in a few taps.',
      viewAllTransactions: 'View all transactions',
      pendingBadgeLabel: (count) => `${count} to review`,
    },
    txForm: {
      amountAria: 'Amount in USD',
      keypadAria: 'Numeric keypad',
      categoryLegend: 'Category (tap one)',
      allCategories: 'All categories',
      noCategoryOption: '— Uncategorized (goes to To review) —',
      saveChanges: 'Save changes',
      saveTransaction: 'Save transaction',
      hideDetails: 'Hide details',
      moreDetails: 'More details',
      detailsLegend: 'Transaction details',
      merchantLabel: 'Merchant or description',
      merchantPlaceholder: '',
      ruleApplied: (merchant, category) => `Rule applied for "${merchant}": ${category}.`,
      rememberRule: (withAccount) =>
        `Remember for this merchant (apply category${withAccount ? ' and account' : ''} to future transactions)`,
      typeLabel: 'Type',
      accountLabel: 'Account or card',
      noAccountOption: '— No account (goes to To review) —',
      dateLabel: 'Date',
      timeLabel: 'Time',
      noteLabel: 'Note',
      notePlaceholder: 'Optional...',
      originLine: 'Source: Manual · Currency: USD',
      deleteTransaction: 'Delete this transaction',
      amountRequiredTitle: 'Amount required',
      amountRequiredMsg: 'Enter an amount greater than $0.00 using the numeric keypad.',
      deleteConfirmTitle: 'Delete transaction',
      deleteConfirmMsg: (amount) => `Are you sure you want to delete this ${amount} transaction?`,
    },
    txList: {
      searchPlaceholder: 'Search by merchant...',
      newTransactionAria: 'New transaction',
      hideFilters: 'Hide filters',
      filters: 'Filters',
      filtersActive: 'Filters (active)',
      filterLegend: 'Filter transactions',
      from: 'From',
      to: 'To',
      category: 'Category',
      allFeminine: 'All',
      account: 'Account',
      type: 'Type',
      allMasculine: 'All',
      emptyFiltered: 'No transactions match the selected filters.',
      emptyAll: 'You do not have any transactions yet.',
      addTransactionBtn: 'Add transaction',
      reviewTag: 'To review',
    },
    accounts: {
      heading: (count) => `Accounts & cards (${count})`,
      newBtn: '+ New account',
      editLegend: 'Edit account / card',
      newLegend: 'New account / card',
      nameLabel: 'Name',
      namePlaceholder: '',
      bankLabel: 'Bank',
      typeLabel: 'Type',
      last4Label: 'Last 4 digits (opt.)',
      holderLabel: 'Holder',
      includeInMyExpenses: 'Include in my expenses',
      includeInMyExpensesState: (included) =>
        `Include in my expenses (${included ? 'Yes' : 'No'})`,
      holderPrefix: 'Holder:',
      emptyMsg: 'No accounts or cards set up yet.',
      addAccountBtn: 'Add account',
      nameRequiredTitle: 'Name required',
      nameRequiredMsg: 'Enter a name for the account or card.',
      deleteTitle: 'Delete account',
      deleteMsg:
        'Delete this account? Linked transactions will have no account and move to "To review".',
    },
    budget: {
      tabBudget: 'Budget',
      tabCategories: 'Categories',
      tabRules: (count) => `Rules (${count})`,
      paydaysLegend: 'Pay period start dates',
      currentPeriodPrefix: 'Current period:',
      start1Label: 'Start 1 (day)',
      start2Label: 'Start 2 (day)',
      savePaydays: 'Save pay period dates',
      amountsLegend: 'Pay period amounts (USD)',
      expectedIncome: 'Expected income',
      totalBudget: 'Total budget',
      discretionaryLabel: 'Discretionary spend',
      saveBudget: 'Save budget',
      discretionaryLegend: 'Discretionary spending (separate)',
      noLimitDefined: 'No limit set',
      essentialSpentPrefix: 'Essential/fixed spent:',
      byCategoryLegend: 'Budget by category',
      discretionaryShort: '(Disc.)',
      alert100Short: '100%!',
      alert80Short: '80%+',
      spentPrefix: 'Spent:',
      noLimit: 'No limit',
      limitUsdLabel: 'Limit USD:',
      saveAllLimits: 'Save all limits',
      invalidDatesTitle: 'Invalid dates',
      invalidDatesMsg: 'Enter two different days between 1 and 31 to start each pay period.',
      invalidAmountTitle: 'Invalid amount',
      invalidAmountMsg:
        'Make sure all budget amounts are non-negative USD values (up to 2 decimals).',
      invalidCatLimitTitle: 'Invalid category limit',
      invalidCatLimitMsg: 'One of the category limits has an invalid format.',
      savedTitle: 'Budget saved',
      savedMsg: 'Your pay period budget has been updated.',
      categoriesHeading: (count) => `Categories (${count})`,
      newCategoryBtn: '+ New',
      editCategoryLegend: 'Edit category',
      newCategoryLegend: 'New category',
      categoryNameLabel: 'Name',
      markDiscretionary: 'Count as discretionary spending',
      discretionaryType: 'Discretionary spending',
      essentialType: 'Fixed / essential spending',
      categoryNameRequiredTitle: 'Name required',
      categoryNameRequiredMsg: 'Enter a name for the category.',
      deleteCategoryTitle: 'Delete category',
      deleteCategoryMsg:
        'Delete this category? Linked transactions will become uncategorized and move to "To review".',
      rulesEmptyTitle: 'No merchant rules',
      rulesEmptyHint:
        'When adding or editing a transaction with a merchant, check "Remember for this merchant" to create an automatic rule.',
      ruleCategoryPrefix: 'Category:',
      ruleAccountPrefix: 'Account:',
      deleteRuleTitle: 'Delete rule',
      deleteRuleMsg: 'Delete this automatic merchant rule?',
    },
    goals: {
      heading: (count) => `Savings goals (${count})`,
      newBtn: '+ New goal',
      editLegend: 'Edit goal',
      newLegend: 'New savings goal',
      nameLabel: 'Name',
      namePlaceholder: '',
      targetLabel: 'Target amount (USD)',
      emptyTitle: 'You have no savings goals yet.',
      emptyHint: 'Create a goal and log your contributions to track progress.',
      createBtn: 'Create goal',
      addContributionBtn: '+ Contribute',
      noContributions: 'No contributions logged yet.',
      contributionLegend: (name) => `Add contribution — ${name}`,
      amountUsdLabel: 'Amount (USD)',
      dateLabel: 'Date',
      noteOptionalLabel: 'Note (optional)',
      notePlaceholder: '',
      saveContribution: 'Save contribution',
      requiredTitle: 'Details required',
      requiredMsg: 'Enter a name and a target amount greater than $0.00.',
      deleteGoalTitle: 'Delete goal',
      deleteGoalMsg: 'Delete this savings goal and all of its contributions?',
      contribAmountTitle: 'Amount required',
      contribAmountMsg: 'Enter a contribution amount greater than $0.00.',
      deleteContribTitle: 'Delete contribution',
      deleteContribMsg: 'Delete this savings contribution?',
    },
    reports: {
      prevPeriodAria: 'Previous pay period',
      nextPeriodAria: 'Next pay period',
      periodLabel: 'Pay period',
      comparisonLegend: 'Comparison with previous period',
      thisPeriod: 'This period',
      previousPeriod: 'Previous period',
      sameAsPrevious: 'Same as previous period',
      moreThanPrevious: (diff) => `+${diff} more`,
      lessThanPrevious: (diff) => `${diff} less`,
      byCategoryLegend: 'Spending by category',
      noExpensesPeriod: 'No expenses recorded in this period.',
      topMerchantsLegend: 'Top merchants by spending',
      noMerchantsPeriod: 'No merchants with expenses in this period.',
    },
    review: {
      emptyTitle: 'Inbox empty',
      emptyMsg: 'There are no pending transactions to review.',
      emptyHint:
        'Transactions missing a category or account will appear here (and in later phases, emails needing confirmation).',
      pendingBanner: (count) =>
        `${count} incomplete ${count === 1 ? 'transaction' : 'transactions'} to review.`,
      originPrefix: 'Source:',
      missingPrefix: 'Missing:',
      missingCategory: 'category',
      missingAccount: 'account',
      andWord: 'and',
      categoryLabel: 'Category',
      selectCategory: '— Select category —',
      accountLabel: 'Account or card',
      selectAccount: '— Select account —',
      rememberFor: (merchant) => `Remember for "${merchant}"`,
      confirmBtn: 'Confirm',
      missingFieldsTitle: 'Missing details',
      missingFieldsMsg: 'Select both a category and an account to confirm this transaction.',
    },
    more: {
      legend: 'Tools & modules',
      accountsSub: 'Debit, credit, cash and additional cards',
      goalsSub: 'Targets, contributions and block progress',
      reportsSub: 'Category spend, period comparison and merchants',
      reviewSub: 'Incomplete transactions pending confirmation',
      settingsSub: 'Language, PIN, fingerprint, JSON/CSV backups & privacy',
    },
    settings: {
      regionLegend: 'Region, language & format',
      appLabel: 'Application',
      currencyLabel: 'Currency',
      currencyValue: 'USD (US Dollar)',
      dateFormatLabel: 'Date format',
      dateFormatValue: 'DD/MM/YYYY',
      timezoneLabel: 'Timezone',
      languageLabel: 'Language',
      langEs: 'Español',
      langEn: 'English',
      interfaceLegend: 'Interface & privacy',
      soundsLabel: 'Retro interaction sounds',
      hideInRecentsLabel: 'Hide content in recent apps view',
      backupReminderLabel: 'Weekly backup reminder',
      lastBackupPrefix: 'Last exported backup:',
      never: 'Never',
      securityLegend: 'App unlock security',
      pinLockPrefix: 'PIN lock:',
      pinActive: 'Enabled',
      pinDisabled: 'Off',
      changePin: 'Change PIN',
      enablePin: 'Enable PIN',
      disablePin: 'Disable PIN',
      newPinLabel: 'New PIN (4 to 6 digits)',
      confirmPinLabel: 'Confirm PIN',
      savePin: 'Save PIN',
      biometricLabel: 'Use fingerprint (requires active PIN and Android device)',
      backupsLegend: 'Backups & export',
      exportJsonBtn: 'Export full backup (JSON)',
      importJsonBtn: 'Import backup (JSON)',
      exportCsvBtn: 'Export transactions (CSV)',
      dangerLegend: 'Danger zone',
      dangerHint:
        'Deletes all transactions, accounts, budget, rules and savings goals stored on this device.',
      wipeAllBtn: 'Delete all data',
      androidOnlyTitle: 'Android only',
      androidOnlyMsg:
        'Fingerprint unlock is only available in the installed app on a compatible Android phone.',
      bioUnavailableTitle: 'Fingerprint unavailable',
      bioUnavailableMsg: 'This device does not have biometrics enrolled or supported.',
      invalidPinTitle: 'Invalid PIN',
      invalidPinMsg: 'The PIN must be 4 to 6 numeric digits.',
      pinMismatchTitle: 'PIN mismatch',
      pinMismatchMsg: 'Both PIN fields must match exactly.',
      pinSavedTitle: 'PIN saved',
      pinSavedMsg: 'You will be asked for your PIN the next time you open the app.',
      disablePinTitle: 'Disable PIN',
      disablePinMsg: 'Remove PIN lock (and fingerprint if enabled)?',
      exportedTitle: 'Backup exported',
      exportedMsg: 'Your full JSON backup file has been downloaded.',
      importConfirmTitle: 'Import backup',
      importConfirmMsg:
        'Importing a backup will replace all current data with the selected file. Continue?',
      importConfirmBtn: 'Import',
      importedTitle: 'Backup restored',
      importedMsg: 'All your data has been restored without loss.',
      importErrorTitle: 'Import error',
      importErrorFallback: 'Could not read the backup file.',
      wipe1Title: 'Delete all data (1/2)',
      wipe1Msg:
        'This will delete ALL your transactions, accounts, budget, rules and goals. Are you sure?',
      wipe1Confirm: 'Yes, continue',
      wipe2Title: 'Final confirmation (2/2)',
      wipe2Msg:
        'This action CANNOT be undone unless you have a saved JSON backup. Confirm deleting everything?',
      wipe2Confirm: 'Delete everything permanently',
      wipe2Cancel: 'Keep my data',
      wipedTitle: 'Data deleted',
      wipedMsg: 'All local data has been erased and default settings were restored.',
    },
    lockScreen: {
      titleSuffix: 'Unlock',
      prompt: 'Enter your PIN to open the app.',
      pinAria: 'Entered PIN',
      wrongPin: 'Incorrect PIN. Please try again.',
      unlockBtn: 'Unlock',
      useBiometricBtn: 'Use fingerprint',
    },
    enums: {
      txType: {
        compra: 'Purchase',
        retiro: 'Withdrawal',
        transferencia_enviada: 'Transfer sent',
        transferencia_recibida: 'Transfer received',
        deposito: 'Deposit',
        pago_servicio: 'Bill payment',
        ingreso: 'Income',
      },
      accountType: {
        debito: 'Debit',
        credito: 'Credit',
        por_confirmar: 'To confirm',
        ahorro: 'Savings',
        corriente: 'Checking',
        efectivo: 'Cash',
      },
      accountHolder: {
        propia: 'Own',
        adicional: 'Additional',
      },
      bank: {
        BAC: 'BAC',
        Cuscatlán: 'Cuscatlán',
        Efectivo: 'Cash',
        Otro: 'Other',
      },
      systemCategory: {
        'cat-comida': 'Food',
        'cat-supermercado': 'Groceries',
        'cat-transporte': 'Transport & gas',
        'cat-servicios': 'Utilities (water, power, internet, phone)',
        'cat-suscripciones': 'Subscriptions',
        'cat-salud': 'Health',
        'cat-educacion': 'Education',
        'cat-ocio': 'Entertainment',
        'cat-hogar': 'Home',
        'cat-ahorro': 'Savings',
        'cat-ingresos': 'Income',
        'cat-otros': 'Other',
      },
    },
  },
};
