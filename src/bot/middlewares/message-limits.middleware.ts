import type { MiddlewareFn } from "grammy";

import type { BotContext } from "../context";

export type MessageLimitsOptions = {
  maxMessages: number;
  windowMs: number;
  maxInputChars: number;
  now?: () => number;
};

// Ventana deslizante en memoria por usuario. Alcanza para un bot de un solo
// proceso; si algún día hay varias instancias, esto tiene que pasar a un store
// compartido.
export function createMessageLimitsMiddleware({
  maxMessages,
  windowMs,
  maxInputChars,
  now = Date.now,
}: MessageLimitsOptions): MiddlewareFn<BotContext> {
  const timestampsByUser = new Map<string, number[]>();

  return async (ctx, next) => {
    const text = ctx.message?.text;
    if (!text || text.startsWith("/")) return next();

    const userId = ctx.from?.id.toString();
    if (!userId) return next();

    if (text.length > maxInputChars) {
      await ctx.reply(
        `El mensaje es demasiado largo (${text.length} caracteres). El máximo es ${maxInputChars}.`,
      );
      return;
    }

    const currentTime = now();
    const windowStart = currentTime - windowMs;
    const recent = (timestampsByUser.get(userId) ?? []).filter(
      (timestamp) => timestamp > windowStart,
    );

    if (recent.length >= maxMessages) {
      timestampsByUser.set(userId, recent);

      const oldest = recent[0] ?? currentTime;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - currentTime) / 1000));

      await ctx.reply(
        `⏳ Mandaste demasiados mensajes seguidos. Esperá ${retryAfterSeconds} s y volvé a intentar.`,
      );
      return;
    }

    recent.push(currentTime);
    timestampsByUser.set(userId, recent);

    await next();
  };
}
