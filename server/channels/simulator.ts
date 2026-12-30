import { randomBytes } from "node:crypto";
import { loadOrCreateSession, readOutbound, requireSimulatorSession } from "./store.js";
import { handleInboundText } from "./dispatch.js";

export function openSimulatorSession(existingId?: string) {
  if (existingId) {
    const session = requireSimulatorSession(existingId);
    return { session_id: session.id };
  }
  const peer = "sim_" + randomBytes(8).toString("hex");
  const session = loadOrCreateSession("simulator", peer);
  return { session_id: session.id };
}

export async function postSimulatorMessage(input: {
  sessionId: string;
  messageId: string;
  text: string;
  publicOrigin: string;
}) {
  const session = requireSimulatorSession(input.sessionId);
  return handleInboundText({
    channel: "simulator",
    peerId: session.peer_id,
    messageId: input.messageId,
    text: input.text,
    publicOrigin: input.publicOrigin,
  });
}

export function pollSimulator(sessionId: string, afterId: number) {
  requireSimulatorSession(sessionId);
  return { messages: readOutbound(sessionId, afterId) };
}
