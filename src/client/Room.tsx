import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type ClientCommand,
  LIMITS,
  type PauseReason,
  type Persona,
  type PersonaStatus,
} from "../shared/types";
import { Avatar } from "./parts";
import { type LiveRoom, useRoom } from "./useRoom";

const STATUS: Record<PersonaStatus["state"], string> = {
  idle: "Waiting",
  deciding: "Deciding…",
  "about-to-reply": "Going to reply…",
  replying: "Replying…",
  replied: "Replied",
  quiet: "Staying quiet",
  failed: "Couldn't reply",
};

const PAUSED: Record<PauseReason, string> = {
  new: "Press Play to start the conversation, or Next turn to go one turn at a time.",
  user: "Paused.",
  silence: "Nobody has more to say. Send a message to get them going again.",
  limit: "Paused at this room's turn limit. Press Play to go on.",
  unwatched: "Paused because nobody had the room open.",
  error: "Paused because nobody could reply. See the personas for the reason.",
  restarted:
    "Paused because the server restarted. Unfinished replies were lost.",
};

export function Room({
  id,
  onSettings,
}: {
  id: string;
  onSettings: () => void;
}) {
  const { view, connected, send } = useRoom(id);
  if (view === "deleted") {
    return <p className="empty">This room has been deleted.</p>;
  }
  if (!view) return <p className="empty">Opening the room…</p>;
  return (
    <section className="room">
      <header className="room-head">
        <div>
          <h1>{view.room.title}</h1>
          <p>{view.room.topic}</p>
        </div>
        <button type="button" onClick={onSettings}>
          Settings
        </button>
      </header>
      <People view={view} />
      <Transcript view={view} />
      <Controls view={view} connected={connected} send={send} />
    </section>
  );
}

function People({ view }: { view: LiveRoom }) {
  return (
    <ul className="people" aria-label="Personas in this room">
      {view.personas.map((p) => {
        const status = view.statuses[p.id] ?? { state: "idle" };
        return (
          <li key={p.id} data-state={status.state} style={hue(p)}>
            <Avatar name={p.name} hue={p.hue} />
            <div>
              <strong>{p.name}</strong>
              <span className="status">{STATUS[status.state]}</span>
              {status.state === "failed" && (
                <span className="reason">{status.error}</span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const hue = (p: Persona | undefined) =>
  ({ "--hue": p?.hue ?? 0 }) as CSSProperties;

function Transcript({ view }: { view: LiveRoom }) {
  const ref = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const lastTop = useRef(0);
  // Follow the conversation, unless the reader has scrolled up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs whenever the view changes, though it reads only the page
  useEffect(() => {
    const el = ref.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [view]);

  const byId = new Map(view.personas.map((p) => [p.id, p]));
  const drafts = view.personas.flatMap((persona) => {
    const status = view.statuses[persona.id];
    return status?.state === "replying"
      ? [{ persona, text: status.draft }]
      : [];
  });
  return (
    <div
      className="transcript"
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget;
        // Only a move upwards is the reader's. The end can also move away
        // because a message arrived before this event did.
        if (el.scrollTop < lastTop.current) atEnd.current = false;
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) {
          atEnd.current = true;
        }
        lastTop.current = el.scrollTop;
      }}
    >
      <ol role="log" aria-label="Conversation">
        {view.messages.map((m, i) => {
          const persona = byId.get(m.personaId ?? "");
          const previous = view.messages[i - 1];
          return (
            <Bubble
              key={m.id}
              name={m.name}
              hue={m.personaId === null ? null : (persona?.hue ?? 0)}
              text={m.text}
              time={m.createdAt}
              turn={m.turn > (previous?.turn ?? 0) ? m.turn : undefined}
            />
          );
        })}
      </ol>
      {drafts.map(({ persona, text }) => (
        <Bubble
          key={persona.id}
          name={persona.name}
          hue={persona.hue}
          text={text}
          draft
        />
      ))}
    </div>
  );
}

function Bubble(props: {
  name: string;
  hue: number | null;
  text: string;
  time?: number;
  turn?: number;
  draft?: boolean;
}) {
  const Tag = props.draft ? "div" : "li";
  const human = props.hue === null;
  return (
    <Tag
      className={`message${human ? " human" : ""}${props.draft ? " draft" : ""}`}
      style={{ "--hue": props.hue ?? 0 } as CSSProperties}
    >
      {props.turn !== undefined && (
        <span className="turn">Turn {props.turn}</span>
      )}
      <Avatar name={props.name} hue={props.hue} />
      <div>
        <p className="who">
          <strong>{props.name}</strong>
          {props.time !== undefined && (
            <time dateTime={new Date(props.time).toISOString()}>
              {new Date(props.time).toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
              })}
            </time>
          )}
        </p>
        <p className="text">{props.text}</p>
      </div>
    </Tag>
  );
}

function Controls({
  view,
  connected,
  send,
}: {
  view: LiveRoom;
  connected: boolean;
  send: (command: ClientCommand) => boolean;
}) {
  const [text, setText] = useState("");
  const { running, inTurn, turn, pauseReason } = view.state;

  let note = "";
  if (!connected) note = "Connection lost. Reconnecting…";
  else if (running) note = `Turn ${turn}`;
  else if (inTurn) note = `Finishing turn ${turn}, then pausing.`;
  else if (pauseReason) note = PAUSED[pauseReason];

  const say = (e: FormEvent | KeyboardEvent) => {
    e.preventDefault();
    if (text.trim() && send({ type: "say", text })) setText("");
  };
  return (
    <div className="controls">
      <div className="run">
        <button
          type="button"
          className="primary"
          disabled={!connected}
          onClick={() => send({ type: running ? "pause" : "play" })}
        >
          {running ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          disabled={!connected || running || inTurn}
          onClick={() => send({ type: "step" })}
        >
          Next turn
        </button>
        <p role="status">{note}</p>
      </div>
      <form className="say" onSubmit={say}>
        <textarea
          rows={1}
          aria-label="Your message"
          placeholder="Say something to the room"
          maxLength={LIMITS.message}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              say(e);
            }
          }}
        />
        <button type="submit" disabled={!connected || !text.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}
