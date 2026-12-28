import { DurableObject } from "cloudflare:workers";
import {
  type ClientCommand,
  LIMITS,
  type Message,
  type PauseReason,
  type Persona,
  type PersonaStatus,
  PING_MS,
  type RoomState,
  type ServerEvent,
} from "../shared/types";
import { explain, reply, type Turn, wantsToSpeak } from "./ai";
import { hub } from "./hub";

/** A breath between turns, so that people can follow and join in. */
const BETWEEN_TURNS_MS = 1500;
/** Browsers slow the timers of hidden tabs, so allow several missed pings. */
const WATCHING_MS = PING_MS * 8;

interface Watcher {
  roomId: string;
  name: string;
  seenAt: number;
}

export const USER_HEADER = "x-persona-chat-user";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * One chat room. It holds the messages, runs the turns, and tells everyone
 * watching what is happening.
 *
 * Turns live in memory. If Cloudflare restarts the object during one, the
 * unfinished replies are lost and the room comes back paused.
 */
export class Room extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  private statuses: Record<string, PersonaStatus> = {};
  private state: RoomState;
  private looping = false;
  /** Turns since someone last pressed play */
  private turnsRun = 0;
  private abort = new AbortController();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        personaId TEXT,
        name TEXT NOT NULL,
        text TEXT NOT NULL,
        turn INTEGER NOT NULL,
        createdAt INTEGER NOT NULL
      );
    `);
    this.state = ctx.storage.kv.get<RoomState>("state") ?? {
      running: false,
      inTurn: false,
      turn: 0,
      pauseReason: "new",
    };
    if (this.state.running || this.state.inTurn) {
      this.setState({
        running: false,
        inTurn: false,
        pauseReason: "restarted",
      });
    }
  }

  // Connections

  override async fetch(request: Request): Promise<Response> {
    const roomId = new URL(request.url).pathname.split("/")[3]!;
    const details = await hub().room(roomId);
    if (!details) return new Response("No such room", { status: 404 });

    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      roomId,
      name: decodeURIComponent(request.headers.get(USER_HEADER) ?? "Guest"),
      seenAt: Date.now(),
    } satisfies Watcher);
    this.send(server, {
      type: "snapshot",
      ...details,
      messages: this.messages(),
      state: this.state,
      statuses: this.statuses,
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    const watcher = ws.deserializeAttachment() as Watcher;
    ws.serializeAttachment({ ...watcher, seenAt: Date.now() });

    let command: ClientCommand;
    try {
      command = JSON.parse(String(data)) as ClientCommand;
    } catch {
      return;
    }
    switch (command?.type) {
      case "play":
        this.play(watcher.roomId);
        break;
      case "pause":
        this.pause("user");
        break;
      case "step":
        this.step(watcher.roomId);
        break;
      case "say":
        this.say(watcher, command.text);
        break;
    }
  }

  override webSocketClose(ws: WebSocket): void {
    ws.close();
  }

  /** Called when the room's settings or its personas change. */
  async refresh(roomId: string): Promise<void> {
    const details = await hub().room(roomId);
    if (details) this.broadcast({ type: "details", ...details });
  }

  /** Called after the room is removed from the hub. */
  async destroy(): Promise<void> {
    this.abort.abort();
    this.state.running = false;
    this.broadcast({ type: "deleted" });
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, "Room deleted");
    await this.ctx.storage.deleteAll();
  }

  // What people can do

  private play(roomId: string): void {
    if (this.state.running) return;
    this.turnsRun = 0;
    this.setState({ running: true, pauseReason: null });
    void this.loop(roomId);
  }

  private pause(reason: PauseReason): void {
    if (!this.state.running) return;
    this.setState({ running: false, pauseReason: reason });
  }

  private step(roomId: string): void {
    if (this.looping) return;
    this.setState({ running: false, pauseReason: "user" });
    void this.loop(roomId);
  }

  private say(watcher: Watcher, text: unknown): void {
    if (typeof text !== "string") return;
    const trimmed = text.trim().slice(0, LIMITS.message);
    if (!trimmed) return;
    this.post(null, watcher.name, trimmed);
    // A lull ends when someone says something. A pause that a person chose
    // does not.
    if (this.state.pauseReason === "silence") this.play(watcher.roomId);
  }

  // Turns

  /** Runs one turn, then more for as long as the room is running. */
  private async loop(roomId: string): Promise<void> {
    if (this.looping) return;
    this.looping = true;
    try {
      do {
        const stop = await this.turn(roomId);
        if (stop) this.pause(stop);
        if (this.state.running) await sleep(BETWEEN_TURNS_MS);
      } while (this.state.running && !this.abort.signal.aborted);
    } catch (error) {
      if (this.abort.signal.aborted) return;
      console.error("Turn failed", error);
      this.setState({ running: false, inTurn: false, pauseReason: "error" });
    } finally {
      this.looping = false;
    }
  }

  /** Runs one turn. Returns why the room should pause after it, if it should. */
  private async turn(roomId: string): Promise<PauseReason | null> {
    const details = await hub().room(roomId);
    if (!details) throw new Error("The room no longer exists");
    const { room, personas } = details;

    const turn: Turn = {
      env: this.env,
      room,
      personas,
      messages: this.messages(),
      signal: this.abort.signal,
    };
    this.statuses = {};
    this.setState({ inTurn: true, turn: this.state.turn + 1 });
    const outcomes = await Promise.all(
      personas.map((persona) => this.takeTurn(turn, persona)),
    );
    if (this.abort.signal.aborted) return null;
    this.setState({ inTurn: false });

    this.turnsRun++;
    const heardNothingNew =
      this.lastMessageId() === (turn.messages.at(-1)?.id ?? 0);
    if (heardNothingNew) {
      return outcomes.includes("failed") ? "error" : "silence";
    }
    if (this.turnsRun >= room.maxTurns) return "limit";
    if (!this.watched()) return "unwatched";
    return null;
  }

  private async takeTurn(
    turn: Turn,
    persona: Persona,
  ): Promise<"replied" | "quiet" | "failed"> {
    try {
      this.setStatus(persona.id, { state: "deciding" });
      if (!(await wantsToSpeak(turn, persona))) {
        this.setStatus(persona.id, { state: "quiet" });
        return "quiet";
      }
      this.setStatus(persona.id, { state: "about-to-reply" });
      const text = await reply(turn, persona, (delta) =>
        this.addToDraft(persona.id, delta),
      );
      if (turn.signal.aborted) return "failed";
      this.setStatus(persona.id, { state: "replied" });
      this.post(persona.id, persona.name, text);
      return "replied";
    } catch (error) {
      if (!turn.signal.aborted) {
        console.error(`${persona.model} failed`, error);
        this.setStatus(persona.id, { state: "failed", error: explain(error) });
      }
      return "failed";
    }
  }

  private watched(): boolean {
    const since = Date.now() - WATCHING_MS;
    return this.ctx
      .getWebSockets()
      .some((ws) => (ws.deserializeAttachment() as Watcher).seenAt > since);
  }

  // State, and telling people about it

  private messages(): Message[] {
    return this.sql
      .exec<Message & Record<string, SqlStorageValue>>(
        "SELECT * FROM messages ORDER BY id",
      )
      .toArray();
  }

  private lastMessageId(): number {
    return this.sql
      .exec<{ id: number }>("SELECT COALESCE(MAX(id), 0) AS id FROM messages")
      .one().id;
  }

  private post(personaId: string | null, name: string, text: string): void {
    const message = this.sql
      .exec<Message & Record<string, SqlStorageValue>>(
        `INSERT INTO messages (personaId, name, text, turn, createdAt)
         VALUES (?, ?, ?, ?, ?) RETURNING *`,
        personaId,
        name,
        text,
        this.state.turn,
        Date.now(),
      )
      .one();
    this.broadcast({ type: "message", message });
  }

  private setState(change: Partial<RoomState>): void {
    this.state = { ...this.state, ...change };
    this.ctx.storage.kv.put("state", this.state);
    this.broadcast({ type: "state", state: this.state });
  }

  private setStatus(personaId: string, status: PersonaStatus): void {
    this.statuses[personaId] = status;
    this.broadcast({ type: "status", personaId, status });
  }

  private addToDraft(personaId: string, text: string): void {
    const status = this.statuses[personaId];
    if (status?.state === "replying") {
      status.draft += text;
      this.broadcast({ type: "delta", personaId, text });
    } else {
      this.setStatus(personaId, { state: "replying", draft: text });
    }
  }

  private broadcast(event: ServerEvent): void {
    for (const ws of this.ctx.getWebSockets()) this.send(ws, event);
  }

  private send(ws: WebSocket, event: ServerEvent): void {
    try {
      ws.send(JSON.stringify(event));
    } catch {
      // It has just closed.
    }
  }
}
