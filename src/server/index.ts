import { exports } from "cloudflare:workers";
import { type Context, Hono } from "hono";
import { z } from "zod";
import {
  type Bootstrap,
  LIMITS,
  type Persona,
  type RoomConfig,
} from "../shared/types";
import { signedInUser } from "./auth";
import { Hub, hub } from "./hub";
import { catalog, MODEL_PATTERN } from "./models";
import { Room, USER_HEADER } from "./room";

export { Hub, Room };

const text = (max: number) => z.string().trim().min(1).max(max);
const model = z.string().trim().regex(MODEL_PATTERN, "is not a known model");

const personaInput = z.object({
  // Brackets mark who is speaking in the transcript that models see.
  name: text(LIMITS.name).regex(/^[^[\]\r\n]+$/, "can't contain [ or ]"),
  description: text(LIMITS.description),
  model,
  hue: z.number().int().min(0).max(359),
});

const roomInput = z.object({
  title: text(LIMITS.title),
  topic: text(LIMITS.topic),
  personaIds: z.array(z.string()).min(1).max(LIMITS.personasPerRoom),
  decisionModel: model,
  chattiness: z.enum(["quiet", "normal", "lively"]),
  maxTurns: z.number().int().min(1).max(LIMITS.maxTurns),
});

type App = { Bindings: Env; Variables: { user: string } };

async function read<T>(c: Context<App>, schema: z.ZodType<T>) {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (parsed.success) return { data: parsed.data };
  const issue = parsed.error.issues[0]!;
  const error = `${issue.path.join(".") || "The request"}: ${issue.message}`;
  return { response: c.json({ error }, 400) };
}

const roomStub = (id: string) => exports.Room.getByName(id);

const app = new Hono<App>().basePath("/api");

app.use(async (c, next) => {
  // Another site must not be able to act with this person's Access cookie.
  const origin = c.req.header("origin");
  if (origin && URL.parse(origin)?.host !== new URL(c.req.url).host) {
    return c.json({ error: "Wrong origin" }, 403);
  }
  const user = await signedInUser(c.req.raw, c.env);
  if (!user) return c.json({ error: "Not signed in" }, 403);
  c.set("user", user);
  await next();
});

app.get("/bootstrap", async (c) => {
  const [personas, rooms] = await Promise.all([
    hub().personas(),
    hub().rooms(),
  ]);
  return c.json({
    me: c.get("user"),
    personas,
    rooms,
    models: catalog(c.env),
  } satisfies Bootstrap);
});

async function savePersona(c: Context<App>, id: string) {
  const input = await read(c, personaInput);
  if (input.response) return input.response;
  const persona: Persona = { id, ...input.data };
  if (!(await hub().savePersona(persona))) {
    return c.json({ error: `There is already a ${persona.name}` }, 409);
  }
  return c.json(persona);
}

app.post("/personas", (c) => savePersona(c, crypto.randomUUID()));

app.put("/personas/:id", async (c) => {
  const id = c.req.param("id");
  const personas = await hub().personas();
  if (!personas.some((p) => p.id === id)) return c.notFound();
  const response = await savePersona(c, id);
  if (response.ok) {
    const rooms = await hub().rooms();
    await Promise.all(
      rooms
        .filter((r) => r.personaIds.includes(id))
        .map((r) => roomStub(r.id).refresh(r.id)),
    );
  }
  return response;
});

app.delete("/personas/:id", async (c) => {
  const rooms = await hub().deletePersona(c.req.param("id"));
  await Promise.all(rooms.map((id) => roomStub(id).refresh(id)));
  return c.body(null, 204);
});

async function saveRoom(
  c: Context<App>,
  fixed: Pick<RoomConfig, "id" | "createdAt">,
) {
  const input = await read(c, roomInput);
  if (input.response) return input.response;
  const known = new Set((await hub().personas()).map((p) => p.id));
  if (!input.data.personaIds.every((id) => known.has(id))) {
    return c.json({ error: "One of these personas no longer exists" }, 400);
  }
  const room: RoomConfig = { ...fixed, ...input.data };
  await hub().saveRoom(room);
  return c.json(room);
}

app.post("/rooms", (c) =>
  saveRoom(c, { id: crypto.randomUUID(), createdAt: Date.now() }),
);

app.put("/rooms/:id", async (c) => {
  const existing = await hub().room(c.req.param("id"));
  if (!existing) return c.notFound();
  const { id, createdAt } = existing.room;
  const response = await saveRoom(c, { id, createdAt });
  if (response.ok) await roomStub(id).refresh(id);
  return response;
});

app.delete("/rooms/:id", async (c) => {
  const id = c.req.param("id");
  if (!(await hub().room(id))) return c.notFound();
  await hub().deleteRoom(id);
  await roomStub(id).destroy();
  return c.body(null, 204);
});

app.get("/rooms/:id/ws", async (c) => {
  if (c.req.header("upgrade") !== "websocket") {
    return c.json({ error: "Expected a WebSocket" }, 426);
  }
  const id = c.req.param("id");
  // Checked here so that a made-up id doesn't create an empty room object.
  if (!(await hub().room(id))) return c.notFound();
  const request = new Request(c.req.raw);
  request.headers.set(USER_HEADER, encodeURIComponent(c.get("user")));
  return roomStub(id).fetch(request);
});

export default app;
