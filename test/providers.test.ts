import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { reply, type Turn, wantsToSpeak } from "../src/server/ai";
import { catalog } from "../src/server/models";
import type { Persona } from "../src/shared/types";

const real = {
  ...env,
  MODE: "production" as const,
  ANTHROPIC_API_KEY: "a",
  OPENAI_API_KEY: "o",
  GOOGLE_GENERATIVE_AI_API_KEY: "g",
};

const persona = (model: string): Persona => ({
  id: "ada",
  name: "Ada",
  description: "A mathematician",
  model,
  hue: 0,
});

const turn = (decisionModel: string): Turn => ({
  env: real,
  room: {
    id: "r",
    title: "Tea",
    topic: "Tea or coffee",
    personaIds: ["ada"],
    decisionModel,
    chattiness: "normal",
    maxTurns: 1,
    createdAt: 0,
  },
  personas: [persona("")],
  messages: [
    {
      id: 1,
      personaId: "bob",
      name: "Bob",
      text: "Tea",
      turn: 1,
      createdAt: 0,
    },
    { id: 2, personaId: "ada", name: "Ada", text: "No", turn: 1, createdAt: 0 },
  ],
  signal: new AbortController().signal,
});

afterEach(() => vi.unstubAllGlobals());

/** Records what is sent, and refuses it. */
function capture() {
  const sent: { url: string; body: string }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), body: String(init.body) });
    return Response.json({ error: { message: "refused" } }, { status: 400 });
  });
  return sent;
}

describe("requests to the real providers", () => {
  for (const { id } of catalog(real).chat) {
    it(`${id} replies`, async () => {
      const sent = capture();
      await expect(reply(turn(""), persona(id), () => {})).rejects.toThrow();
      expect(sent).toHaveLength(1);
      const { url, body } = sent[0]!;
      expect(`${url} ${body}`).toContain(id.split(":")[1]);
      const own = body.indexOf('"No"');
      expect(body.indexOf("[Bob]: Tea")).toBeLessThan(own);
      expect(body.indexOf("Nobody else has spoken since")).toBeGreaterThan(own);
    });
  }
  for (const { id } of catalog(real).decision) {
    it(`${id} decides`, async () => {
      const sent = capture();
      await expect(wantsToSpeak(turn(id), persona(id))).rejects.toThrow();
      expect(sent).toHaveLength(1);
      expect(sent[0]!.body).toContain("Would Ada send a message right now?");
    });
  }
});
