import { conversations, createConversation } from "@grammyjs/conversations";
import type { Bot } from "grammy";

import type { BotContext } from "../bot/context";
import {
  createSetApiKeyConversation,
  SET_API_KEY_CONVERSATION,
} from "../bot/conversations/set-api-key.conversation";
import type { Container } from "../container";

export const setUpRoutes = (bot: Bot<BotContext>, container: Container) => {
  const { agentService, botController, cryptoService, userService } = container;

  // Las conversations se instalan antes de los handlers que las invocan.
  bot.use(conversations());
  bot.use(
    createConversation(
      createSetApiKeyConversation({ userService, cryptoService, agentService }),
      SET_API_KEY_CONVERSATION,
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

    await ctx.conversation.enter(SET_API_KEY_CONVERSATION);
  });

  // "/cancel" (mientras hay una conversación activa, lo maneja ella misma)
  bot.command("cancel", (ctx) => ctx.reply("No hay ninguna configuración en curso."));

  bot.on("message:text", (ctx) => botController.message(ctx));
  bot.on("message:document", (ctx) => botController.handleDocument(ctx));
};
