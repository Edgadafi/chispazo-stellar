const STORAGE_KEY = "chispa_lang";
const THEME_KEY = "chispa_theme";

const DICT = {
  es: {
    "lang.label": "Idioma",
    "lang.es": "Español",
    "lang.en": "English",
    "theme.label": "Tema",
    "theme.dark": "Oscuro",
    "theme.light": "Claro",
    "nav.panel": "Panel",
    "nav.merchant": "Asistente",
    "nav.customer": "Cliente",
    "nav.chispa": "ChIspA",
    "nav.back": "Volver al chat",
    "nav.sections": "Secciones",
    "skip.content": "Saltar al contenido",
    "panel.kicker": "Demo de hackathon en Stellar Testnet. El pagador no usa wallet ni paga gas. El pago bancario es simulado y no mueve pesos reales. WhatsApp y el CFDI de prueba pueden correr en modo demo.",
    "panel.title": "CHI$PAZ0",
    "panel.hero": "Cobra con un QR. Tu cliente no necesita wallet.",
    "panel.lead": "Para puestos y tienditas: toma el pedido, cobra, guarda el recibo y sabe qué reabastecer.",
    "panel.try": "Probar una venta",
    "token.summary": "Acceso del comercio",
    "token.label": "Token de escritura",
    "token.help": "El comercio y ChIspA usan este token. En loopback el servidor lo imprime al arrancar. No se muestra en esta página.",
    "quick.label": "Venta de prueba en tres toques",
    "quick.menuLabel": "1. Ver menú",
    "quick.addLabel": "2. Agregar producto 1",
    "quick.payLabel": "3. Cobrar",
    "quick.menu": "menú",
    "quick.add": "1",
    "quick.pay": "pagar",
    "pay.verify": "Verificar mi recibo",
    "tabs.label": "Vistas de la demo",
    "tab.customer": "Cliente",
    "tab.merchant": "Comercio",
    "tab.chispa": "ChIspA",
    "tab.customerHint": "Pide y paga",
    "tab.merchantHint": "Recibos y reportes",
    "tab.chispaHint": "Qué reabastecer",
    "steps.label": "Pasos de la venta",
    "step.order": "1. Pide",
    "step.pay": "2. Paga",
    "step.receipt": "3. Recibo",
    "customer.kicker": "Prueba una venta con los tres botones o escribe como en WhatsApp (simulado).",
    "customer.kicker.page": "Simulador de WhatsApp. El modo demo no pide credenciales. El total lo calcula el servidor.",
    "customer.title": "Pedido por chat",
    "customer.empty": "El chat está listo. Escribe menú para ver el catálogo real de la demo.",
    "customer.message": "Mensaje",
    "customer.placeholder": "Escribe menú, 1, carrito o pagar",
    "customer.send": "Enviar",
    "customer.hello": "Escribe menú para ver el catálogo.",
    "customer.sendFail": "No se pudo enviar",
    "customer.qrAlt": "Código QR del cobro",
    "customer.qrCaption": "QR de cobro",
    "merchant.kicker": "Recibos verificables, CFDI de prueba y reportes. RFC y datos fiscales no van a Stellar.",
    "merchant.kicker.page": "Panel del comercio. Recibos verificables, CFDI de prueba y reportes. RFC y datos fiscales no van a Stellar.",
    "merchant.title": "Asistente del comercio",
    "merchant.chat": "Chat del comercio",
    "merchant.help": "Escribe ayuda, ventas, reporte, csv, recibo rx_..., facturar rx_... o confirmar.",
    "merchant.placeholder": "Escribe ayuda",
    "merchant.reports": "Reportes",
    "merchant.from": "Desde",
    "merchant.to": "Hasta",
    "merchant.viewReport": "Ver reporte",
    "merchant.csv": "Exportar CSV",
    "merchant.reportEmpty": "Todavía no hay un reporte.",
    "merchant.cfdi": "CFDI 4.0 de prueba",
    "merchant.cfdiHelp": "El modo demo genera un XML sin validez fiscal. Cada venta se factura una sola vez.",
    "merchant.cfdiHelp.page": "El modo demo genera un XML sin validez fiscal. El sandbox del PAC solo corre con llave de prueba. Cada venta se factura una sola vez.",
    "merchant.issuer": "RFC del emisor",
    "merchant.customerRfc": "RFC del receptor",
    "merchant.invoiceId": "Cuenta por cobrar",
    "merchant.saveFiscal": "Guardar datos fiscales",
    "merchant.preview": "Preparar CFDI",
    "merchant.confirm": "Confirmar emisión",
    "merchant.invoiceEmpty": "Todavía no hay un CFDI.",
    "merchant.fiscalSaved": "Datos fiscales guardados en el servidor. No se publican en Stellar.",
    "merchant.download": "Descargar",
    "merchant.document": "Documento",
    "chispa.kicker": "La tesorería conserva los fondos y ChIspA gasta con un allowance que vence.",
    "chispa.kicker.page": "Demo en Stellar Testnet. La tesorería conserva los fondos y ChIspA gasta con un allowance que vence.",
    "chispa.title": "Agente de reabasto",
    "chispa.lead": "Después de varias ventas, ChIspA propone pagar insumos a un proveedor de prueba. Un pago grande espera la aprobación del comercio.",
    "chispa.refresh": "Actualizar estado",
    "chispa.allowance": "Otorgar allowance a chispa",
    "chispa.loading": "Cargando estado del agente.",
    "chispa.propose": "Proponer reabasto",
    "chispa.pay": "Pagar proveedor",
    "chispa.approve": "Aprobar pago grande",
    "chispa.report": "Reporte contable",
    "chispa.reportEmpty": "Todavía no hay gastos del agente.",
    "chispa.canPropose": "Hay {sales} ventas liquidadas. ChIspA puede proponer el reabasto.",
    "chispa.needSales": "Hay {sales} ventas liquidadas. Hacen falta {min} para proponer.",
    "chispa.allowanceOk": "Allowance vigente: {units} unidades, vence en el ledger {ledger}.",
    "chispa.needPropose": "Primero propone el reabasto.",
    "chispa.awaiting": "El pago grande quedó preparado y espera aprobación del comercio.",
    "chispa.paid": "Pago enviado. Hash del gasto: {hash}.",
    "chispa.noPending": "No hay un pago pendiente.",
    "chispa.approved": "Pago aprobado. Hash del gasto: {hash}.",
    "chispa.pending": "pendiente",
    "chispa.reason": "Después de {sales} ventas, reabastecer insumos con {supplier}.",
    "chispa.restockAmount": "El reabasto sugerido es de ${amount} MXN.",
    "chispa.payLimits": "Cada pago puede ser de hasta ${max} MXN. Si pasa de ${approval} MXN, el comercio tiene que aprobarlo.",
    "chispa.supplierReady": "El proveedor {id} cobra en {address}.",
    "chispa.supplierNamed": "El proveedor permitido es {id}.",
    "chispa.treasuryAccount": "La tesorería está en {address}.",
    "chispa.agentAccount": "ChIspA gasta desde {address}.",
    "chispa.treasuryBalance": "La tesorería tiene {units} unidades.",
    "chispa.allowanceUnits": "El allowance de ChIspA es de {units} unidades.",
    "chispa.openPayment": "Hay un pago abierto de ${amount} MXN a {supplier}. Estado: {status}.",
    "chispa.supplierAccount": "La cuenta del proveedor es {address}.",
    "chispa.spendHash": "Hash del gasto: {hash}.",
    "chispa.payeeHash": "Hash del proveedor: {hash}.",
    "chispa.paymentHash": "Hash del pago en Stellar: {hash}.",
    "chispa.expertLink": "Comprobante en Stellar Expert: {url}",
    "chispa.reportSales": "Hay {sales} ventas liquidadas.",
    "chispa.reportPayment": "Pago de ${amount} MXN a {supplier}. Estado: {status}.",
    "chispa.reportSpend": "Gasto de ${amount} MXN registrado el {when}.",
    "chispa.status.proposed": "propuesto",
    "chispa.status.submitted": "enviado",
    "chispa.status.awaiting": "espera aprobación",
    "chispa.status.paid": "pagado",
    "chispa.status.failed": "fallido",
    "pay.kicker": "Demo de cobro. El pago bancario es simulado y no mueve pesos reales. El pagador no usa wallet ni paga gas.",
    "pay.title": "Pagar pedido",
    "pay.loading": "Cargando el cobro.",
    "pay.simulate": "Simular pago",
    "pay.paid": "Pago confirmado.",
    "pay.expired": "Este cobro venció. Pide uno nuevo en el chat.",
    "pay.open": "Cobro abierto. Revisa el total y simula el pago.",
    "pay.missing": "No encontramos este cobro.",
    "pay.confirming": "Confirmando el pago simulado.",
    "pay.expiredShort": "Este cobro venció.",
    "pay.failed": "No se pudo pagar.",
    "pay.expires": "Vence {when}",
    "pay.expert": "Ver registro en Stellar Expert Testnet",
    "verify.kicker": "La página recalcula el hash del recibo y lo compara con el contrato. RFC y datos fiscales no aparecen aquí.",
    "verify.title": "Verificar recibo",
    "verify.loading": "Cargando el recibo.",
    "verify.ok": "Recibo verificado.",
    "verify.bad": "El recibo no coincide.",
    "verify.missing": "No se encontró el recibo.",
    "verify.fail": "No se pudo verificar el recibo.",
    "verify.hashLocalRecalc": "Hash recalculado: {hash}",
    "verify.hashLocal": "Hash local: {hash}",
    "verify.hashChain": "Hash del contrato: {hash}",
    "verify.chain": "Cadena: {status}",
    "verify.pdf": "Descargar PDF",
    "verify.expert": "Ver en Stellar Expert",
    "doc.panel": "CHI$PAZ0 · Panel de demo",
    "doc.customer": "CHI$PAZ0 · Cliente",
    "doc.merchant": "CHI$PAZ0 · Asistente del comercio",
    "doc.chispa": "CHI$PAZ0 · Agente con wallet",
    "doc.pay": "CHI$PAZ0 · Pagar",
    "doc.verify": "CHI$PAZ0 · Verificar recibo",
    "item.cafe": "Café de olla",
    "item.concha": "Concha",
    "item.jamaica": "Agua de jamaica",
    "item.combo": "Combo desayuno",
    "error.generic": "No se pudo completar la acción.",
    "error.unauthorized": "Falta el token de escritura o no es válido.",
    "error.session_failed": "No se pudo abrir la sesión.",
    "error.session_not_found": "No se encontró la sesión.",
    "error.rate_limited": "Hay demasiadas solicitudes. Espera un momento.",
    "error.charge_not_found": "No encontramos este cobro.",
    "error.charge_expired": "Este cobro venció.",
    "error.report_failed": "No se pudo cargar el reporte.",
    "error.csv_failed": "No se pudo exportar el CSV.",
    "error.fiscal_failed": "No se pudieron guardar los datos fiscales.",
    "error.invoice_failed": "No se pudo preparar el CFDI.",
    "error.request_failed": "No se pudo completar la solicitud.",
    "error.supplier_unavailable": "No se pudo confirmar el proveedor permitido.",
    "error.sales_insufficient": "Todavía no hay suficientes ventas liquidadas para proponer el reabasto.",
    "error.supplier_not_allowed": "Ese proveedor no está permitido.",
    "error.supplier_invalid": "La cuenta del proveedor no es válida.",
    "error.agent_keys_missing": "Faltan las cuentas de tesorería y ChIspA en el servidor.",
    "error.payment_failed": "El pago no se completó en Stellar Testnet.",
    "error.payment_pending": "El pago sigue pendiente de confirmación.",
    "error.approval_required": "Este pago grande espera la aprobación del comercio.",
    "error.approval_not_pending": "No hay un pago grande esperando aprobación.",
    "error.allowance_invalid": "El allowance configurado no es válido.",
    "error.receipt_not_found": "No se encontró el recibo.",
    "error.blob_unconfigured": "El almacenamiento de la demo no está configurado.",
    "error.internal_error": "Ocurrió un error interno.",
  },
  en: {
    "lang.label": "Language",
    "lang.es": "Español",
    "lang.en": "English",
    "theme.label": "Theme",
    "theme.dark": "Dark",
    "theme.light": "Light",
    "nav.panel": "Panel",
    "nav.merchant": "Assistant",
    "nav.customer": "Customer",
    "nav.chispa": "ChIspA",
    "nav.back": "Back to chat",
    "nav.sections": "Sections",
    "skip.content": "Skip to content",
    "panel.kicker": "Hackathon demo on Stellar Testnet. The payer does not use a wallet or pay gas. The bank payment is simulated and does not move real pesos. WhatsApp and the sample CFDI can run in demo mode.",
    "panel.title": "CHI$PAZ0",
    "panel.hero": "Charge with a QR. Your customer needs no wallet.",
    "panel.lead": "For street stalls and small shops: take the order, get paid, keep the receipt, and know what to restock.",
    "panel.try": "Try a sale",
    "token.summary": "Store access",
    "token.label": "Write token",
    "token.help": "The merchant and ChIspA use this token. On loopback the server prints it at startup. It is not shown on this page.",
    "quick.label": "Three-tap test sale",
    "quick.menuLabel": "1. See menu",
    "quick.addLabel": "2. Add item 1",
    "quick.payLabel": "3. Charge",
    "quick.menu": "menu",
    "quick.add": "1",
    "quick.pay": "pay",
    "pay.verify": "Verify my receipt",
    "tabs.label": "Demo views",
    "tab.customer": "Customer",
    "tab.merchant": "Merchant",
    "tab.chispa": "ChIspA",
    "tab.customerHint": "Orders and pays",
    "tab.merchantHint": "Receipts and reports",
    "tab.chispaHint": "What to restock",
    "steps.label": "Sale steps",
    "step.order": "1. Order",
    "step.pay": "2. Pay",
    "step.receipt": "3. Receipt",
    "customer.kicker": "Try a sale with the three buttons, or type as in WhatsApp (simulated).",
    "customer.kicker.page": "WhatsApp simulator. Demo mode does not ask for credentials. The server calculates the total.",
    "customer.title": "Order by chat",
    "customer.empty": "The chat is ready. Type menu to see the demo's real catalog.",
    "customer.message": "Message",
    "customer.placeholder": "Type menu, 1, cart, or pay",
    "customer.send": "Send",
    "customer.hello": "Type menu to see the catalog.",
    "customer.sendFail": "Could not send",
    "customer.qrAlt": "Charge QR code",
    "customer.qrCaption": "Charge QR",
    "merchant.kicker": "Verifiable receipts, sample CFDI, and reports. RFC and tax data do not go to Stellar.",
    "merchant.kicker.page": "Merchant panel. Verifiable receipts, sample CFDI, and reports. RFC and tax data do not go to Stellar.",
    "merchant.title": "Merchant assistant",
    "merchant.chat": "Merchant chat",
    "merchant.help": "Type help, sales, report, csv, receipt rx_..., invoice rx_..., or confirm.",
    "merchant.placeholder": "Type help",
    "merchant.reports": "Reports",
    "merchant.from": "From",
    "merchant.to": "To",
    "merchant.viewReport": "View report",
    "merchant.csv": "Export CSV",
    "merchant.reportEmpty": "There is no report yet.",
    "merchant.cfdi": "Sample CFDI 4.0",
    "merchant.cfdiHelp": "Demo mode creates XML with no tax validity. Each sale is invoiced only once.",
    "merchant.cfdiHelp.page": "Demo mode creates XML with no tax validity. The PAC sandbox runs only with a test key. Each sale is invoiced only once.",
    "merchant.issuer": "Issuer RFC",
    "merchant.customerRfc": "Recipient RFC",
    "merchant.invoiceId": "Receivable",
    "merchant.saveFiscal": "Save tax details",
    "merchant.preview": "Prepare CFDI",
    "merchant.confirm": "Confirm issuance",
    "merchant.invoiceEmpty": "There is no CFDI yet.",
    "merchant.fiscalSaved": "Tax details saved on the server. They are not published on Stellar.",
    "merchant.download": "Download",
    "merchant.document": "Document",
    "chispa.kicker": "The treasury keeps the funds and ChIspA spends with an allowance that expires.",
    "chispa.kicker.page": "Demo on Stellar Testnet. The treasury keeps the funds and ChIspA spends with an allowance that expires.",
    "chispa.title": "Restock agent",
    "chispa.lead": "After several sales, ChIspA proposes paying a test supplier for supplies. A large payment waits for merchant approval.",
    "chispa.refresh": "Refresh status",
    "chispa.allowance": "Grant allowance to chispa",
    "chispa.loading": "Loading agent status.",
    "chispa.propose": "Propose restock",
    "chispa.pay": "Pay supplier",
    "chispa.approve": "Approve large payment",
    "chispa.report": "Accounting report",
    "chispa.reportEmpty": "There is no agent spend yet.",
    "chispa.canPropose": "There are {sales} settled sales. ChIspA can propose a restock.",
    "chispa.needSales": "There are {sales} settled sales. {min} are needed to propose.",
    "chispa.allowanceOk": "Allowance active: {units} units, expires at ledger {ledger}.",
    "chispa.needPropose": "Propose the restock first.",
    "chispa.awaiting": "The large payment is prepared and waits for merchant approval.",
    "chispa.paid": "Payment sent. Spend hash: {hash}.",
    "chispa.noPending": "There is no pending payment.",
    "chispa.approved": "Payment approved. Spend hash: {hash}.",
    "chispa.pending": "pending",
    "chispa.reason": "After {sales} sales, restock supplies with {supplier}.",
    "chispa.restockAmount": "The suggested restock is ${amount} MXN.",
    "chispa.payLimits": "Each payment can be up to ${max} MXN. Above ${approval} MXN, the merchant has to approve it.",
    "chispa.supplierReady": "Supplier {id} is paid at {address}.",
    "chispa.supplierNamed": "The allowed supplier is {id}.",
    "chispa.treasuryAccount": "The treasury account is {address}.",
    "chispa.agentAccount": "ChIspA spends from {address}.",
    "chispa.treasuryBalance": "The treasury holds {units} units.",
    "chispa.allowanceUnits": "The ChIspA allowance is {units} units.",
    "chispa.openPayment": "There is an open payment of ${amount} MXN to {supplier}. Status: {status}.",
    "chispa.supplierAccount": "The supplier account is {address}.",
    "chispa.spendHash": "Spend hash: {hash}.",
    "chispa.payeeHash": "Supplier hash: {hash}.",
    "chispa.paymentHash": "Stellar payment hash: {hash}.",
    "chispa.expertLink": "Receipt on Stellar Expert: {url}",
    "chispa.reportSales": "There are {sales} settled sales.",
    "chispa.reportPayment": "Payment of ${amount} MXN to {supplier}. Status: {status}.",
    "chispa.reportSpend": "Spend of ${amount} MXN recorded on {when}.",
    "chispa.status.proposed": "proposed",
    "chispa.status.submitted": "submitted",
    "chispa.status.awaiting": "waiting for approval",
    "chispa.status.paid": "paid",
    "chispa.status.failed": "failed",
    "pay.kicker": "Charge demo. The bank payment is simulated and does not move real pesos. The payer does not use a wallet or pay gas.",
    "pay.title": "Pay order",
    "pay.loading": "Loading the charge.",
    "pay.simulate": "Simulate payment",
    "pay.paid": "Payment confirmed.",
    "pay.expired": "This charge expired. Request a new one in the chat.",
    "pay.open": "Charge open. Review the total and simulate the payment.",
    "pay.missing": "We could not find this charge.",
    "pay.confirming": "Confirming the simulated payment.",
    "pay.expiredShort": "This charge expired.",
    "pay.failed": "Could not pay.",
    "pay.expires": "Expires {when}",
    "pay.expert": "View record on Stellar Expert Testnet",
    "verify.kicker": "This page recomputes the receipt hash and compares it with the contract. RFC and tax data do not appear here.",
    "verify.title": "Verify receipt",
    "verify.loading": "Loading the receipt.",
    "verify.ok": "Receipt verified.",
    "verify.bad": "The receipt does not match.",
    "verify.missing": "Receipt not found.",
    "verify.fail": "Could not verify the receipt.",
    "verify.hashLocalRecalc": "Recomputed hash: {hash}",
    "verify.hashLocal": "Local hash: {hash}",
    "verify.hashChain": "Contract hash: {hash}",
    "verify.chain": "Chain: {status}",
    "verify.pdf": "Download PDF",
    "verify.expert": "View on Stellar Expert",
    "doc.panel": "CHI$PAZ0 · Demo panel",
    "doc.customer": "CHI$PAZ0 · Customer",
    "doc.merchant": "CHI$PAZ0 · Merchant assistant",
    "doc.chispa": "CHI$PAZ0 · Agent with wallet",
    "doc.pay": "CHI$PAZ0 · Pay",
    "doc.verify": "CHI$PAZ0 · Verify receipt",
    "item.cafe": "Pot coffee",
    "item.concha": "Concha",
    "item.jamaica": "Hibiscus water",
    "item.combo": "Breakfast combo",
    "error.generic": "Could not complete the action.",
    "error.unauthorized": "The write token is missing or invalid.",
    "error.session_failed": "Could not open the session.",
    "error.session_not_found": "Session not found.",
    "error.rate_limited": "Too many requests. Wait a moment.",
    "error.charge_not_found": "We could not find this charge.",
    "error.charge_expired": "This charge expired.",
    "error.report_failed": "Could not load the report.",
    "error.csv_failed": "Could not export the CSV.",
    "error.fiscal_failed": "Could not save the tax details.",
    "error.invoice_failed": "Could not prepare the CFDI.",
    "error.request_failed": "Could not complete the request.",
    "error.supplier_unavailable": "Could not confirm the allowed supplier.",
    "error.sales_insufficient": "There are not enough settled sales to propose a restock.",
    "error.supplier_not_allowed": "That supplier is not allowed.",
    "error.supplier_invalid": "The supplier account is not valid.",
    "error.agent_keys_missing": "The treasury and ChIspA accounts are missing on the server.",
    "error.payment_failed": "The payment did not complete on Stellar Testnet.",
    "error.payment_pending": "The payment is still waiting for confirmation.",
    "error.approval_required": "This large payment is waiting for merchant approval.",
    "error.approval_not_pending": "There is no large payment waiting for approval.",
    "error.allowance_invalid": "The configured allowance is not valid.",
    "error.receipt_not_found": "Receipt not found.",
    "error.blob_unconfigured": "Demo storage is not configured.",
    "error.internal_error": "An internal error occurred.",
  },
};

