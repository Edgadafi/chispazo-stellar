/**
 * Recibos verificables. El PDF lleva un QR hacia /verificar/:id.
 * La página recalcula el hash con la sal local y lo compara con el contrato.
 * RFC y datos fiscales no entran al recibo ni a la cadena.
 */
import PDFDocument from "pdfkit";
import { getCustomerOrderByReceivable, getReceiptPayload } from "./db.js";
import { attachReceipt, getReceivable } from "./flow.js";
import { saltedHashHex } from "./hash.js";
import { formatMxn, receiptText, type PublicCharge } from "./orders.js";
import { chainConfigured, readReceivableOnChain } from "./relayer.js";
import { qrPng } from "./qr.js";
import { t } from "./lang.js";

export type ReceiptVerification = {
  id: string;
  found: boolean;
  paid: boolean;
  amount_cents: number | null;
  tax_cents: number | null;
  treasury_cents: number | null;
  tax_is_estimate: true | null;
  receipt_text: string | null;
  recomputed_hash: string | null;
  local_hash: string | null;
  chain_hash: string | null;
  local_match: boolean;
  chain_match: boolean | null;
  verified: boolean;
  chain_status: "local_only" | "pending" | "submitted" | "unavailable";
  stellar_expert_url: string | null;
  note: string;
};

