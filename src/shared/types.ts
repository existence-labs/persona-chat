export interface Persona {
  id: string;
  name: string;
  description: string;
  /** "provider:model", such as "anthropic:claude-opus-5-6" */
  model: string;
  /** Colour in the chat, 0 to 359 */
  hue: number;
}

export type Chattiness = "quiet" | "normal" | "lively";

export interface RoomConfig {
  id: string;
  title: string;
  topic: string;
  personaIds: string[];
  /** "provider:model" of the model that decides who speaks */
  decisionModel: string;
  chattiness: Chattiness;
  /** Turns to run before pausing by itself */
  maxTurns: number;
  createdAt: number;
}

export interface Message {
  id: number;
  /** null for a person */
  personaId: string | null;
  name: string;
  text: string;
  /** The turn it was written in. A person's message has the turn under way */
  turn: number;
  createdAt: number;
}

export type PersonaStatus =
  | { state: "idle" }
  | { state: "deciding" }
  /** Has decided to speak, and no words have arrived yet */
  | { state: "about-to-reply" }
  | { state: "replying"; draft: string }
  | { state: "replied" }
  | { state: "quiet" }
  | { state: "failed"; error: string };

export type PauseReason =
  | "new"
  | "user"
  | "silence"
  | "limit"
  | "unwatched"
  | "error"
  | "restarted";

export interface RoomState {
  /** Whether another turn follows this one */
  running: boolean;
  /** Whether a turn is under way */
  inTurn: boolean;
  turn: number;
  pauseReason: PauseReason | null;
}

export interface RoomDetails {
  room: RoomConfig;
  personas: Persona[];
}

export type ServerEvent =
  | ({
      type: "snapshot";
      messages: Message[];
      state: RoomState;
      statuses: Record<string, PersonaStatus>;
    } & RoomDetails)
  | ({ type: "details" } & RoomDetails)
  | { type: "message"; message: Message }
  | { type: "state"; state: RoomState }
  | { type: "status"; personaId: string; status: PersonaStatus }
  | { type: "delta"; personaId: string; text: string }
  | { type: "deleted" };

export type ClientCommand =
  | { type: "play" }
  | { type: "pause" }
  | { type: "step" }
  | { type: "say"; text: string }
  | { type: "ping" };

export interface ModelOption {
  id: string;
  label: string;
}

export interface ModelCatalog {
  chat: ModelOption[];
  decision: ModelOption[];
}

export interface Bootstrap {
  me: string;
  personas: Persona[];
  rooms: RoomConfig[];
  models: ModelCatalog;
}

export const LIMITS = {
  name: 40,
  description: 4000,
  title: 100,
  topic: 4000,
  message: 4000,
  personasPerRoom: 12,
  maxTurns: 200,
};

/** How often an open page tells an active room that someone is there */
export const PING_MS = 20_000;
