/**
 * Autenticación de las escrituras de la demo.
 * El token no se incrusta en la página. HOST público exige token y TLS.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

let writeToken = "";
let allowedHosts = new Set<string>(LOOPBACK);

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK.has(host.trim().toLowerCase());
}

export function hostnameFromHostHeader(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return "";
  const trimmed = value.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? "" : trimmed.slice(1, end);
  }
  return trimmed.split(":")[0] || "";
}

export function configureAllowedHosts(bindHost: string) {
  const next = new Set<string>();
  if (isLoopbackHost(bindHost)) {
    for (const host of LOOPBACK) next.add(host);
  } else {
    next.add(bindHost.trim().toLowerCase());
    const extra = process.env.CHISPAZO_ALLOWED_HOSTS?.trim() || "";
    for (const host of extra.split(",")) {
      const name = host.trim().toLowerCase();
      if (name) next.add(name);
    }
    if (bindHost === "0.0.0.0" || bindHost === "::") {
      if (next.size <= 1) throw new Error("allowed_hosts_required_for_public_bind");
    }
  }
  allowedHosts = next;
}

export function hostAllowed(header: string | string[] | undefined): boolean {
  const hostname = hostnameFromHostHeader(header);
  if (!hostname) return false;
  if (allowedHosts.has(hostname)) return true;
  if (process.env.VERCEL && hostname.endsWith(".vercel.app")) return true;
  return false;
}

export function loadTlsOptions(): { cert: Buffer; key: Buffer } | null {
  const certPath = process.env.CHISPAZO_TLS_CERT?.trim() || "";
  const keyPath = process.env.CHISPAZO_TLS_KEY?.trim() || "";
  if (!certPath && !keyPath) return null;
  if (!certPath || !keyPath || !existsSync(certPath) || !existsSync(keyPath)) {
    throw new Error("tls_cert_or_key_missing");
  }
  return { cert: readFileSync(certPath), key: readFileSync(keyPath) };
}

export function configureWriteAuth(host: string): { token: string } {
  const fromEnv = process.env.CHISPAZO_WRITE_TOKEN?.trim() || "";
  if (!isLoopbackHost(host) && fromEnv.length < 16) {
    throw new Error("write_token_required_for_public_host");
  }
  if (!isLoopbackHost(host) && !loadTlsOptions()) {
    throw new Error("tls_required_for_public_host");
  }
  writeToken = fromEnv || randomBytes(32).toString("hex");
  configureAllowedHosts(host);
  return { token: writeToken };
}

/** En Vercel el TLS lo termina la plataforma. El token de escritura sigue siendo obligatorio. */
export function configureVercelAuth(): { token: string } {
  const fromEnv = process.env.CHISPAZO_WRITE_TOKEN?.trim() || "";
  if (fromEnv.length < 16) throw new Error("write_token_required_for_public_host");
  writeToken = fromEnv;
  const next = new Set<string>();
  const extras = [
    process.env.CHISPAZO_ALLOWED_HOSTS || "",
    process.env.VERCEL_URL || "",
    process.env.VERCEL_PROJECT_PRODUCTION_URL || "",
    process.env.VERCEL_BRANCH_URL || "",
    "chispazo-stellar.vercel.app",
  ];
  for (const group of extras) {
    for (const host of group.split(",")) {
      const name = host.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0] || "";
      if (name) next.add(name);
    }
  }
  allowedHosts = next;
  return { token: writeToken };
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
