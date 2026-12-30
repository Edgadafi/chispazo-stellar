/**
 * Cotización de referencia para cuentas por cobrar en MXN.
 * Si no hay un feed configurado, el resultado queda marcado simulated_fallback.
 * No inventa un precio de mercado.
 */

export type QuoteSource = "oracle" | "simulated_fallback";

export type MxnQuote = {
  source: QuoteSource;
  /** Unidades de referencia por 1 MXN, solo para el registro. */
  reference_per_mxn: string;
  as_of: string;
  note: string;
};

const QUOTE_RE = /^\d+(\.\d+)?$/;

export function parseQuoteReference(value: string): string {
  const trimmed = value.trim();
  if (!QUOTE_RE.test(trimmed)) throw new Error("quote_invalid");
  if (!(Number(trimmed) > 0) || !Number.isFinite(Number(trimmed))) throw new Error("quote_invalid");
  return trimmed;
}

export async function quoteMxn(): Promise<MxnQuote> {
  const feed = process.env.STELLAR_QUOTE_URL?.trim() || "";
  if (feed) {
    try {
      const res = await fetch(feed, { headers: { accept: "application/json" } });
      if (res.ok) {
        const body = (await res.json()) as { reference_per_mxn?: unknown };
        const value = String(body.reference_per_mxn ?? "").trim();
        if (value && QUOTE_RE.test(value) && Number.isFinite(Number(value)) && Number(value) > 0) {
          return {
            source: "oracle",
            reference_per_mxn: value,
            as_of: new Date().toISOString(),
            note: "Cotización leída del feed configurado.",
          };
        }
      }
    } catch {
      /* cae al respaldo explícito */
    }
  }
  return {
    source: "simulated_fallback",
    reference_per_mxn: "1",
    as_of: new Date().toISOString(),
    note: "No hay feed nativo en esta demo. La referencia 1 es un respaldo simulado, no un precio de mercado.",
  };
}
