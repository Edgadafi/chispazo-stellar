/**
 * Adaptador CFDI 4.0.
 * demo: XML de ejemplo sin validez fiscal.
 * sandbox: PAC de prueba, por ejemplo Facturapi, solo con llave sk_test.
 * El comercio confirma antes de emitir. Cada venta se factura una sola vez.
 * RFC y datos fiscales se quedan en SQLite. Nunca van a la cadena.
 */
import { randomBytes } from "node:crypto";
import {
  claimInvoiceIssue,
  getInvoice,
  getMeta,
  getReceivableRow,
  setMeta,
  upsertInvoice,
  type StoredInvoice,
} from "./db.js";
import { getCustomerOrderByReceivable } from "./db.js";
import { fiscalSplit } from "./hash.js";

export type FiscalProfile = {
  issuer_rfc: string;
  issuer_name: string;
  issuer_regime: string;
  issuer_zip: string;
  customer_rfc: string;
  customer_name: string;
  customer_regime: string;
  customer_zip: string;
  uso_cfdi: string;
};

export type InvoicePreview = {
  receivable_id: string;
  amount_cents: number;
  tax_cents: number;
  treasury_cents: number;
  tax_is_estimate: true;
  mode: "demo" | "sandbox";
  status: "pending_confirm" | "issued";
  already_issued: boolean;
  note: string;
};

const PROFILE_KEY = "fiscal_profile";
const RFC_RE = /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/;

const DEMO_PROFILE: FiscalProfile = {
  issuer_rfc: "EKU9003173C9",
  issuer_name: "COMERCIO DEMO CHISPA",
  issuer_regime: "601",
  issuer_zip: "06000",
  customer_rfc: "XAXX010101000",
  customer_name: "PUBLICO EN GENERAL",
  customer_regime: "616",
  customer_zip: "06000",
  uso_cfdi: "S01",
};

function cleanRfc(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-ZÑ&0-9]/g, "");
}

export function cfdiMode(): "demo" | "sandbox" {
  const mode = (process.env.CFDI_MODE || "demo").trim().toLowerCase();
  const key = process.env.FACTURAPI_API_KEY?.trim() || "";
  if (mode === "sandbox" && key.startsWith("sk_test_")) return "sandbox";
  return "demo";
}

export function readFiscalProfile(): FiscalProfile {
  const raw = getMeta(PROFILE_KEY);
  if (!raw) return { ...DEMO_PROFILE };
  try {
    const parsed = JSON.parse(raw) as Partial<FiscalProfile>;
    return {
      issuer_rfc: cleanRfc(parsed.issuer_rfc || DEMO_PROFILE.issuer_rfc),
      issuer_name: String(parsed.issuer_name || DEMO_PROFILE.issuer_name).slice(0, 120),
      issuer_regime: String(parsed.issuer_regime || DEMO_PROFILE.issuer_regime).slice(0, 3),
      issuer_zip: String(parsed.issuer_zip || DEMO_PROFILE.issuer_zip).replace(/\D/g, "").slice(0, 5),
      customer_rfc: cleanRfc(parsed.customer_rfc || DEMO_PROFILE.customer_rfc),
      customer_name: String(parsed.customer_name || DEMO_PROFILE.customer_name).slice(0, 120),
      customer_regime: String(parsed.customer_regime || DEMO_PROFILE.customer_regime).slice(0, 3),
      customer_zip: String(parsed.customer_zip || DEMO_PROFILE.customer_zip).replace(/\D/g, "").slice(0, 5),
      uso_cfdi: String(parsed.uso_cfdi || DEMO_PROFILE.uso_cfdi).slice(0, 3).toUpperCase(),
    };
  } catch {
    return { ...DEMO_PROFILE };
  }
}

export function saveFiscalProfile(input: Partial<FiscalProfile>): FiscalProfile {
  const current = readFiscalProfile();
  const next: FiscalProfile = {
    issuer_rfc: cleanRfc(input.issuer_rfc || current.issuer_rfc),
    issuer_name: String(input.issuer_name || current.issuer_name).slice(0, 120),
    issuer_regime: String(input.issuer_regime || current.issuer_regime).slice(0, 3),
    issuer_zip: String(input.issuer_zip || current.issuer_zip).replace(/\D/g, "").slice(0, 5),
    customer_rfc: cleanRfc(input.customer_rfc || current.customer_rfc),
    customer_name: String(input.customer_name || current.customer_name).slice(0, 120),
    customer_regime: String(input.customer_regime || current.customer_regime).slice(0, 3),
    customer_zip: String(input.customer_zip || current.customer_zip).replace(/\D/g, "").slice(0, 5),
    uso_cfdi: String(input.uso_cfdi || current.uso_cfdi).slice(0, 3).toUpperCase(),
  };
  if (!RFC_RE.test(next.issuer_rfc) || !RFC_RE.test(next.customer_rfc)) {
    throw new Error("rfc_invalid");
  }
  if (next.issuer_zip.length !== 5 || next.customer_zip.length !== 5) {
    throw new Error("zip_invalid");
  }
  setMeta(PROFILE_KEY, JSON.stringify(next));
  return next;
}

