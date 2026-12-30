/**
 * Conversión explícita a la unidad mínima del token.
 * Usa enteros. No redondea con punto flotante.
 */

export function parseDecimal(value: string): { num: bigint; scale: bigint } {
  const trimmed = value.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) throw new Error("quote_invalid");
  const [whole, frac = ""] = trimmed.split(".");
  const digits = `${whole}${frac}`.replace(/^0+(?=\d)/, "") || "0";
  return { num: BigInt(digits), scale: 10n ** BigInt(frac.length) };
}

export function toSmallestUnit(input: {
  amountCents: number;
  decimals: number;
  referencePerMxn: string;
}): bigint {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error("invalid_amount");
  }
  if (!Number.isInteger(input.decimals) || input.decimals < 0 || input.decimals > 18) {
    throw new Error("decimals_invalid");
  }
  const quote = parseDecimal(input.referencePerMxn);
  if (quote.num <= 0n) throw new Error("quote_invalid");
  const numerator = BigInt(input.amountCents) * quote.num * 10n ** BigInt(input.decimals);
  const denominator = 100n * quote.scale;
  if (numerator % denominator !== 0n) throw new Error("amount_not_exact");
  const units = numerator / denominator;
  if (units <= 0n) throw new Error("invalid_amount");
  return units;
}

export function unitsToString(units: bigint): string {
  if (units < 0n) throw new Error("invalid_amount");
  return units.toString(10);
}
