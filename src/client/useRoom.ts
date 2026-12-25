import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  type ClientCommand,
  type Message,
  type PersonaStatus,
  PING_MS,
  type RoomDetails,
  type RoomState,
  type ServerEvent,
} from "../shared/types";

export interface LiveRoom extends RoomDetails {
  messages: Message[];
  state: RoomState;
  statuses: Record<string, PersonaStatus>;
}

type View = LiveRoom | "deleted" | null;

function reduce(view: View, event: ServerEvent): View {
  if (event.type === "snapshot") {
    const { type: _, ...room } = event;
    return room;
  }
  if (event.type === "deleted") return "deleted";
  if (view === null || view === "deleted") return view;
  switch (event.type) {
    case "details":
      return { ...view, room: event.room, personas: event.personas };
    case "message":
      return { ...view, messages: [...view.messages, event.message] };
    case "state":
      return { ...view, state: event.state };
    case "status":
      return {
        ...view,
        statuses: { ...view.statuses, [event.personaId]: event.status },
      };
    case "delta": {
      const status = view.statuses[event.personaId];
      if (status?.state !== "replying") return view;
      return {
        ...view,
        statuses: {
          ...view.statuses,
          [event.personaId]: { ...status, draft: status.draft + event.text },
        },
      };
    }
  }
}

/** Follows a room live, and reconnects when the connection drops. */
export function useRoom(id: string) {
  const [view, dispatch] = useReducer(reduce, null);
  const [connected, setConnected] = useState(false);
  const socket = useRef<WebSocket>(null);

  useEffect(() => {
    let left = false;
    let failures = 0;
    let retry: ReturnType<typeof setTimeout>;

    const connect = () => {
      const ws = new WebSocket(
        `${location.origin.replace(/^http/, "ws")}/api/rooms/${id}/ws`,
      );
      socket.current = ws;
      ws.onopen = () => {
        failures = 0;
        setConnected(true);
      };
      ws.onmessage = (e) => dispatch(JSON.parse(e.data) as ServerEvent);
      ws.onclose = () => {
        if (left) return;
        setConnected(false);
        retry = setTimeout(connect, Math.min(500 * 2 ** failures++, 15_000));
      };
    };
    connect();
    return () => {
      left = true;
      clearTimeout(retry);
      socket.current?.close();
    };
  }, [id]);

  const send = useCallback((command: ClientCommand) => {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    socket.current.send(JSON.stringify(command));
    return true;
  }, []);

  // Only while something is happening, so that an idle room can sleep.
  const live = view !== null && view !== "deleted" ? view : null;
  const active = !!live && (live.state.running || live.state.inTurn);
  useEffect(() => {
    if (!active) return;
    send({ type: "ping" });
    const timer = setInterval(() => send({ type: "ping" }), PING_MS);
    return () => clearInterval(timer);
  }, [active, send]);

  return { view, connected, send };
}
