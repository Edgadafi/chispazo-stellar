import { handleCustomerTurn, paymentNotice } from "../bots/customer.js";
import {
  getCustomerOrderByReceivable,
  getCustomerSessionById,
} from "../db.js";
import {
  markOrderNotified,
  readPublicCharge,
  sessionForOrder,
  simulateCustomerPayment,
  type PublicCharge,
} from "../orders.js";
import { publicLimits, takeLimit } from "../limits.js";
import {
  claimInbound,
  enqueueOutbound,
  inboundAlreadyClaimed,
  loadOrCreateSession,
  readState,
  saveState,
} from "./store.js";
import type { ChannelName, InboundText, OutboundMessage } from "./types.js";
import { sendWhatsApp } from "./whatsapp.js";

async function deliver(channel: ChannelName, peerId: string, sessionId: string, message: OutboundMessage) {
  enqueueOutbound(sessionId, message);
  if (channel === "whatsapp") {
    await sendWhatsApp(peerId, message);
  }
}

export async function handleInboundText(
  input: InboundText & { publicOrigin: string; clientKey?: string },
): Promise<{
  duplicate: boolean;
  sessionId: string;
  replies: OutboundMessage | null;
}> {
  const clientKey = input.clientKey || (input.channel === "whatsapp" ? `wa:${input.peerId}` : undefined);
  if (inboundAlreadyClaimed(input.messageId, input.channel)) {
    const session = loadOrCreateSession(input.channel, input.peerId, clientKey);
    return { duplicate: true, sessionId: session.id, replies: null };
  }
  const session = loadOrCreateSession(input.channel, input.peerId, clientKey);
  if (!takeLimit(`msg:${session.id}`, publicLimits().messagesPerSession)) {
    throw new Error("rate_limited");
  }
  if (!claimInbound(input.messageId, input.channel, session.id, clientKey)) {
    return { duplicate: true, sessionId: session.id, replies: null };
  }
  const turn = await handleCustomerTurn({
    sessionId: session.id,
    text: input.text,
    state: readState(session),
    publicOrigin: input.publicOrigin,
  });
  saveState(session, turn.state);
  const replies = { parts: turn.parts };
  await deliver(input.channel, input.peerId, session.id, replies);
  return { duplicate: false, sessionId: session.id, replies };
}

export async function notifyCustomerPaid(charge: PublicCharge) {
  const order = getCustomerOrderByReceivable(charge.receivable_id);
  if (!order || order.notified_at) return;
  const session = sessionForOrder(order);
  if (!session) return;
  const message = { parts: paymentNotice(charge) };
  await deliver(session.channel as ChannelName, session.peer_id, session.id, message);
  markOrderNotified(order.id);
}

export async function payChargeAndNotify(receivableId: string, payToken: string): Promise<PublicCharge> {
  const charge = await simulateCustomerPayment(receivableId, payToken);
  await notifyCustomerPaid(charge);
  return charge;
}

export function sessionChannel(sessionId: string): ChannelName | null {
  const session = getCustomerSessionById(sessionId);
  if (!session) return null;
  return session.channel === "whatsapp" ? "whatsapp" : "simulator";
}

export { readPublicCharge };
