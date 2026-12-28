import { describe, expect, it } from "vitest";
import { history, stripOwnName } from "../src/server/prompts";
import type { Message, Persona } from "../src/shared/types";

const persona = (id: string): Persona => ({
  id,
  name: id,
  description: "",
  model: "mock:canned",
  hue: 0,
});
const ada = persona("Ada");

let id = 0;
const says = (name: string, text: string, human = false): Message => ({
  id: ++id,
  personaId: human ? null : name,
  name,
  text,
  turn: 1,
  createdAt: 0,
});

describe("history", () => {
  it("makes a persona's own messages the assistant's and names the others", () => {
    const messages = [
      says("Ada", "Hi"),
      says("Bob", "Hello"),
      says("Cy", "Hey"),
      says("Ada", "So"),
      says("alec", "Go on", true),
    ];
    expect(history(ada, messages)).toEqual([
      { role: "user", content: "(The chat has opened.)" },
      { role: "assistant", content: "Hi" },
      { role: "user", content: "[Bob]: Hello\n\n[Cy]: Hey" },
      { role: "assistant", content: "So" },
      { role: "user", content: "[alec (human)]: Go on" },
    ]);
  });

  it("alternates, and starts and ends with the user, whoever spoke", () => {
    const cases = [
      [],
      [says("Ada", "1")],
      [says("Ada", "1"), says("Ada", "2")],
      [says("Bob", "1"), says("Ada", "2")],
      Array.from({ length: 500 }, (_, i) => says(i % 3 ? "Ada" : "Bob", "x")),
    ];
    for (const messages of cases) {
      const roles = history(ada, messages).map((m) => m.role);
      expect(roles[0]).toBe("user");
      expect(roles.at(-1)).toBe("user");
      roles.slice(1).forEach((role, i) => {
        expect(role).not.toBe(roles[i]);
      });
    }
  });
});

it("strips a persona's own name from the start of its message only", () => {
  expect(stripOwnName(ada, "[Ada]: Hi")).toBe("Hi");
  expect(stripOwnName(ada, " ada: Hi")).toBe("Hi");
  expect(stripOwnName(ada, "Adamant: Ada: Hi")).toBe("Adamant: Ada: Hi");
});
