import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { Experimental_DecisionModel, LanguageModel } from "ai";
import type { ModelCatalog, ModelOption } from "../shared/types";

type DecisionModel = Exclude<Experimental_DecisionModel, string>;

interface Provider {
  key: (env: Env) => string | undefined;
  open: (apiKey: string) => {
    chat: (model: string) => LanguageModel;
    decision: (model: string) => DecisionModel;
  };
  chat: ModelOption[];
  decision: ModelOption[];
}

/**
 * To add a provider, install its AI SDK package and add an entry here. The
 * lists only fill the menus: people can type any other model name too.
 */
const providers: Record<string, Provider> = {
  anthropic: {
    key: (env) => env.ANTHROPIC_API_KEY,
    open: (apiKey) => {
      const p = createAnthropic({ apiKey });
      return { chat: (m) => p(m), decision: (m) => p.decisionModel(m) };
    },
    chat: [
      { id: "claude-opus-5-6", label: "Claude Opus 5.6" },
      { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6" },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
      { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
    ],
    decision: [{ id: "claude-haiku-5-5", label: "Claude Haiku 5.5" }],
  },
  openai: {
    key: (env) => env.OPENAI_API_KEY,
    open: (apiKey) => {
      const p = createOpenAI({ apiKey });
      return { chat: (m) => p(m), decision: (m) => p.decisionModel(m) };
    },
    chat: [
      { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
      { id: "gpt-6.3-astra", label: "GPT-6.3 Astra" },
      { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
      { id: "gpt-6-luna", label: "GPT-6 Luna" },
    ],
    decision: [{ id: "gpt-6-luna", label: "GPT-6 Luna" }],
  },
  google: {
    key: (env) => env.GOOGLE_GENERATIVE_AI_API_KEY,
    open: (apiKey) => {
      const p = createGoogleGenerativeAI({ apiKey });
      return { chat: (m) => p(m), decision: (m) => p.decisionModel(m) };
    },
    chat: [
      { id: "gemini-4-neon", label: "Gemini 4 Neon" },
      { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
    ],
    decision: [{ id: "gemini-decision-2", label: "Gemini Decision 2" }],
  },
};

export const MODEL_PATTERN = new RegExp(
  `^(${[...Object.keys(providers), "mock"].join("|")}):[\\w./:-]{1,100}$`,
);

const mocked = (env: Env) => env.MODE === "mock" || env.MODE === "test";

/** Every key must exist to deploy, so "unset" stands for one you don't have. */
const set = (key: string | undefined) => (key === "unset" ? "" : key);

/** The models offered in menus: those whose provider has a key. */
export function catalog(env: Env): ModelCatalog {
  if (mocked(env)) {
    const mock = [{ id: "mock:canned", label: "Canned replies" }];
    return { chat: mock, decision: mock };
  }
  const list = (kind: "chat" | "decision") =>
    Object.entries(providers)
      .filter(([, p]) => set(p.key(env)))
      .flatMap(([name, p]) =>
        p[kind].map((m) => ({ id: `${name}:${m.id}`, label: m.label })),
      );
  return { chat: list("chat"), decision: list("decision") };
}

function resolve(env: Env, id: string) {
  const colon = id.indexOf(":");
  const name = id.slice(0, colon);
  const provider = providers[name];
  if (!provider) throw new Error(`Unknown provider "${name}"`);
  const apiKey = set(provider.key(env));
  if (!apiKey) throw new Error(`No API key is set for ${name}`);
  return { provider: provider.open(apiKey), model: id.slice(colon + 1) };
}

export async function chatModel(env: Env, id: string): Promise<LanguageModel> {
  if (mocked(env)) return (await import("./mock")).mockChatModel();
  const { provider, model } = resolve(env, id);
  return provider.chat(model);
}

export async function decisionModel(
  env: Env,
  id: string,
): Promise<DecisionModel> {
  if (mocked(env)) return (await import("./mock")).mockDecisionModel();
  const { provider, model } = resolve(env, id);
  return provider.decision(model);
}
