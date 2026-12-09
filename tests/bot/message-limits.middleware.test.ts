import { describe, expect, test } from "bun:test";

import type { BotContext } from "../../src/bot/context";
import { createMessageLimitsMiddleware } from "../../src/bot/middlewares/message-limits.middleware";

const WINDOW_MS = 60_000;

function createHarness(options: { maxMessages?: number; maxInputChars?: number } = {}) {
  const replies: string[] = [];
  let nextCalls = 0;
  let currentTime = 0;

  const middleware = createMessageLimitsMiddleware({
    maxMessages: options.maxMessages ?? 2,
    windowMs: WINDOW_MS,
    maxInputChars: options.maxInputChars ?? 10,
    now: () => currentTime,
  });

  const call = async (text: string, userId = 7): Promise<void> => {
    const ctx = {
      message: { text },
      from: { id: userId },
      reply: async (value: string) => {
        replies.push(value);
        return {};
      },
    } as unknown as BotContext;

    await middleware(ctx, async () => {
      nextCalls++;
    });
  };

  return {
    replies,
    call,
    get nextCalls() {
      return nextCalls;
    },
    setNow(value: number) {
      currentTime = value;
    },
  };
}

describe("createMessageLimitsMiddleware", () => {
  test("deja pasar hasta el máximo y avisa en el siguiente mensaje", async () => {
    const harness = createHarness({ maxMessages: 2 });

    await harness.call("hola");
    await harness.call("hola");
    await harness.call("hola");

    expect(harness.nextCalls).toBe(2);
    expect(harness.replies).toHaveLength(1);
    expect(harness.replies[0]).toContain("demasiados mensajes");
    expect(harness.replies[0]).toContain("60 s");
  });

  test("vuelve a permitir cuando la ventana avanza", async () => {
    const harness = createHarness({ maxMessages: 2 });

    await harness.call("hola");
    await harness.call("hola");
    await harness.call("hola");
    expect(harness.nextCalls).toBe(2);

    harness.setNow(WINDOW_MS + 1);
    await harness.call("hola");

    expect(harness.nextCalls).toBe(3);
    expect(harness.replies).toHaveLength(1);
  });

  test("cuenta los límites por usuario", async () => {
    const harness = createHarness({ maxMessages: 1 });

    await harness.call("hola", 1);
    await harness.call("hola", 1);
    await harness.call("hola", 2);

    expect(harness.nextCalls).toBe(2);
    expect(harness.replies).toHaveLength(1);
  });

  test("no limita comandos", async () => {
    const harness = createHarness({ maxMessages: 1 });

    await harness.call("/start");
    await harness.call("/setapikey");
    await harness.call("/cancel");

    expect(harness.nextCalls).toBe(3);
    expect(harness.replies).toHaveLength(0);
  });

  test("rechaza un mensaje más largo que el máximo", async () => {
    const harness = createHarness({ maxInputChars: 10 });

    await harness.call("12345678901");

    expect(harness.nextCalls).toBe(0);
    expect(harness.replies[0]).toContain("demasiado largo");
    expect(harness.replies[0]).toContain("máximo es 10");
  });

  test("acepta un mensaje que mide exactamente el máximo", async () => {
    const harness = createHarness({ maxInputChars: 10 });

    await harness.call("1234567890");

    expect(harness.nextCalls).toBe(1);
    expect(harness.replies).toHaveLength(0);
  });
});
