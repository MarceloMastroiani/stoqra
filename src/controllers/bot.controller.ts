import type { Context, Filter } from "grammy";

import type { AgentService } from "../services/agent.service";
import { logger } from "../utils/logger";

type TextContext = Filter<Context, "message:text">;
type DocumentContext = Filter<Context, "message:document">;

export class BotController {
  constructor(private readonly agentService: AgentService) {}

  async handleDocument(ctx: DocumentContext) {
    try {
      return ctx.reply(ctx.message.document.file_name ?? "No pude leer el nombre del archivo.");
    } catch (error) {
      logger.error({ err: error }, "failed to handle document");
    }
  }

  async message(ctx: TextContext) {
    try {
      const message = ctx.message.text;
      if (!message.trim()) return;

      const userId = ctx.from?.id.toString();
      if (!userId) return;

      const chatId = ctx.chat.id.toString();
      const sessionId = `${userId}-${chatId}`;

      const response = await this.agentService.getResponse(message, sessionId, userId);
      await ctx.reply(response);
    } catch (error) {
      logger.error({ err: error }, "failed to handle text message");
      await ctx.reply("Algo salió mal. Intentá de nuevo en un rato.");
    }
  }

  async start(ctx: Context) {
    await ctx.reply("Hola, soy Stoqra. Usá /setapikey para configurar tu proveedor de IA.");
  }
}
