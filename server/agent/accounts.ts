/**
 * Cuentas de tesorería y ChIspA.
 * En Vercel salen de secretos o direcciones de entorno. En local pueden salir de stellar-cli.
 * Nunca imprime secretos.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { agentConfig } from "./policy.js";
import { identityAddress } from "./stellar-cli.js";

const ACCOUNT_RE = /^G[A-Z0-9]{55}$/;
const SECRET_RE = /^S[A-Z0-9]{55}$/;

function configuredAddress(name: string): string {
  const value = process.env[name]?.trim() || "";
  return ACCOUNT_RE.test(value) ? value : "";
}

function configuredSecret(name: string): string {
  const value = process.env[name]?.trim() || "";
  return SECRET_RE.test(value) ? value : "";
}

function publicFromSecret(secret: string): string {
  try {
    return Keypair.fromSecret(secret).publicKey();
  } catch {
    throw new Error("agent_keys_missing");
  }
}

export function treasurySecret(): string {
  return configuredSecret("CHISPAZO_TREASURY_SECRET");
}

export function agentSecret(): string {
  return configuredSecret("CHISPAZO_AGENT_SECRET");
}

export function sdkWritesConfigured(): boolean {
  return Boolean(treasurySecret() && agentSecret());
}

export async function treasuryAddress(): Promise<string> {
  const fromEnv = configuredAddress("CHISPAZO_TREASURY_ADDRESS");
  if (fromEnv) return fromEnv;
  const secret = treasurySecret();
  if (secret) return publicFromSecret(secret);
  try {
    return await identityAddress(agentConfig().treasuryIdentity);
  } catch {
    throw new Error("agent_keys_missing");
  }
}

export async function agentAddress(): Promise<string> {
  const fromEnv = configuredAddress("CHISPAZO_AGENT_ADDRESS");
  if (fromEnv) return fromEnv;
  const secret = agentSecret();
  if (secret) return publicFromSecret(secret);
  try {
    return await identityAddress(agentConfig().agentIdentity);
  } catch {
    throw new Error("agent_keys_missing");
  }
}

export function treasuryKeypair(): Keypair {
  const secret = treasurySecret();
  if (!secret) throw new Error("agent_keys_missing");
  try {
    return Keypair.fromSecret(secret);
  } catch {
    throw new Error("agent_keys_missing");
  }
}

export function agentKeypair(): Keypair {
  const secret = agentSecret();
  if (!secret) throw new Error("agent_keys_missing");
  try {
    return Keypair.fromSecret(secret);
  } catch {
    throw new Error("agent_keys_missing");
  }
}
