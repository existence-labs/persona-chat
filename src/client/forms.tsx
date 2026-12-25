import { useState } from "react";
import {
  type Bootstrap,
  type Chattiness,
  LIMITS,
  type Persona,
  type RoomConfig,
} from "../shared/types";
import * as api from "./api";
import { Avatar, DeleteButton, Dialog, Form, ModelPicker } from "./parts";

export function PersonaDialog({
  persona,
  data,
  onDone,
  onClose,
}: {
  persona: Persona | null;
  data: Bootstrap;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Persona>(
    persona ?? {
      id: "",
      name: "",
      description: "",
      model: data.models.chat[0]?.id ?? "",
      // Steps by the golden angle, so that neighbours look different.
      hue: Math.round((20 + data.personas.length * 137.5) % 360),
    },
  );
  const set = (change: Partial<Persona>) => setDraft({ ...draft, ...change });

  return (
    <Dialog
      title={persona ? `Edit ${persona.name}` : "New persona"}
      onClose={onClose}
    >
      <Form
        submit={persona ? "Save persona" : "Create persona"}
        action={async () => {
          await api.savePersona(draft);
          await onDone();
        }}
        extra={
          persona && (
            <DeleteButton
              confirm="Press again to delete"
              onDelete={async () => {
                await api.deletePersona(persona.id);
                await onDone();
              }}
            />
          )
        }
      >
        <label>
          Name
          <input
            required
            autoFocus={!persona}
            maxLength={LIMITS.name}
            value={draft.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
        <label>
          Description
          <textarea
            required
            rows={6}
            maxLength={LIMITS.description}
            value={draft.description}
            onChange={(e) => set({ description: e.target.value })}
            placeholder="Who they are, what they care about, and how they talk"
          />
        </label>
        <ModelPicker
          label="Model"
          options={data.models.chat}
          value={draft.model}
          onChange={(model) => set({ model })}
        />
        <label>
          Colour
          <span className="hue">
            <Avatar name={draft.name || "?"} hue={draft.hue} />
            <input
              type="range"
              min={0}
              max={359}
              value={draft.hue}
              onChange={(e) => set({ hue: Number(e.target.value) })}
            />
          </span>
        </label>
      </Form>
    </Dialog>
  );
}

const CHATTINESS: Record<Chattiness, string> = {
  quiet: "Quiet: only when they're sure",
  normal: "Normal",
  lively: "Lively: at the slightest reason",
};

export function RoomDialog({
  room,
  data,
  onDone,
  onClose,
}: {
  room: RoomConfig | null;
  data: Bootstrap;
  /** Called with the id of the saved room, or null if it was deleted */
  onDone: (id: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<RoomConfig>(
    room ?? {
      id: "",
      title: "",
      topic: "",
      personaIds: [],
      decisionModel: data.models.decision[0]?.id ?? "",
      chattiness: "normal",
      maxTurns: 20,
      createdAt: 0,
    },
  );
  const set = (change: Partial<RoomConfig>) =>
    setDraft({ ...draft, ...change });

  return (
    <Dialog title={room ? "Room settings" : "New room"} onClose={onClose}>
      <Form
        submit={room ? "Save room" : "Create room"}
        action={async () => {
          if (draft.personaIds.length === 0) {
            throw new Error("Pick at least one persona");
          }
          const saved = await api.saveRoom(draft);
          await onDone(saved.id);
        }}
        extra={
          room && (
            <DeleteButton
              confirm="Press again to delete the room and its messages"
              onDelete={async () => {
                await api.deleteRoom(room.id);
                await onDone(null);
              }}
            />
          )
        }
      >
        <label>
          Room name
          <input
            required
            autoFocus={!room}
            maxLength={LIMITS.title}
            value={draft.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        </label>
        <label>
          Topic
          <textarea
            required
            rows={3}
            maxLength={LIMITS.topic}
            value={draft.topic}
            onChange={(e) => set({ topic: e.target.value })}
            placeholder="What should they talk about?"
          />
        </label>
        <fieldset>
          <legend>Who's in the room</legend>
          {data.personas.map((p) => (
            <label key={p.id} className="pick">
              <input
                type="checkbox"
                checked={draft.personaIds.includes(p.id)}
                onChange={(e) =>
                  set({
                    personaIds: e.target.checked
                      ? [...draft.personaIds, p.id]
                      : draft.personaIds.filter((id) => id !== p.id),
                  })
                }
              />
              <Avatar name={p.name} hue={p.hue} />
              {p.name}
            </label>
          ))}
        </fieldset>
        <label>
          How readily they speak
          <select
            value={draft.chattiness}
            onChange={(e) => set({ chattiness: e.target.value as Chattiness })}
          >
            {Object.entries(CHATTINESS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Pause after this many turns
          <input
            type="number"
            required
            min={1}
            max={LIMITS.maxTurns}
            value={draft.maxTurns || ""}
            onChange={(e) => set({ maxTurns: Number(e.target.value) })}
          />
        </label>
        <ModelPicker
          label="Model that decides who speaks"
          options={data.models.decision}
          value={draft.decisionModel}
          onChange={(decisionModel) => set({ decisionModel })}
        />
      </Form>
    </Dialog>
  );
}
