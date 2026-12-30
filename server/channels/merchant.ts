/**
 * Canal del asistente del comercio. El panel web pide el token de escritura.
 * WhatsApp solo entra si el remitente es el número autorizado.
 */
import { randomBytes } from "node:crypto";
import {
  getMerchantSession,
  getMerchantSessionById,
  insertOutbox,
  listOutbox,
  upsertMerchantSession,
  type MerchantSession,
} from "../db.js";
import { emptyMerchantState, handleMerchantTurn, type MerchantState } from "../bots/merchant.js";
import { inboundAlreadyClaimed, claimInbound } from "./store.js";
import type { ChannelName, OutboundMessage } from "./types.js";
import { sendWhatsApp } from "./whatsapp.js";

function readMerchantState(session: MerchantSession): MerchantState {
  try {
    const parsed = JSON.parse(session.state_json) as MerchantState;
    return { pending_invoice_id: parsed.pending_invoice_id ?? null };
  } catch {
    return emptyMerchantState();
  }
}

export function loadOrCreateMerchantSession(channel: ChannelName, peerId: string): MerchantSession {
  const existing = getMerchantSession(channel, peerId);
  if (existing) return existing;
  const row: MerchantSession = {
    id: "mer_" + randomBytes(8).toString("hex"),
    channel,
    peer_id: peerId,
    state_json: JSON.stringify(emptyMerchantState()),
    updated_at: new Date().toISOString(),
  };
  upsertMerchantSession(row);
  return getMerchantSession(channel, peerId) ?? row;
}

export function requireMerchantSession(sessionId: string): MerchantSession {
  const session = getMerchantSessionById(sessionId);
  if (!session) throw new Error("session_not_found");
  return session;
}

export function openMerchantPanelSession(existingId?: string) {
  if (existingId) {
    const session = requireMerchantSession(existingId);
    return { session_id: session.id };
  }
  const session = loadOrCreateMerchantSession("simulator", "web_merchant");
  return { session_id: session.id };
}

async function deliver(channel: ChannelName, peerId: string, sessionId: string, message: OutboundMessage) {
  insertOutbox(sessionId, JSON.stringify(message));
  if (channel === "whatsapp") await sendWhatsApp(peerId, message);
}

export async function handleMerchantInbound(input: {
  channel: ChannelName;
  peerId: string;
  messageId: string;
  text: string;
  publicOrigin: string;
}): Promise<{ duplicate: boolean; sessionId: string; replies: OutboundMessage | null }> {
  if (inboundAlreadyClaimed(input.messageId, input.channel)) {
    const session = loadOrCreateMerchantSession(input.channel, input.peerId);
    return { duplicate: true, sessionId: session.id, replies: null };
  }
  const session = loadOrCreateMerchantSession(input.channel, input.peerId);
  if (!claimInbound(input.messageId, input.channel, session.id, `merchant:${input.peerId}`)) {
    return { duplicate: true, sessionId: session.id, replies: null };
  }
  const turn = await handleMerchantTurn({
    text: input.text,
    state: readMerchantState(session),
    publicOrigin: input.publicOrigin,
  });
  session.state_json = JSON.stringify(turn.state);
  session.updated_at = new Date().toISOString();
  upsertMerchantSession(session);
  const replies = { parts: turn.parts };
  await deliver(input.channel, input.peerId, session.id, replies);
  return { duplicate: false, sessionId: session.id, replies };
}

export function pollMerchant(sessionId: string, afterId: number) {
  requireMerchantSession(sessionId);
  return {
    messages: listOutbox(sessionId, afterId).map((row) => ({
      id: row.id,
      message: JSON.parse(row.payload_json) as OutboundMessage,
    })),
  };
}
