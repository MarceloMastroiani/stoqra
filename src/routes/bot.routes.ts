import { conversations, createConversation } from "@grammyjs/conversations";
import type { Bot } from "grammy";
import type { BotContext } from "../bot/context";
import {
  createSetApiKeyConversation,
  SET_API_KEY_CONVERSATION,
} from "../bot/conversations/set-api-key.conversation";
import { BotController } from "../controllers/bot.controller";

import userRepository from "../repository/user.repository";
import { AgentService } from "../services/agent.service";
import cryptoService from "../services/crypto.service";
import { UserService } from "../services/user.service";

// Raiz de composición de dependencias
export const setUpRoutes = (bot: Bot<BotContext>) => {
  const userService = new UserService(userRepository);
  const agentService = new AgentService(userService, cryptoService);
  const botController = new BotController(agentService);

  // Las conversations se instalan antes de los handlers que las invocan.
  bot.use(conversations());
  bot.use(
    // Se instala la conversación de configuración de API key
    createConversation(
      createSetApiKeyConversation({ userService, cryptoService, agentService }),
      SET_API_KEY_CONVERSATION,
    ),
  );

  // "/start"
  bot.command("start", (ctx) => botController.start(ctx));

  // "/setapikey"
  // Inicia la conversación de configuración de API key
  bot.command("setapikey", (ctx) => ctx.conversation.enter(SET_API_KEY_CONVERSATION));

  // "/cancel" (mientras hay una conversación activa, lo maneja ella misma)
  bot.command("cancel", (ctx) => ctx.reply("No hay ninguna configuración en curso."));

  bot.on("message:text", (ctx) => botController.message(ctx));
  bot.on("message:document", (ctx) => botController.handleDocument(ctx));
};
