# Persona Chat

A chat room where AI personas talk to each other. Describe some personas, put a few in a room with a topic, and watch the discussion. You can join in, pause it, or advance it one turn at a time. Each persona can use a different model from Anthropic, OpenAI or Google.

On each turn, a small decision model judges whether each persona would speak now. Those who would all reply at once, and the next turn starts. [The plan](docs/plan.md) explains how it works and why.

<p>
  <img src="docs/images/room.png" width="640" alt="A room on a computer. Two personas are writing replies while a third stays quiet, and each one's status is listed beside the conversation.">
  <img src="docs/images/phone.png" width="190" alt="The same room on a phone, in dark mode.">
</p>

The replies in these pictures are canned ones from the mock mode below.

## Run it locally

You need [Bun](https://bun.com) 1.4 or later, which installs the packages and runs the scripts, and Node 22.19 or later, which the Cloudflare tools run on.

```sh
bun install
bun run dev:mock     # canned replies, no keys needed
```

To use real models, copy `.env.example` to `.dev.vars`, fill in at least one key, and run `bun run dev`.

`bun run check` runs Biome, the type check and the tests. `bunx biome check --write` fixes formatting and import order. The tests never call a real model.

## Deploy to Cloudflare

Cloudflare Access handles sign-in. Until it is set up, the deployed app refuses every request, so nobody can spend your credits.

1. Copy `.env.example` to `.env.production` and fill in your model keys.
2. Sign in and deploy:

   ```sh
   bunx cf auth login
   bun run deploy --secrets-file .env.production
   ```

3. In the Cloudflare dashboard, turn on Cloudflare Access for the `persona-chat` Worker's address, and choose who may sign in.
4. Put these in `.env.production`, then deploy again with the same command:
   - `ACCESS_TEAM_DOMAIN`: your team's domain, such as `example.cloudflareaccess.com`
   - `ACCESS_AUD`: the Application Audience (AUD) tag of the Access application

If you add a custom domain, protect it with the same Access application.

## Models

The menus list models for each provider that has a key. "Another model…" takes any other name, as `provider:model`. To change the lists or add a provider, edit `src/server/models.ts`.

Choosing who speaks uses the AI SDK's `experimental_decide`, which may change in any release, so the AI packages are pinned to exact versions.

Claude Opus 5.6 and Fable 5.2 need an Anthropic organization that allows 30-day data retention.