export function currentLang() {
  return localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "es";
}

export function t(key, vars = {}) {
  const table = DICT[currentLang()] || DICT.es;
  let text = table[key] || DICT.es[key] || key;
  for (const [name, value] of Object.entries(vars)) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}

const ITEM_KEYS = {
  "Café de olla": "item.cafe",
  Concha: "item.concha",
  "Agua de jamaica": "item.jamaica",
  "Combo desayuno": "item.combo",
  "Pot coffee": "item.cafe",
  "Hibiscus water": "item.jamaica",
  "Breakfast combo": "item.combo",
};

export function itemName(name) {
  const key = ITEM_KEYS[name];
  return key ? t(key) : name;
}

export function apiError(code, fallback = "error.generic") {
  if (!code) return t(fallback);
  const key = `error.${code}`;
  const table = DICT[currentLang()] || DICT.es;
  if (table[key] || DICT.es[key]) return t(key);
  return String(code);
}

export function lockLive(el) {
  if (el) el.dataset.i18nLock = "1";
}

export function showEmpty(el, key) {
  if (!el) return;
  delete el.dataset.i18nLock;
  el.dataset.i18n = key;
  el.textContent = t(key);
}

export function langHeaders(extra = {}) {
  return { ...extra, "x-chispa-lang": currentLang() };
}

