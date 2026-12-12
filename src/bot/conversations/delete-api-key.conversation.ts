import type { Conversation } from "@grammyjs/conversations";
import { InlineKeyboard } from "grammy";
import type { UserService } from "../../services/user.service";
import type { UserDataService } from "../../services/user-data.service";
import { logger } from "../../utils/logger";
import type { BotContext, ConversationContext } from "../context";

const CONFIRM_CALLBACK = "borrarkey:confirm";
const CANCEL_CALLBACK = "borrarkey:cancel";
const CANCEL_COMMAND_PATTERN = /^\/cancel(@\w+)?$/i;
const DELETE_API_KEY_COMMAND_PATTERN = /^\/borrarkey(@\w+)?$/i;

export const DELETE_API_KEY_CONVERSATION = "deleteApiKey";
export const DELETE_API_KEY_TIMEOUT_MS = 2 * 60 * 1000;

type DeleteApiKeyDeps = {
  userService: UserService;
  userDataService: UserDataService;
};

export function createDeleteApiKeyConversation(deps: DeleteApiKeyDeps) {
  return async function deleteApiKey(
    conversation: Conversation<BotContext, ConversationContext>,
    ctx: ConversationContext,
  ): Promise<void> {
    const userId = ctx.from?.id.toString();
    if (!userId) return;

    const existing = await conversation.external(() => deps.userService.getUser(userId));

    if (!existing) {
      await ctx.reply("No tenés una API key configurada. Usá /setapikey si querés configurar una.");
      return;
    }

    const keyboard = new InlineKeyboard()
      .text("Sí, borrar todo", CONFIRM_CALLBACK)
      .text("Cancelar", CANCEL_CALLBACK);

    await ctx.reply(
      `⚠️ Vas a borrar tu configuración de ${existing.provider}, todas tus conversaciones guardadas y la copia del agente en memoria. Esta acción no se puede deshacer.\n\n¿Querés continuar?`,
      { reply_markup: keyboard },
    );

    for (;;) {
      const confirmationCtx = await conversation.wait({
        maxMilliseconds: DELETE_API_KEY_TIMEOUT_MS,
      });

      if (confirmationCtx.callbackQuery) {
        await confirmationCtx.answerCallbackQuery();

        const data = confirmationCtx.callbackQuery.data ?? "";

        if (data === CANCEL_CALLBACK) {
          await confirmationCtx.editMessageText("No borré nada.");
          return;
        }

        if (data !== CONFIRM_CALLBACK) {
          await confirmationCtx.reply(
            "Elegí una de las opciones con los botones o usá /cancel para cancelar.",
          );
          continue;
        }

        try {
          await conversation.external(() => deps.userDataService.deleteUserData(userId));
        } catch (error) {
          logger.error(
            { errorName: error instanceof Error ? error.name : typeof error, userId },
            "failed to delete user data",
          );
          await confirmationCtx.editMessageText(
            "No pude borrar tus datos. Intentá de nuevo en un rato o contactá al administrador del bot.",
          );
          return;
        }

        await confirmationCtx.editMessageText(
          [
            "✅ Listo. Borré:",
            "• Tu API key y la configuración del proveedor.",
            "• Todas tus conversaciones guardadas en este servidor.",
            "• La copia del agente en memoria.",
            "",
            "No queda ningún dato tuyo en la base del bot.",
            `🔐 Recordá revocar la key en el panel de ${existing.provider}: ya no la vas a necesitar acá.`,
          ].join("\n"),
        );
        return;
      }

      const text = confirmationCtx.message?.text?.trim() ?? "";

      if (CANCEL_COMMAND_PATTERN.test(text)) {
        await confirmationCtx.reply("No borré nada.");
        return;
      }

      if (DELETE_API_KEY_COMMAND_PATTERN.test(text)) {
        await confirmationCtx.reply(
          "Ya hay una confirmación en curso. Usá los botones o /cancel para cancelar.",
        );
        continue;
      }

      await confirmationCtx.reply(
        "Usá los botones para confirmar o cancelar, o enviá /cancel para cancelar.",
      );
    }
  };
}
