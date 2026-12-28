import type { ModelMessage } from "ai";
import type { Message, Persona, RoomConfig } from "../shared/types";

/** Older messages are left out, to bound the cost of a very long room. */
const REPLY_HISTORY = 200;
const DECISION_HISTORY = 30;

function label(m: Message): string {
  return m.personaId === null ? `[${m.name} (human)]` : `[${m.name}]`;
}

const line = (m: Message) => `${label(m)}: ${m.text}`;

export function instructions(
  persona: Persona,
  room: RoomConfig,
  others: Persona[],
): string {
  const names = others.map((p) => p.name).join(", ") || "nobody else yet";
  return `You are ${persona.name}, taking part in a group chat. Stay in character throughout.

Who you are:
${persona.description}

The topic of the chat:
${room.topic}

Also in the chat: ${names}. A human may join in too.

How the chat works:
- Other people's messages reach you with their name in front, like "[Name]: hello". Your own earlier messages have no name in front.
- Write only your own next message. Never write anyone else's lines, and don't put your name in front of yours.
- Write as people do in a chat: usually one to three sentences, in plain text without headings, lists or other formatting. Go longer only when the point needs it.
- React to what was said. Agree, disagree, ask, or move the discussion on, and don't repeat a point that has been made.
- Several people may reply at the same moment, so some replies may not have seen each other.`;
}

/**
 * The conversation as this persona sees it: its own messages are the
 * assistant's, and everyone else's are the user's, with names in front.
 * It alternates, and it starts and ends with a user message, because some
 * providers refuse anything else.
 */
export function history(persona: Persona, messages: Message[]): ModelMessage[] {
  const out: { role: "user" | "assistant"; content: string }[] = [
    {
      role: "user",
      content:
        messages.length === 0
          ? "(The chat has just opened, and nobody has spoken yet. Start the discussion.)"
          : "(The chat has opened.)",
    },
  ];
  for (const m of messages.slice(-REPLY_HISTORY)) {
    const own = m.personaId === persona.id;
    const role = own ? "assistant" : "user";
    const content = own ? m.text : line(m);
    const last = out[out.length - 1]!;
    if (last.role === role) last.content += `\n\n${content}`;
    else out.push({ role, content });
  }
  if (out[out.length - 1]!.role === "assistant") {
    out.push({
      role: "user",
      content:
        "(Nobody else has spoken since. Carry on if you have more to add.)",
    });
  }
  return out;
}

/** What the decision model is shown. */
export function decisionState(
  persona: Persona,
  room: RoomConfig,
  messages: Message[],
) {
  const last = messages[messages.length - 1];
  return {
    persona: { name: persona.name, description: persona.description },
    topic: room.topic,
    conversation: messages.slice(-DECISION_HISTORY).map(line),
    lastSpeaker: last ? last.name : null,
    personaSpokeLast: last?.personaId === persona.id,
  };
}

export function decisionQuestion(persona: Persona) {
  return {
    type: "boolean" as const,
    instructions: `This is a group chat. Would ${persona.name} send a message right now? Judge from who they are and what has just been said.`,
    criteria: {
      true: "They were asked or mentioned, a human has just spoken and they have something to say to them, they have a new point or strong reaction, or nobody has spoken yet.",
      false:
        "They would only repeat or politely agree, the last message was for someone else, they spoke last and nobody has answered, or the discussion has reached its end.",
    },
  };
}

/** Removes the name that models sometimes put in front of their own message. */
export function stripOwnName(persona: Persona, text: string): string {
  const trimmed = text.trimStart();
  for (const prefix of [`[${persona.name}]:`, `${persona.name}:`]) {
    if (trimmed.toLowerCase().startsWith(prefix.toLowerCase())) {
      return trimmed.slice(prefix.length).trimStart();
    }
  }
  return trimmed;
}
