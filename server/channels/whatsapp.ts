/**
 * Adaptador de WhatsApp Cloud API.
 * Sin credenciales la demo usa solo el simulador. Con credenciales verifica
 * el token del webhook y la firma X-Hub-Signature-256.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { OutboundMessage } from "./types.js";

export type WhatsAppConfig = {
  mode: "demo" | "cloud";
  token: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  testNumber: string;
};

export function whatsappConfig(): WhatsAppConfig {
  const token = process.env.WHATSAPP_TOKEN?.trim() || "";
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || "";
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim() || "";
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim() || "";
  const testNumber = process.env.WHATSAPP_TEST_NUMBER?.trim() || "";
  const ready = Boolean(token && phoneNumberId && appSecret && verifyToken);
  return {
    mode: ready ? "cloud" : "demo",
    token,
    phoneNumberId,
    appSecret,
    verifyToken,
    testNumber,
  };
}

export function verifyWebhookChallenge(query: URLSearchParams): string | null {
  const cfg = whatsappConfig();
  if (cfg.mode !== "cloud") return null;
  const mode = query.get("hub.mode") || "";
  const token = query.get("hub.verify_token") || "";
  const challenge = query.get("hub.challenge") || "";
  if (mode !== "subscribe" || !challenge) return null;
  const expected = Buffer.from(cfg.verifyToken);
  const actual = Buffer.from(token);
  if (actual.length !== expected.length) return null;
  if (!timingSafeEqual(actual, expected)) return null;
  return challenge;
}

export function verifyWebhookSignature(rawBody: Buffer, header: string | string[] | undefined): boolean {
  const cfg = whatsappConfig();
  if (cfg.mode !== "cloud") return false;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || !value.startsWith("sha256=")) return false;
  const presented = value.slice("sha256=".length).trim().toLowerCase();
  const digest = createHmac("sha256", cfg.appSecret).update(rawBody).digest("hex");
  const actual = Buffer.from(presented);
  const expected = Buffer.from(digest);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export type WhatsAppInbound = {
  messageId: string;
  from: string;
  text: string;
};

export function parseWhatsAppPayload(body: unknown): WhatsAppInbound[] {
  if (!body || typeof body !== "object") return [];
  const entries = (body as { entry?: unknown }).entry;
  if (!Array.isArray(entries)) return [];
  const out: WhatsAppInbound[] = [];
  for (const entry of entries) {
    const changes = entry && typeof entry === "object" ? (entry as { changes?: unknown }).changes : null;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const value = change && typeof change === "object" ? (change as { value?: unknown }).value : null;
      const messages = value && typeof value === "object" ? (value as { messages?: unknown }).messages : null;
      if (!Array.isArray(messages)) continue;
      for (const message of messages) {
        if (!message || typeof message !== "object") continue;
        const row = message as {
          id?: unknown;
          from?: unknown;
          type?: unknown;
          text?: { body?: unknown };
        };
        const messageId = String(row.id || "").trim();
        const from = String(row.from || "").trim();
        const text = row.type === "text" ? String(row.text?.body || "").trim() : "";
        if (!messageId || !from || !text) continue;
        out.push({ messageId, from, text });
      }
    }
  }
  return out;
}

export function allowedTestSender(from: string): boolean {
  const cfg = whatsappConfig();
  if (!cfg.testNumber) return true;
  const expected = cfg.testNumber.replace(/\D/g, "");
  const actual = from.replace(/\D/g, "");
  return Boolean(expected) && actual === expected;
}

async function graphSend(payload: Record<string, unknown>) {
  const cfg = whatsappConfig();
  if (cfg.mode !== "cloud") return;
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.phoneNumberId)}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${cfg.token}`,
    },
    body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
  });
  if (!res.ok) {
    throw new Error(`whatsapp_send_failed_${res.status}`);
  }
}

export async function sendWhatsApp(to: string, message: OutboundMessage) {
  for (const part of message.parts) {
    if (part.type === "text") {
      await graphSend({ to, type: "text", text: { body: part.text, preview_url: true } });
    } else if (part.type === "document") {
      await graphSend({
        to,
        type: "document",
        document: { link: part.url, filename: part.filename, caption: part.caption },
      });
    } else {
      await graphSend({
        to,
        type: "image",
        image: { link: part.url, caption: part.caption },
      });
    }
  }
}