export function applyI18n(root = document) {
  const lang = currentLang();
  document.documentElement.lang = lang;
  const titleKey = document.body?.dataset?.titleKey;
  if (titleKey) document.title = t(titleKey);
  for (const el of root.querySelectorAll("[data-i18n]")) {
    if (el.dataset.i18nLock === "1") continue;
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll("[data-i18n-placeholder]")) {
    el.setAttribute("placeholder", t(el.dataset.i18nPlaceholder));
  }
  for (const el of root.querySelectorAll("[data-i18n-aria]")) {
    el.setAttribute("aria-label", t(el.dataset.i18nAria));
  }
  for (const btn of root.querySelectorAll("[data-lang]")) {
    const selected = btn.dataset.lang === lang;
    btn.setAttribute("aria-pressed", selected ? "true" : "false");
  }
  const theme = currentTheme();
  for (const btn of root.querySelectorAll("[data-theme-choice]")) {
    const selected = btn.dataset.themeChoice === theme;
    btn.setAttribute("aria-pressed", selected ? "true" : "false");
  }
}

export function currentTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme = currentTheme()) {
  const next = theme === "light" ? "light" : "dark";
  if (next === "light") document.documentElement.dataset.theme = "light";
  else delete document.documentElement.dataset.theme;
  for (const btn of document.querySelectorAll("[data-theme-choice]")) {
    const selected = btn.dataset.themeChoice === next;
    btn.setAttribute("aria-pressed", selected ? "true" : "false");
  }
}

