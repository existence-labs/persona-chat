import { experimental_decide, streamText } from "ai";
import type {
  Chattiness,
  Message,
  Persona,
  RoomConfig,
} from "../shared/types";
import { chatModel, decisionModel } from "./models";
import {
  decisionQuestion,
  decisionState,
  history,
  instructions,
  stripOwnName,
} from "./prompts";

const DECIDE_TIMEOUT_MS = 30_000;
const REPLY_TIMEOUT_MS = 180_000;
/** Includes any reasoning, so it is far more than a chat message needs. */
const MAX_OUTPUT_TOKENS = 8000;

/** How likely a persona must be to speak before it does. */
const THRESHOLD: Record<Chattiness, number> = {
  quiet: 0.7,
  normal: 0.5,
  lively: 0.3,
};

export interface Turn {
  env: Env;
  room: RoomConfig;
  personas: Persona[];
  messages: Message[];
  signal: AbortSignal;
}

export async function wantsToSpeak(turn: Turn, persona: Persona) {
  const { answers } = await experimental_decide({
    model: await decisionModel(turn.env, turn.room.decisionModel),
    state: decisionState(persona, turn.room, turn.messages),
    questions: { speak: decisionQuestion(persona) },
    abortSignal: AbortSignal.any([
      turn.signal,
      AbortSignal.timeout(DECIDE_TIMEOUT_MS),
    ]),
  });
  return answers.speak.probability >= THRESHOLD[turn.room.chattiness];
}

/** Writes a persona's message, passing on the words as they arrive. */
export async function reply(
  turn: Turn,
  persona: Persona,
  onText: (text: string) => void,
): Promise<string> {
  const result = streamText({
    model: await chatModel(turn.env, persona.model),
    instructions: instructions(
      persona,
      turn.room,
      turn.personas.filter((p) => p.id !== persona.id),
    ),
    messages: history(persona, turn.messages),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    reasoning: "low",
    abortSignal: AbortSignal.any([
      turn.signal,
      AbortSignal.timeout(REPLY_TIMEOUT_MS),
    ]),
    // Errors are thrown below. This stops the SDK logging them as well.
    onError: () => {},
  });

  let text = "";
  for await (const part of result.stream) {
    if (part.type === "text-delta") {
      text += part.text;
      onText(part.text);
    } else if (part.type === "error") {
      throw part.error;
    } else if (part.type === "abort") {
      throw new Error("The model took too long to reply");
    } else if (
      part.type === "finish" &&
      part.finishReason === "content-filter"
    ) {
      throw new Error("The model declined to reply");
    }
  }
  text = stripOwnName(persona, text).trim();
  if (!text) throw new Error("The model sent an empty reply");
  return text;
}

/** A short explanation of a failure, for the status beside a persona. */
export function explain(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError") return "The model took too long";
    return error.message.slice(0, 300);
  }
  return "Something went wrong";
}
