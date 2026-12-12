import type { Context, Filter } from "grammy";

import { HELP_TEXT } from "../bot/commands";
import type { AgentService } from "../services/agent.service";
import type { SpreadsheetService } from "../services/spreadsheet.service";
import { SpreadsheetError } from "../spreadsheet/parser";
import { logger } from "../utils/logger";
import { splitMessage } from "../utils/text";

type TextContext = Filter<Context, "message:text">;
type DocumentContext = Filter<Context, "message:document">;

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

type ReplyContext = {
  reply(text: string): Promise<unknown>;
};

async function sendLong(ctx: ReplyContext, text: string): Promise<void> {
  for (const chunk of splitMessage(text)) {
    await ctx.reply(chunk);
  }
}

export class BotController {
  constructor(
    private readonly agentService: AgentService,
    private readonly spreadsheetService: SpreadsheetService,
  ) {}

  async handleDocument(ctx: DocumentContext) {
    const userId = ctx.from?.id.toString();
    const fileName = ctx.message.document.file_name ?? "";

    try {
      if (!userId) return;

      this.spreadsheetService.assertSupported(fileName, ctx.message.document.file_size);

      const file = await ctx.getFile();

      if (!file.file_path) {
        throw new SpreadsheetError(
          "No pude descargar el archivo desde Telegram. Intentá de nuevo en un rato.",
        );
      }

      const buffer = await this.spreadsheetService.download(file.file_path);
      const data = this.spreadsheetService.ingest(userId, fileName, buffer);

      await sendLong(ctx, this.spreadsheetService.summary(data));
    } catch (error) {
      const known = error instanceof SpreadsheetError;
      const message = known
        ? error.userMessage
        : "No pude procesar el archivo. Intentá de nuevo en un rato.";

      logger.error(
        { errorName: errorName(error), userId, kind: known ? "spreadsheet" : "internal" },
        "failed to handle document",
      );

      try {
        await ctx.reply(message);
      } catch (replyError) {
        logger.error(
          { errorName: errorName(replyError), userId },
          "failed to send document error reply",
        );
      }
    }
  }

  async message(ctx: TextContext) {
    const userId = ctx.from?.id.toString();
    const chatId = ctx.chat.id.toString();

    try {
      const message = ctx.message.text;
      if (!message.trim()) return;

      if (!userId) return;

      const sessionId = `${userId}-${chatId}`;

      const response = await this.agentService.getResponse(message, sessionId, userId);
      await sendLong(ctx, response);
    } catch (error) {
      logger.error(
        { errorName: errorName(error), userId, chatId },
        "failed to handle text message",
      );

      try {
        await ctx.reply("Algo salió mal. Intentá de nuevo en un rato.");
      } catch (replyError) {
        logger.error(
          { errorName: errorName(replyError), userId, chatId },
          "failed to send text error reply",
        );
      }
    }
  }

  async start(ctx: Context) {
    await ctx.reply("Hola, soy Stoqra. Usá /setapikey para configurar tu proveedor de IA.");
  }

  async help(ctx: Context) {
    await ctx.reply(HELP_TEXT);
  }

  async reset(ctx: Context) {
    const userId = ctx.from?.id.toString();
    const chatId = ctx.chat?.id.toString();

    try {
      if (!userId || !chatId) return;

      await this.agentService.resetThread(`${userId}-${chatId}`);
      await ctx.reply("🧹 Listo. Borré la memoria de esta conversación. Empezamos de cero.");
    } catch (error) {
      logger.error({ errorName: errorName(error), userId, chatId }, "failed to reset conversation");

      try {
        await ctx.reply(
          "No pude borrar la memoria de la conversación. Intentá de nuevo en un rato.",
        );
      } catch (replyError) {
        logger.error(
          { errorName: errorName(replyError), userId, chatId },
          "failed to send reset error reply",
        );
      }
    }
  }
}