function money(cents: number): string {
  return (cents / 100).toFixed(2);
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function demoXml(receivableId: string, amountCents: number, profile: FiscalProfile): string {
  const split = fiscalSplit(amountCents);
  const uuid = `DEMO-${randomBytes(8).toString("hex").toUpperCase()}`;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!-- CFDI 4.0 de ejemplo. SIN VALIDEZ FISCAL. No se envia al SAT. -->`,
    `<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Serie="DEMO" Folio="${xmlEscape(receivableId)}" Fecha="${new Date().toISOString()}" SubTotal="${money(split.treasury_cents)}" Total="${money(amountCents)}" Moneda="MXN" TipoDeComprobante="I" Exportacion="01" MetodoPago="PUE" FormaPago="03" LugarExpedicion="${xmlEscape(profile.issuer_zip)}">`,
    `  <cfdi:Emisor Rfc="${xmlEscape(profile.issuer_rfc)}" Nombre="${xmlEscape(profile.issuer_name)}" RegimenFiscal="${xmlEscape(profile.issuer_regime)}"/>`,
    `  <cfdi:Receptor Rfc="${xmlEscape(profile.customer_rfc)}" Nombre="${xmlEscape(profile.customer_name)}" DomicilioFiscalReceptor="${xmlEscape(profile.customer_zip)}" RegimenFiscalReceptor="${xmlEscape(profile.customer_regime)}" UsoCFDI="${xmlEscape(profile.uso_cfdi)}"/>`,
    `  <cfdi:Conceptos>`,
    `    <cfdi:Concepto ClaveProdServ="01010101" Cantidad="1" ClaveUnidad="ACT" Descripcion="Venta ${xmlEscape(receivableId)}" ValorUnitario="${money(split.treasury_cents)}" Importe="${money(split.treasury_cents)}" ObjetoImp="02">`,
    `      <cfdi:Impuestos><cfdi:Traslados><cfdi:Traslado Base="${money(split.treasury_cents)}" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="${money(split.tax_cents)}"/></cfdi:Traslados></cfdi:Impuestos>`,
    `    </cfdi:Concepto>`,
    `  </cfdi:Conceptos>`,
    `  <cfdi:Impuestos TotalImpuestosTrasladados="${money(split.tax_cents)}"><cfdi:Traslados><cfdi:Traslado Base="${money(split.treasury_cents)}" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="${money(split.tax_cents)}"/></cfdi:Traslados></cfdi:Impuestos>`,
    `  <cfdi:Complemento>`,
    `    <tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="1.1" UUID="${uuid}" FechaTimbrado="${new Date().toISOString()}" RfcProvCertif="DEMO000000XXX" SelloCFD="SIN_VALIDEZ_FISCAL" NoCertificadoSAT="00000000000000000000" SelloSAT="SIN_VALIDEZ_FISCAL"/>`,
    `  </cfdi:Complemento>`,
    `</cfdi:Comprobante>`,
  ].join("\n");
}

function invoiceItems(receivableId: string, amountCents: number) {
  const order = getCustomerOrderByReceivable(receivableId);
  if (order) {
    const items = JSON.parse(order.items_json) as Array<{ name: string; qty: number; unit_cents: number }>;
    return items.map((item) => ({
      quantity: item.qty,
      product: {
        description: item.name,
        product_key: "01010101",
        price: item.unit_cents / 100,
        tax_included: true,
        taxes: [{ type: "IVA", rate: 0.16 }],
      },
    }));
  }
  return [
    {
      quantity: 1,
      product: {
        description: `Venta ${receivableId}`,
        product_key: "01010101",
        price: amountCents / 100,
        tax_included: true,
        taxes: [{ type: "IVA", rate: 0.16 }],
      },
    },
  ];
}

async function issueSandbox(receivableId: string, amountCents: number, profile: FiscalProfile): Promise<{
  xml: string;
  uuid: string;
  pac_id: string;
}> {
  const key = process.env.FACTURAPI_API_KEY?.trim() || "";
  if (!key.startsWith("sk_test_")) throw new Error("cfdi_sandbox_unconfigured");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const created = await fetch("https://www.facturapi.io/v2/invoices", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
        "accept-language": "es",
      },
      body: JSON.stringify({
        customer: {
          legal_name: profile.customer_name,
          tax_id: profile.customer_rfc,
          tax_system: profile.customer_regime,
          address: { zip: profile.customer_zip },
        },
        items: invoiceItems(receivableId, amountCents),
        payment_form: "03",
        payment_method: "PUE",
        use: profile.uso_cfdi,
        currency: "MXN",
      }),
    });
    if (!created.ok) throw new Error("cfdi_sandbox_failed");
    const invoice = (await created.json()) as { id?: string; uuid?: string };
    const pacId = String(invoice.id || "");
    if (!pacId) throw new Error("cfdi_sandbox_failed");
    const xmlRes = await fetch(`https://www.facturapi.io/v2/invoices/${encodeURIComponent(pacId)}/xml`, {
      signal: controller.signal,
      headers: { authorization: `Bearer ${key}` },
    });
    if (!xmlRes.ok) throw new Error("cfdi_sandbox_failed");
    return {
      xml: await xmlRes.text(),
      uuid: String(invoice.uuid || pacId),
      pac_id: pacId,
    };
  } finally {
    clearTimeout(timer);
  }
}

