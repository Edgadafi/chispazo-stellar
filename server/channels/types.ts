export type ChannelName = "simulator" | "whatsapp";

export type InboundText = {
  channel: ChannelName;
  peerId: string;
  messageId: string;
  text: string;
};

export type OutboundPart =
  | { type: "text"; text: string }
  | { type: "image"; url: string; caption: string }
  | { type: "document"; url: string; filename: string; caption: string };

export type OutboundMessage = {
  parts: OutboundPart[];
};