function ensureToolbar() {
  let toolbar = document.querySelector(".toolbar");
  if (toolbar) return toolbar;
  toolbar = document.createElement("div");
  toolbar.className = "toolbar";
  const main = document.querySelector("main");
  const brand = main?.querySelector(".site-brand");
  if (brand) brand.after(toolbar);
  else main?.prepend(toolbar);
  return toolbar;
}

export function mountThemeToggle() {
  applyTheme();
  if (document.querySelector(".theme-toggle")) {
    applyI18n();
    return;
  }
  const bar = document.createElement("div");
  bar.className = "theme-toggle";
  bar.setAttribute("role", "group");
  bar.dataset.i18nAria = "theme.label";
  bar.innerHTML = `
    <button type="button" data-theme-choice="dark" data-i18n="theme.dark" aria-pressed="true">Oscuro</button>
    <button type="button" data-theme-choice="light" data-i18n="theme.light" aria-pressed="false">Claro</button>
  `;
  ensureToolbar().prepend(bar);
  bar.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-theme-choice]");
    if (!btn) return;
    const next = btn.dataset.themeChoice === "light" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode still switches for this page */
    }
    applyTheme(next);
  });
  applyI18n();
}

export function mountLangToggle() {
  if (document.querySelector(".lang-toggle")) {
    applyI18n();
    return;
  }
  const bar = document.createElement("div");
  bar.className = "lang-toggle";
  bar.setAttribute("role", "group");
  bar.dataset.i18nAria = "lang.label";
  bar.innerHTML = `
    <button type="button" data-lang="es" aria-pressed="true">Español</button>
    <button type="button" data-lang="en" aria-pressed="false">English</button>
  `;
  ensureToolbar().append(bar);
  bar.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-lang]");
    if (!btn) return;
    localStorage.setItem(STORAGE_KEY, btn.dataset.lang === "en" ? "en" : "es");
    applyI18n();
    window.dispatchEvent(new Event("chispa-lang"));
  });
  applyI18n();
}

mountThemeToggle();
mountLangToggle();