function payloadFromOrder(receivableId: string): string | null {
  const order = getCustomerOrderByReceivable(receivableId);
  const receivable = getReceivable(receivableId);
  if (!receivable || receivable.status === "issued") return null;
  if (order) {
    const items = JSON.parse(order.items_json) as PublicCharge["items"];
    const charge: PublicCharge = {
      order_id: order.id,
      receivable_id: receivable.id,
      amount_cents: order.total_cents,
      items,
      status: "paid",
      expires_at: order.expires_at,
      expired: false,
      paid_at: order.paid_at ?? receivable.settled_at,
      receipt: null,
      stellar_expert_url: receivable.stellar_expert_url,
      tax_cents: receivable.tax_cents,
      treasury_cents: receivable.treasury_cents,
      tax_is_estimate: true,
    };
    return receiptText(charge);
  }
  return [
    "Recibo ChIspA",
    `Cuenta ${receivable.id}`,
    `Total ${formatMxn(receivable.amount_cents)}`,
    `Reserva fiscal estimada ${formatMxn(receivable.tax_cents)}`,
    `Tesorería ${formatMxn(receivable.treasury_cents)}`,
    "La reserva es una estimación: total × 16 / 116.",
    receivable.stellar_expert_url || "",
    "Demo. El pago bancario es simulado. No se mueve dinero real.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function receiptPayloadFor(receivableId: string): string | null {
  return getReceiptPayload(receivableId) || payloadFromOrder(receivableId);
}

export async function ensureReceipt(receivableId: string): Promise<string> {
  const receivable = getReceivable(receivableId);
  if (!receivable) throw new Error("receivable_not_found");
  if (receivable.status === "issued") throw new Error("receivable_not_settled");
  const existing = receiptPayloadFor(receivableId);
  if (receivable.receipt_hash && existing) return existing;
  const payload = existing || payloadFromOrder(receivableId);
  if (!payload) throw new Error("receipt_unavailable");
  await attachReceipt({ receivableId, receiptPayload: payload });
  return receiptPayloadFor(receivableId) || payload;
}

export async function verifyReceipt(receivableId: string): Promise<ReceiptVerification> {
  const receivable = getReceivable(receivableId);
  if (!receivable) {
    return {
      id: receivableId,
      found: false,
      paid: false,
      amount_cents: null,
      tax_cents: null,
      treasury_cents: null,
      tax_is_estimate: null,
      receipt_text: null,
      recomputed_hash: null,
      local_hash: null,
      chain_hash: null,
      local_match: false,
      chain_match: null,
      verified: false,
      chain_status: "unavailable",
      stellar_expert_url: null,
      note: t("No hay un recibo con ese identificador.", "There is no receipt with that identifier."),
    };
  }
  const paid = receivable.status === "settled" || receivable.status === "allocated";
  const payload = paid ? receiptPayloadFor(receivableId) : null;
  const recomputed = payload ? saltedHashHex(payload) : null;
  const localMatch = Boolean(recomputed && receivable.receipt_hash && recomputed === receivable.receipt_hash);
  let chainHash: string | null = null;
  let chainMatch: boolean | null = null;
  let chainStatus: ReceiptVerification["chain_status"] = receivable.chain_status;
  let note = t(
    "La reserva fiscal es una estimación. RFC y datos fiscales no están en este recibo.",
    "The tax reserve is an estimate. RFC and tax data are not on this receipt.",
  );
  if (chainConfigured()) {
    try {
      const onChain = await readReceivableOnChain(receivableId);
      chainHash = onChain?.receipt_hash ?? null;
      chainMatch = Boolean(recomputed && chainHash && recomputed === chainHash);
      chainStatus = onChain ? "submitted" : "unavailable";
      if (!onChain) {
        note = t(
          "El contrato no devolvió la cuenta. No se marca como verificado.",
          "The contract did not return the receivable. It is not marked verified.",
        );
      }
    } catch {
      chainStatus = "unavailable";
      chainMatch = false;
      note = t(
        "No se pudo leer el contrato. No se marca como verificado.",
        "The contract could not be read. It is not marked verified.",
      );
    }
  } else {
    chainMatch = null;
    chainStatus = "local_only";
    note = t(
      "Sin contrato desplegado. La comparación usa el hash local. RFC y datos fiscales no van a la cadena.",
      "No contract is deployed. Comparison uses the local hash. RFC and tax data do not go on chain.",
    );
  }
  const verified = Boolean(
    paid &&
      localMatch &&
      (chainConfigured() ? chainMatch === true : true),
  );
  return {
    id: receivable.id,
    found: true,
    paid,
    amount_cents: receivable.amount_cents,
    tax_cents: paid ? receivable.tax_cents : null,
    treasury_cents: paid ? receivable.treasury_cents : null,
    tax_is_estimate: paid ? true : null,
    receipt_text: payload,
    recomputed_hash: recomputed,
    local_hash: receivable.receipt_hash,
    chain_hash: chainHash,
    local_match: localMatch,
    chain_match: chainMatch,
    verified,
    chain_status: chainStatus,
    stellar_expert_url: receivable.stellar_expert_url,
    note,
  };
}

export async function receiptPdf(receivableId: string, publicOrigin: string): Promise<Buffer> {
  const receivable = getReceivable(receivableId);
  if (!receivable) throw new Error("receivable_not_found");
  if (receivable.status === "issued") throw new Error("receivable_not_settled");
  const payload = getReceiptPayload(receivableId);
  if (!payload || !receivable.receipt_hash) throw new Error("receipt_unavailable");
  const hash = saltedHashHex(payload);
  if (hash !== receivable.receipt_hash) throw new Error("receipt_unavailable");
  const verifyUrl = `${publicOrigin.replace(/\/$/, "")}/verificar/${receivableId}`;
  const qr = await qrPng(verifyUrl);
  return await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.fontSize(18).text(t("Recibo ChIspA", "ChIspA receipt"), { align: "left" });
    doc.moveDown(0.4);
    doc.fontSize(10).fillColor("#334155").text(t("Demo de hackathon. El pago bancario es simulado.", "Hackathon demo. The bank payment is simulated."));
    doc.moveDown();
    doc.fillColor("#0f172a").fontSize(11).text(payload);
    doc.moveDown();
    doc.fontSize(10).text(`${t("Hash del recibo", "Receipt hash")}: ${hash}`);
    doc.text(`${t("Verificar", "Verify")}: ${verifyUrl}`);
    doc.moveDown();
    doc.image(qr, { width: 160 });
    doc.moveDown();
    doc.fontSize(9).fillColor("#334155").text(
      t(
        "El QR abre /verificar. Esa página recalcula el hash y lo compara con el contrato. RFC y datos fiscales no van en este PDF.",
        "The QR opens /verificar. That page recomputes the hash and compares it with the contract. RFC and tax data are not on this PDF.",
      ),
    );
    doc.end();
  });
}
