/**
 * Autenticación de las escrituras de la demo.
 * El token no se sirve en HOST público. En loopback la página local lo recibe.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

let writeToken = "";

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK.has(host.trim().toLowerCase());
}

export function configureWriteAuth(host: string): { token: string; injectIntoPage: boolean } {
  const fromEnv = process.env.CHISPAZO_WRITE_TOKEN?.trim() || "";
  if (!isLoopbackHost(host) && fromEnv.length < 16) {
    throw new Error("write_token_required_for_public_host");
  }
  writeToken = fromEnv || randomBytes(32).toString("hex");
  return { token: writeToken, injectIntoPage: isLoopbackHost(host) };
}

export function currentWriteToken(): string {
  return writeToken;
}

function bearerToken(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return "";
  const match = value.match(/^Bearer\s+(\S+)$/i);
  return match?.[1] || "";
}

export function writeAuthorized(header: string | string[] | undefined): boolean {
  if (!writeToken) return false;
  const presented = bearerToken(header);
  const expected = Buffer.from(writeToken);
  const actual = Buffer.from(presented);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function crossSiteBlocked(headers: {
  "sec-fetch-site"?: string | string[];
  origin?: string | string[];
  host?: string | string[];
}): boolean {
  const site = Array.isArray(headers["sec-fetch-site"])
    ? headers["sec-fetch-site"][0]
    : headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return true;

  const origin = Array.isArray(headers.origin) ? headers.origin[0] : headers.origin;
  if (!origin) return false;
  const host = Array.isArray(headers.host) ? headers.host[0] : headers.host;
  if (!host) return true;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}
