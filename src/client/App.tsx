import { useCallback, useEffect, useState } from "react";
import type { Bootstrap, Persona, RoomConfig } from "../shared/types";
import { loadAll } from "./api";
import { PersonaDialog, RoomDialog } from "./forms";
import { Avatar } from "./parts";
import { Room } from "./Room";

const roomInAddress = () => location.hash.slice(1);

/** The open room is kept in the address, as #room-id. */
function useOpenRoom() {
  const [id, setId] = useState(roomInAddress);
  useEffect(() => {
    const update = () => setId(roomInAddress());
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return id;
}

type Editing =
  | { kind: "persona"; persona: Persona | null }
  | { kind: "room"; room: RoomConfig | null }
  | null;

export function App() {
  const [data, setData] = useState<Bootstrap | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const openId = useOpenRoom();

  const reload = useCallback(async () => {
    try {
      setData(await loadAll());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => void reload(), [reload]);

  if (!data) {
    return (
      <p className="empty">{error ? `Couldn't load: ${error}` : "Loading…"}</p>
    );
  }

  const open = data.rooms.find((r) => r.id === openId);
  const close = () => setEditing(null);
  return (
    <div className={open ? "app in-room" : "app"}>
      <nav>
        {/* biome-ignore lint/a11y/useValidAnchor: an empty hash is the address of the home page */}
        <a href="#" className="home">
          Persona Chat
        </a>
        <section>
          <header>
            <h2>Rooms</h2>
            <button
              type="button"
              disabled={data.personas.length === 0}
              onClick={() => setEditing({ kind: "room", room: null })}
            >
              New room
            </button>
          </header>
          {data.rooms.length === 0 && (
            <p className="hint">
              {data.personas.length === 0
                ? "Create a persona first, then a room for them to talk in."
                : "Create a room, pick who's in it, and give them a topic."}
            </p>
          )}
          <ul>
            {data.rooms.map((r) => (
              <li key={r.id}>
                <a
                  href={`#${r.id}`}
                  aria-current={r.id === openId ? "page" : undefined}
                >
                  {r.title}
                </a>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <header>
            <h2>Personas</h2>
            <button
              type="button"
              onClick={() => setEditing({ kind: "persona", persona: null })}
            >
              New persona
            </button>
          </header>
          <ul>
            {data.personas.map((persona) => (
              <li key={persona.id}>
                <button
                  type="button"
                  className="row"
                  onClick={() => setEditing({ kind: "persona", persona })}
                >
                  <Avatar name={persona.name} hue={persona.hue} />
                  {persona.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
        {data.models.chat.length === 0 && (
          <p className="error">
            No model provider has an API key yet. The README says how to add
            one.
          </p>
        )}
      </nav>
      <main>
        {open ? (
          <Room
            key={open.id}
            id={open.id}
            onSettings={() => setEditing({ kind: "room", room: open })}
          />
        ) : (
          <p className="empty">
            {openId ? "There is no such room." : "Pick a room to join it."}
          </p>
        )}
      </main>
      {editing?.kind === "persona" && (
        <PersonaDialog
          persona={editing.persona}
          data={data}
          onClose={close}
          onDone={async () => {
            await reload();
            close();
          }}
        />
      )}
      {editing?.kind === "room" && (
        <RoomDialog
          room={editing.room}
          data={data}
          onClose={close}
          onDone={async (id) => {
            await reload();
            location.hash = id ?? "";
            close();
          }}
        />
      )}
    </div>
  );
}