function requireSettled(receivableId: string) {
  const row = getReceivableRow(receivableId);
  if (!row) throw new Error("receivable_not_found");
  if (row.status === "issued") throw new Error("receivable_not_settled");
  return row;
}

export function previewInvoice(receivableId: string): InvoicePreview {
  const row = requireSettled(receivableId);
  const existing = getInvoice(receivableId);
  const split = fiscalSplit(row.amount_cents);
  if (existing?.status === "issued") {
    return {
      receivable_id: receivableId,
      amount_cents: row.amount_cents,
      tax_cents: split.tax_cents,
      treasury_cents: split.treasury_cents,
      tax_is_estimate: true,
      mode: existing.mode === "sandbox" ? "sandbox" : "demo",
      status: "issued",
      already_issued: true,
      note: "Esta venta ya tiene CFDI. No se emite otra vez.",
    };
  }
  const mode = cfdiMode();
  upsertInvoice({
    receivable_id: receivableId,
    status: "pending_confirm",
    mode,
    xml: existing?.xml ?? null,
    uuid: existing?.uuid ?? null,
    pac_id: existing?.pac_id ?? null,
    created_at: existing?.created_at || new Date().toISOString(),
    issued_at: null,
  });
  return {
    receivable_id: receivableId,
    amount_cents: row.amount_cents,
    tax_cents: split.tax_cents,
    treasury_cents: split.treasury_cents,
    tax_is_estimate: true,
    mode,
    status: "pending_confirm",
    already_issued: false,
    note:
      mode === "demo"
        ? "CFDI de ejemplo sin validez fiscal. Escribe confirmar para emitirlo. RFC y datos fiscales no van a la cadena."
        : "Sandbox del PAC. Escribe confirmar para timbrar en prueba. RFC y datos fiscales no van a la cadena.",
  };
}

export async function confirmInvoice(receivableId: string): Promise<StoredInvoice> {
  const row = requireSettled(receivableId);
  const existing = getInvoice(receivableId);
  if (existing?.status === "issued") return existing;
  if (!existing || existing.status !== "pending_confirm") throw new Error("invoice_not_previewed");
  const profile = readFiscalProfile();
  const mode = cfdiMode();
  let xml = "";
  let uuid = "";
  let pacId: string | null = null;
  if (mode === "sandbox") {
    const issued = await issueSandbox(receivableId, row.amount_cents, profile);
    xml = issued.xml;
    uuid = issued.uuid;
    pacId = issued.pac_id;
  } else {
    xml = demoXml(receivableId, row.amount_cents, profile);
    uuid = xml.match(/UUID="([^"]+)"/)?.[1] || `DEMO-${receivableId}`;
  }
  upsertInvoice({
    ...existing,
    status: "pending_confirm",
    mode,
    xml,
    uuid,
    pac_id: pacId,
  });
  if (!claimInvoiceIssue(receivableId)) {
    const again = getInvoice(receivableId);
    if (again?.status === "issued") return again;
    throw new Error("invoice_issue_failed");
  }
  return getInvoice(receivableId)!;
}

export function publicInvoice(row: StoredInvoice) {
  return {
    receivable_id: row.receivable_id,
    status: row.status,
    mode: row.mode,
    uuid: row.uuid,
    issued_at: row.issued_at,
    fiscal_validity: row.mode === "demo" ? false : row.status === "issued",
    note:
      row.mode === "demo"
        ? "XML de ejemplo sin validez fiscal."
        : "CFDI emitido en sandbox del PAC. No es un timbrado de producción.",
  };
}
