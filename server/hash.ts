import { createHash } from "node:crypto";
import { hashSalt } from "./db.js";

/** Hash con sal local. La sal no sale del servidor ni entra a la cadena. */
export function saltedHash(value: string): Buffer {
  return createHash("sha256").update(hashSalt()).update("|").update(value, "utf8").digest();
}

export function saltedHashHex(value: string): string {
  return saltedHash(value).toString("hex");
}

export function fiscalSplit(amountCents: number): {
  tax_cents: number;
  treasury_cents: number;
  tax_is_estimate: true;
} {
  const tax = Math.trunc((amountCents * 16) / 116);
  return { tax_cents: tax, treasury_cents: amountCents - tax, tax_is_estimate: true };
}
