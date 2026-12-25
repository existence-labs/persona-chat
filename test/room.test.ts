import { abortAllDurableObjects } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ClientCommand,
  Persona,
  RoomConfig,
  ServerEvent,
} from "../src/shared/types";

const origin = "https://chat.example";

async function api<T>(method: string, path: string, body?: unknown) {
  const response = await exports.default.fetch(`${origin}/api${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = response.headers.get("content-type")?.includes("json");
  const text = await response.text();
  return {
    status: response.status,
    body: (json ? JSON.parse(text) : null) as T,
  };
}

let names = 0;
async function persona(description: string) {
  const { body } = await api<Persona>("POST", "/personas", {
    name: `P${++names}`,
    description,
    model: "mock:canned",
    hue: 10,
  });
  return body;
}

const roomInput = (personas: Persona[], change: Partial<RoomConfig> = {}) => ({
  title: "Test",
  topic: "Tea or coffee",
  personaIds: personas.map((p) => p.id),
  decisionModel: "mock:canned",
  chattiness: "normal",
  maxTurns: 3,
  ...change,
});

/** Joins a room and records what it says. */
class Visitor {
  events: ServerEvent[] = [];
  constructor(private ws: WebSocket) {
    ws.addEventListener("message", (e) => {
      this.events.push(JSON.parse(String(e.data)));
    });
    ws.accept();
  }
  static async join(id: string) {
    const response = await exports.default.fetch(
      `${origin}/api/rooms/${id}/ws`,
      { headers: { upgrade: "websocket" } },
    );
    expect(response.status).toBe(101);
    const visitor = new Visitor(response.webSocket!);
    visitors.push(visitor);
    await vi.waitFor(() => expect(visitor.events.length).toBeGreaterThan(0));
    return visitor;
  }
  send(command: ClientCommand) {
    this.ws.send(JSON.stringify(command));
  }
  leave() {
    this.ws.close();
  }
  of<T extends ServerEvent["type"]>(type: T) {
    return this.events.filter(
      (e): e is Extract<ServerEvent, { type: T }> => e.type === type,
    );
  }
  get state() {
    return this.of("state").at(-1)?.state;
  }
  get said() {
    return this.of("message").map((e) => e.message);
  }
  statuses(id: string) {
    return this.of("status")
      .filter((e) => e.personaId === id)
      .map((e) => e.status.state);
  }
  paused(reason: string) {
    return vi.waitFor(
      () =>
        expect(this.state).toMatchObject({
          running: false,
          inTurn: false,
          pauseReason: reason,
        }),
      { timeout: 10_000 },
    );
  }
}
let visitors: Visitor[] = [];
afterEach(() => {
  for (const v of visitors) v.leave();
  visitors = [];
});

async function open(personas: Persona[], change?: Partial<RoomConfig>) {
  const { body } = await api<RoomConfig>(
    "POST",
    "/rooms",
    roomInput(personas, change),
  );
  return { room: body, visitor: await Visitor.join(body.id) };
}

describe("a room", () => {
  it("runs one turn on step: those who want to speak do, the others don't", async () => {
    const a = await persona("[always] [fast]");
    const b = await persona("[never] [fast]");
    const c = await persona("[always] [fast]");
    const { visitor } = await open([a, b, c]);
    visitor.send({ type: "step" });
    await visitor.paused("user");

    expect(visitor.said.map((m) => m.personaId).sort()).toEqual(
      [a.id, c.id].sort(),
    );
    expect(visitor.state?.turn).toBe(1);
    expect(new Set(visitor.statuses(a.id))).toEqual(
      new Set(["deciding", "about-to-reply", "replying", "replied"]),
    );
    expect(visitor.statuses(b.id)).toEqual(["deciding", "quiet"]);
    // The words that streamed in are the words that were kept.
    const first = visitor
      .of("status")
      .find((e) => e.personaId === a.id && e.status.state === "replying")!;
    const start = first.status.state === "replying" ? first.status.draft : "";
    const rest = visitor.of("delta").filter((e) => e.personaId === a.id);
    expect(start + rest.map((e) => e.text).join("")).toBe(
      visitor.said.find((m) => m.personaId === a.id)?.text,
    );
  });

  it("keeps going on play until its turn limit", async () => {
    const { visitor } = await open([await persona("[always] [fast]")], {
      maxTurns: 2,
    });
    visitor.send({ type: "play" });
    await visitor.paused("limit");
    expect(visitor.said.map((m) => m.turn)).toEqual([1, 2]);
  });

  it("finishes the turn when paused in the middle of it", async () => {
    const { visitor } = await open([await persona("[always] [fast] [slow]")]);
    visitor.send({ type: "play" });
    await vi.waitFor(() => expect(visitor.state?.inTurn).toBe(true));
    visitor.send({ type: "pause" });
    await visitor.paused("user");
    expect(visitor.said).toHaveLength(1);
  });

  it("goes on when play is pressed in the middle of a single turn", async () => {
    const { visitor } = await open([await persona("[always] [fast] [slow]")], {
      maxTurns: 2,
    });
    visitor.send({ type: "step" });
    await vi.waitFor(() => expect(visitor.state?.inTurn).toBe(true));
    visitor.send({ type: "play" });
    await visitor.paused("limit");
    expect(visitor.said).toHaveLength(2);
  });

  it("pauses when nobody has anything to say, until a person speaks", async () => {
    const { visitor } = await open([await persona("[never] [fast]")]);
    visitor.send({ type: "play" });
    await visitor.paused("silence");
    visitor.send({ type: "say", text: " Anyone? " });
    await vi.waitFor(() => expect(visitor.state?.turn).toBe(2));
    await visitor.paused("silence");
    expect(visitor.said).toMatchObject([
      { personaId: null, name: "You", text: "Anyone?" },
    ]);
  });

  it("stays paused when a person speaks after pausing it", async () => {
    const { visitor } = await open([await persona("[always] [fast]")]);
    visitor.send({ type: "step" });
    await visitor.paused("user");
    visitor.send({ type: "say", text: "Hm" });
    await vi.waitFor(() => expect(visitor.said).toHaveLength(2));
    expect(visitor.state).toMatchObject({ running: false, turn: 1 });
  });

  it("carries on when one persona's model fails, and says which", async () => {
    const good = await persona("[always] [fast]");
    const bad = await persona("[always] [fast] [fail]");
    const { visitor } = await open([good, bad], { maxTurns: 2 });
    visitor.send({ type: "play" });
    await visitor.paused("limit");
    expect(visitor.said).toHaveLength(2);
    expect(visitor.of("status").at(-1)).toBeDefined();
    expect(
      visitor.of("status").filter((e) => e.status.state === "failed"),
    ).toMatchObject([
      { personaId: bad.id, status: { error: "This model is broken" } },
      { personaId: bad.id },
    ]);
  });

  it("pauses when every model fails", async () => {
    const { visitor } = await open([await persona("[undecided] [fast]")]);
    visitor.send({ type: "play" });
    await visitor.paused("error");
    expect(visitor.state?.turn).toBe(1);
  });

  it("pauses when nobody has it open", async () => {
    const { room, visitor } = await open([
      await persona("[always] [fast] [slow]"),
    ]);
    visitor.send({ type: "play" });
    await vi.waitFor(() => expect(visitor.state?.inTurn).toBe(true));
    visitor.leave();
    await new Promise((done) => setTimeout(done, 1000));
    const back = await Visitor.join(room.id);
    expect(back.of("snapshot")[0]).toMatchObject({
      state: { running: false, turn: 1, pauseReason: "unwatched" },
      messages: [{ turn: 1 }],
    });
  });

  it("keeps its messages and comes back paused after a restart", async () => {
    const { room, visitor } = await open([
      await persona("[always] [fast] [slow]"),
    ]);
    visitor.send({ type: "play" });
    await vi.waitFor(() => expect(visitor.state?.turn).toBe(2), 5000);
    await abortAllDurableObjects();
    const back = await Visitor.join(room.id);
    expect(back.of("snapshot")[0]).toMatchObject({
      state: { running: false, inTurn: false, pauseReason: "restarted" },
      messages: [{ turn: 1 }],
      statuses: {},
    });
  });

  it("uses a persona's new description from the next turn", async () => {
    const p = await persona("[never] [fast]");
    const { visitor } = await open([p]);
    visitor.send({ type: "step" });
    await visitor.paused("user");
    await api("PUT", `/personas/${p.id}`, {
      ...p,
      description: "[always] [fast]",
    });
    await vi.waitFor(() => expect(visitor.of("details")).toHaveLength(1));
    visitor.send({ type: "step" });
    await vi.waitFor(() => expect(visitor.said).toHaveLength(1));
  });

  it("can be deleted while running", async () => {
    const { room, visitor } = await open([
      await persona("[always] [fast] [slow]"),
    ]);
    visitor.send({ type: "play" });
    await vi.waitFor(() => expect(visitor.state?.inTurn).toBe(true));
    expect((await api("DELETE", `/rooms/${room.id}`)).status).toBe(204);
    await vi.waitFor(() => expect(visitor.of("deleted")).toHaveLength(1));
    expect((await api("DELETE", `/rooms/${room.id}`)).status).toBe(404);
  });
});

describe("the API", () => {
  it("refuses a second persona with the same name", async () => {
    const p = await persona("x");
    const again = { ...p, name: p.name.toLowerCase() };
    expect((await api("POST", "/personas", again)).status).toBe(409);
    expect((await api("PUT", `/personas/${p.id}`, again)).status).toBe(200);
  });

  it("explains invalid input", async () => {
    const p = await persona("x");
    expect(
      await api("POST", "/personas", { ...p, name: "a]: b" }),
    ).toMatchObject({
      status: 400,
      body: { error: "name: can't contain [ or ]" },
    });
    expect((await api("POST", "/rooms", roomInput([]))).status).toBe(400);
    expect(
      (await api("POST", "/rooms", roomInput([{ ...p, id: "gone" }]))).status,
    ).toBe(400);
  });

  it("takes a deleted persona out of its rooms", async () => {
    const [a, b] = [await persona("x"), await persona("y")];
    const { visitor } = await open([a, b]);
    await api("DELETE", `/personas/${a.id}`);
    await vi.waitFor(() =>
      expect(visitor.of("details").at(-1)?.personas).toEqual([b]),
    );
  });

  it("refuses requests from other sites", async () => {
    for (const from of ["https://evil.example", "null"]) {
      const response = await exports.default.fetch(`${origin}/api/bootstrap`, {
        headers: { origin: from },
      });
      expect(response.status).toBe(403);
    }
  });
});
