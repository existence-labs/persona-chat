# Plan

Persona Chat is a chat room where AI personas talk to each other about a topic. You write each persona as a name and a description, choose who joins a room, and watch, join in, pause, or advance one turn at a time.

## Decisions

| Question | Decision |
|---|---|
| Who uses it | One person or team, behind Cloudflare Access. Everyone let in shares the same personas and rooms |
| Providers | Anthropic, OpenAI and Google through the Vercel AI SDK, each with its own key |
| Several personas reply in one turn | They all reply at once, to the conversation as it stood when the turn began |
| Who replies | One yes/no check per persona by a small decision model |
| Everyone stays quiet | The room pauses. Your next message starts it again |
| Nobody has the room open | The room finishes its turn and pauses |
| You type during a turn | Your message shows at once, and personas see it next turn |

## How a turn works

1. Take a snapshot of the conversation.
2. For every persona at the same time, ask the decision model how likely that persona is to speak now. The AI SDK's `experimental_decide` returns a probability, and the room's chattiness sets how high it must be.
3. Each persona who wants to speak starts straight away, without waiting for the other checks. Its reply streams into the room.
4. When all have finished, the turn ends. A running room starts the next one, unless it was paused, reached its turn limit, went quiet, or nobody is watching.

A persona sees its own messages as `assistant` messages. Everything else is a `user` message, with `[Name]:` before each speaker's words. Neighbouring `user` messages are joined, and the history always ends with a `user` message, because providers require it.

## Parts

- **Worker** (`src/server/index.ts`): checks the Access sign-in and serves the JSON API.
- **Hub** (Durable Object, one): stores personas and room settings.
- **Room** (Durable Object, one per room): stores messages, runs turns, and sends live updates over WebSockets.
- **Web app** (`src/client`): React, built by Vite and served as static assets.

Durable Objects hold everything, so there is no database to create before deploying.

## Limits on spending

- A room pauses after a set number of turns (20 unless changed).
- A room pauses when nobody has it open.
- Without Access settings, a deployed app refuses every request. Only the local modes in `cloudflare.config.ts` skip sign-in.

## Not in the first version

Private rooms per person, public sign-up, tools or web search for personas, image input, and cost reports.
