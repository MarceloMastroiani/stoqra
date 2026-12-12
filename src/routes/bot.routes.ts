import { conversations, createConversation } from "@grammyjs/conversations";
import type { Bot } from "grammy";

import type { BotContext } from "../bot/context";
import {
  createSetApiKeyConversation,
  SET_API_KEY_CONVERSATION,
  SET_API_KEY_TIMEOUT_MS,
} from "../bot/conversations/set-api-key.conversation";
import { createMessageLimitsMiddleware } from "../bot/middlewares/message-limits.middleware";
import type { Container } from "../container";

type SetupLimits = {
  rateLimitMaxMessages: number;
  rateLimitWindowSeconds: number;
  maxInputChars: number;
};

export const setUpRoutes = (bot: Bot<BotContext>, container: Container, limits: SetupLimits) => {
  const { agentService, apiKeyValidator, botController, cryptoService, userService } = container;

  bot.use(
    createMessageLimitsMiddleware({
      maxMessages: limits.rateLimitMaxMessages,
      windowMs: limits.rateLimitWindowSeconds * 1000,
      maxInputChars: limits.maxInputChars,
    }),
  );

  // Las conversations se instalan antes de los handlers que las invocan.
  bot.use(conversations());
  bot.use(
    // Se instala la conversación de configuración de API key con un timeout
    // para que un flujo abandonado no quede abierto indefinidamente.
    createConversation(
      createSetApiKeyConversation({ userService, cryptoService, agentService, apiKeyValidator }),
      {
        id: SET_API_KEY_CONVERSATION,
        maxMillisecondsToWait: SET_API_KEY_TIMEOUT_MS,
      },
    ),
  );

  // "/start"
  bot.command("start", (ctx) => botController.start(ctx));

  // "/setapikey" inicia la conversación de configuración de API key
  bot.command("setapikey", async (ctx) => {
    if (ctx.chat?.type !== "private") {
      await ctx.reply(
        "Por seguridad, configurá tu API key por privado. Abrí un chat privado conmigo y enviá /setapikey.",
      );
      return;
    }

    if (ctx.conversation.active(SET_API_KEY_CONVERSATION) > 0) {
      await ctx.reply(
        "Ya hay una configuración en curso. Terminá ese flujo o enviá /cancel para cancelarlo.",
      );
      return;
    }

    await ctx.conversation.enter(SET_API_KEY_CONVERSATION);
  });

  // "/cancel" (mientras hay una conversación activa, lo maneja ella misma)
  bot.command("cancel", (ctx) => ctx.reply("No hay ninguna configuración en curso."));

  bot.command("help", (ctx) => botController.help(ctx));
  bot.command("reset", (ctx) => botController.reset(ctx));

  bot.on("message:text", (ctx) => botController.message(ctx));
  bot.on("message:document", (ctx) => botController.handleDocument(ctx));
};
