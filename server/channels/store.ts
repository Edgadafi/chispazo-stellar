import { randomBytes } from "node:crypto";
import {
  getCustomerSession,
  getCustomerSessionById,
  insertOutbox,
  listOutbox,
  rememberInboundMessage,
  upsertCustomerSession,
  type CustomerSession,
} from "../db.js";
import { emptyCustomerState, type CustomerState } from "../bots/customer.js";
import type { ChannelName, OutboundMessage } from "./types.js";

export function claimInbound(messageId: string, channel: ChannelName): boolean {
  const id = messageId.trim();
  if (id.length < 1 || id.length > 180) return false;
  return rememberInboundMessage(`${channel}:${id}`, channel);
}

export function loadOrCreateSession(channel: ChannelName, peerId: string): CustomerSession {
  const existing = getCustomerSession(channel, peerId);
  if (existing) return existing;
  const row: CustomerSession = {
    id: "ses_" + randomBytes(8).toString("hex"),
    channel,
    peer_id: peerId,
    state_json: JSON.stringify(emptyCustomerState()),
    updated_at: new Date().toISOString(),
  };
  upsertCustomerSession(row);
  return getCustomerSession(channel, peerId) ?? row;
}

export function readState(session: CustomerSession): CustomerState {
  try {
    const parsed = JSON.parse(session.state_json) as CustomerState;
    return {
      cart: Array.isArray(parsed.cart) ? parsed.cart : [],
      open_receivable_id: parsed.open_receivable_id ?? null,
    };
  } catch {
    return emptyCustomerState();
  }
}

export function saveState(session: CustomerSession, state: CustomerState) {
  session.state_json = JSON.stringify(state);
  session.updated_at = new Date().toISOString();
  upsertCustomerSession(session);
}

export function enqueueOutbound(sessionId: string, message: OutboundMessage) {
  insertOutbox(sessionId, JSON.stringify(message));
}

export function readOutbound(sessionId: string, afterId: number) {
  return listOutbox(sessionId, afterId).map((row) => ({
    id: row.id,
    message: JSON.parse(row.payload_json) as OutboundMessage,
  }));
}

export function requireSimulatorSession(sessionId: string): CustomerSession {
  const session = getCustomerSessionById(sessionId);
  if (!session || session.channel !== "simulator") throw new Error("session_not_found");
  return session;
}
