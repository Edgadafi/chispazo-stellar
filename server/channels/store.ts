import { randomBytes } from "node:crypto";
import {
  countCustomerSessions,
  countCustomerSessionsForClient,
  countInboundForClient,
  countInboundForSession,
  countInboundMessages,
  countOutbox,
  inboundMessageSeen,
  getCustomerSession,
  getCustomerSessionById,
  insertOutbox,
  listOutbox,
  prunePublicCustomerData,
  rememberInboundMessage,
  upsertCustomerSession,
  type CustomerSession,
} from "../db.js";
import { publicLimits, retentionCutoff } from "../limits.js";
import { emptyCustomerState, type CustomerState } from "../bots/customer.js";
import type { ChannelName, OutboundMessage } from "./types.js";

function pruneExpiredPublicRows() {
  prunePublicCustomerData(retentionCutoff());
}

export function inboundKey(messageId: string, channel: ChannelName): string | null {
  const id = messageId.trim();
  if (id.length < 1 || id.length > 180) return null;
  return `${channel}:${id}`;
}

export function inboundAlreadyClaimed(messageId: string, channel: ChannelName): boolean {
  const stored = inboundKey(messageId, channel);
  if (!stored) return true;
  pruneExpiredPublicRows();
  return inboundMessageSeen(stored);
}

export function claimInbound(
  messageId: string,
  channel: ChannelName,
  sessionId: string,
  clientKey?: string,
): boolean {
  const stored = inboundKey(messageId, channel);
  if (!stored) return false;
  pruneExpiredPublicRows();
  if (inboundMessageSeen(stored)) return false;
  const limits = publicLimits();
  if (countInboundForSession(sessionId) >= limits.maxInboundPerSession) throw new Error("rate_limited");
  if (clientKey && countInboundForClient(clientKey) >= limits.maxInboundPerClient) {
    throw new Error("rate_limited");
  }
  if (countInboundMessages() >= limits.maxInbound) throw new Error("rate_limited");
  return rememberInboundMessage(stored, channel, sessionId, clientKey ?? null);
}

export function loadOrCreateSession(
  channel: ChannelName,
  peerId: string,
  clientKey?: string,
): CustomerSession {
  const existing = getCustomerSession(channel, peerId);
  if (existing) return existing;
  pruneExpiredPublicRows();
  const limits = publicLimits();
  if (clientKey && countCustomerSessionsForClient(clientKey) >= limits.maxSessionsPerClient) {
    throw new Error("rate_limited");
  }
  if (countCustomerSessions() >= limits.maxSessions) throw new Error("rate_limited");
  const row: CustomerSession = {
    id: "ses_" + randomBytes(8).toString("hex"),
    channel,
    peer_id: peerId,
    state_json: JSON.stringify(emptyCustomerState()),
    updated_at: new Date().toISOString(),
    client_key: clientKey ?? null,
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
  pruneExpiredPublicRows();
  if (countOutbox(sessionId) >= publicLimits().maxOutboxPerSession) throw new Error("rate_limited");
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
