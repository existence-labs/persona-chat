import type { Bootstrap, Persona, RoomConfig } from "../shared/types";

async function call<T>(method: string, path: string, body?: unknown) {
  const response = await fetch(`/api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  // Access answers with a redirect to its sign-in page once a session ends.
  if (response.type === "opaqueredirect") {
    location.reload();
    throw new Error("Signing in again");
  }
  if (response.status === 204) return undefined as T;
  const result = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  if (!response.ok) {
    throw new Error(result?.error ?? `The server answered ${response.status}`);
  }
  return result as T;
}

export const loadAll = () => call<Bootstrap>("GET", "/bootstrap");

export const savePersona = ({ id, ...input }: Persona) =>
  id
    ? call<Persona>("PUT", `/personas/${id}`, input)
    : call<Persona>("POST", "/personas", input);

export const deletePersona = (id: string) =>
  call<void>("DELETE", `/personas/${id}`);

export const saveRoom = ({ id, createdAt: _, ...input }: RoomConfig) =>
  id
    ? call<RoomConfig>("PUT", `/rooms/${id}`, input)
    : call<RoomConfig>("POST", "/rooms", input);

export const deleteRoom = (id: string) => call<void>("DELETE", `/rooms/${id}`);
