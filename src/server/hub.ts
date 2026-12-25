import { DurableObject, exports } from "cloudflare:workers";
import type { Persona, RoomConfig, RoomDetails } from "../shared/types";

/** Holds the personas and the settings of every room. There is one. */
export class Hub extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS personas (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        description TEXT NOT NULL,
        model TEXT NOT NULL,
        hue INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        config TEXT NOT NULL
      );
    `);
  }

  personas(): Persona[] {
    return this.sql
      .exec<Persona & Record<string, SqlStorageValue>>(
        "SELECT id, name, description, model, hue FROM personas ORDER BY name",
      )
      .toArray();
  }

  /** Returns false if another persona has the name. */
  savePersona(p: Persona): boolean {
    const taken = this.sql
      .exec("SELECT 1 FROM personas WHERE name = ? AND id != ?", p.name, p.id)
      .toArray();
    if (taken.length) return false;
    this.sql.exec(
      `INSERT INTO personas (id, name, description, model, hue)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name,
         description = excluded.description, model = excluded.model, hue = excluded.hue`,
      p.id,
      p.name,
      p.description,
      p.model,
      p.hue,
    );
    return true;
  }

  /** Also takes the persona out of its rooms, and returns their ids. */
  deletePersona(id: string): string[] {
    this.sql.exec("DELETE FROM personas WHERE id = ?", id);
    const affected = this.rooms().filter((r) => r.personaIds.includes(id));
    for (const room of affected) {
      this.saveRoom({
        ...room,
        personaIds: room.personaIds.filter((p) => p !== id),
      });
    }
    return affected.map((r) => r.id);
  }

  rooms(): RoomConfig[] {
    return this.sql
      .exec<{ config: string }>(
        "SELECT config FROM rooms ORDER BY created_at DESC",
      )
      .toArray()
      .map((row) => JSON.parse(row.config) as RoomConfig);
  }

  saveRoom(room: RoomConfig): void {
    this.sql.exec(
      `INSERT INTO rooms (id, created_at, config) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET config = excluded.config`,
      room.id,
      room.createdAt,
      JSON.stringify(room),
    );
  }

  deleteRoom(id: string): void {
    this.sql.exec("DELETE FROM rooms WHERE id = ?", id);
  }

  room(id: string): RoomDetails | null {
    const room = this.rooms().find((r) => r.id === id);
    if (!room) return null;
    return {
      room,
      personas: this.personas().filter((p) => room.personaIds.includes(p.id)),
    };
  }
}

export const hub = () => exports.Hub.getByName("hub");
