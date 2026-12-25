import { simulateReadableStream } from "ai";
import { Experimental_DecisionMockModelV4, MockLanguageModelV4 } from "ai/test";

/**
 * Models for tests and for local development without keys. Words in a
 * persona's description steer them:
 *   [always] and [never] fix whether it speaks. Otherwise it is a coin toss.
 *   [fail] makes its replies fail, and [undecided] makes its decisions fail.
 *   [slow] adds a delay. [fast] removes the pauses between words.
 */
const REPLIES = [
  "I'm not sure I agree. What makes you so confident about that?",
  "That's a fair point, and I'd push it further: the small habits matter more than the big plans.",
  "Can we go back a step? I think we're answering two different questions here.",
  "Ha, you had me until the last bit. Give me an example and I might come round.",
  "Yes, and it reminds me of something I saw last year. Nobody expected it to work, and it did.",
];

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function mockDecisionModel() {
  return new Experimental_DecisionMockModelV4({
    supportedQuestionTypes: ["boolean"],
    doDecide: async ({ state }) => {
      const text = JSON.stringify(state);
      if (!text.includes("[fast]")) await sleep(300 + Math.random() * 900);
      if (text.includes("[undecided]")) throw new Error("No decision today");
      const probability = text.includes("[always]")
        ? 1
        : text.includes("[never]")
          ? 0
          : Math.random();
      return {
        answers: { speak: { type: "boolean", probability } },
        warnings: [],
      };
    },
  });
}

export function mockChatModel() {
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const text = JSON.stringify(prompt[0]);
      if (text.includes("[fail]")) throw new Error("This model is broken");
      const fast = text.includes("[fast]");
      await sleep(text.includes("[slow]") ? 300 : fast ? 0 : 700);
      const words = REPLIES[Math.floor(Math.random() * REPLIES.length)]!
        .split(/(?<= )/);
      return {
        stream: simulateReadableStream({
          initialDelayInMs: 0,
          chunkDelayInMs: fast ? 0 : 60,
          chunks: [
            { type: "text-start", id: "1" },
            ...words.map((delta) => ({
              type: "text-delta" as const,
              id: "1",
              delta,
            })),
            { type: "text-end", id: "1" },
            {
              type: "finish",
              finishReason: { unified: "stop", raw: undefined },
              usage: {
                inputTokens: {
                  total: 0,
                  noCache: 0,
                  cacheRead: undefined,
                  cacheWrite: undefined,
                },
                outputTokens: { total: 0, text: 0, reasoning: undefined },
              },
            },
          ],
        }),
      };
    },
  });
}
