import type { Conversation } from "@grammyjs/conversations";
import { InlineKeyboard } from "grammy";

import { DEFAULT_MODEL, isProvider, PROVIDERS, type Provider } from "../../config";
import type { AgentService } from "../../services/agent.service";
import type { ApiKeyValidatorLike } from "../../services/api-key-validator";
import type { CryptoService } from "../../services/crypto.service";
import type { UserService } from "../../services/user.service";
import { logger } from "../../utils/logger";
import type { BotContext, ConversationContext } from "../context";

const PROVIDER_CALLBACK_PREFIX = "provider:";
const CANCEL_COMMAND_PATTERN = /^\/cancel(@\w+)?$/i;
const SET_API_KEY_COMMAND_PATTERN = /^\/setapikey(@\w+)?$/i;
const SAVE_ANYWAY_COMMAND_PATTERN = /^\/guardar(@\w+)?$/i;
const MIN_API_KEY_LENGTH = 16;

export const SET_API_KEY_CONVERSATION = "setApiKey";
export const SET_API_KEY_TIMEOUT_MS = 10 * 60 * 1000;
const SET_API_KEY_TIMEOUT_MINUTES = SET_API_KEY_TIMEOUT_MS / 60_000;

type SetApiKeyDeps = {
  userService: UserService;
  cryptoService: CryptoService;
  agentService: AgentService;
  apiKeyValidator: ApiKeyValidatorLike;
};

export type ApiKeyValidation = { ok: true; value: string } | { ok: false; message: string };

export function isCancelCommand(text: string): boolean {
  return CANCEL_COMMAND_PATTERN.test(text.trim());
}

export function isSetApiKeyCommand(text: string): boolean {
  return SET_API_KEY_COMMAND_PATTERN.test(text.trim());
}

export function isSaveAnywayCommand(text: string): boolean {
  return SAVE_ANYWAY_COMMAND_PATTERN.test(text.trim());
}

export function validateApiKeyInput(rawText: string): ApiKeyValidation {
  const value = rawText.trim();

  if (value.startsWith("/")) {
    return {
      ok: false,
      message:
        "Eso es un comando, no una API key. Escribí tu key o /cancel para cancelar la configuración.",
    };
  }

  if (/\s/.test(value)) {
    return {
      ok: false,
      message:
        "La API key no puede tener espacios. Volvé a escribirla o usá /cancel para cancelar.",
    };
  }

  if (value.length < MIN_API_KEY_LENGTH) {
    return {
      ok: false,
      message: `La API key parece demasiado corta (mínimo ${MIN_API_KEY_LENGTH} caracteres). Volvé a escribirla o usá /cancel para cancelar.`,
    };
  }

  return { ok: true, value };
}

const FLOW_IN_PROGRESS_MESSAGE =
  "Ya hay una configuración en curso. Terminá ese flujo o enviá /cancel para cancelarlo.";

export function createSetApiKeyConversation(deps: SetApiKeyDeps) {
  return async function setApiKey(
    conversation: Conversation<BotContext, ConversationContext>,
    ctx: ConversationContext,
  ): Promise<void> {
    const userId = ctx.from?.id.toString();
    if (!userId) return;

    // Lectura de base de datos: siempre dentro de conversation.external porque
    // la conversación se re-ejecuta desde el inicio en cada update.
    const existing = await conversation.external(() => deps.userService.getUser(userId));
    if (existing) {
      await ctx.reply(
        "Ya tenés una API key configurada. Vamos a reemplazarla. Usá /cancel para cancelar.",
      );
    }

    const keyboard = new InlineKeyboard();
    PROVIDERS.forEach((provider, index) => {
      keyboard.text(provider, `${PROVIDER_CALLBACK_PREFIX}${provider}`);
      if (index % 2 === 1) keyboard.row();
    });

    await ctx.reply(
      "Selecciona tu proveedor de IA.\n\n" +
        `Si pasan ${SET_API_KEY_TIMEOUT_MINUTES} minutos sin respuesta, la configuración se cancela sola.`,
      { reply_markup: keyboard },
    );

    // En este paso esperamos cualquier update (no solo callbacks) para poder
    // responder a /cancel y a un /setapikey reenviado sin dejarlos colgados.
    let provider: Provider | undefined;

    while (!provider) {
      const providerCtx = await conversation.wait({ maxMilliseconds: SET_API_KEY_TIMEOUT_MS });

      if (providerCtx.callbackQuery) {
        await providerCtx.answerCallbackQuery();

        const data = providerCtx.callbackQuery.data ?? "";
        const candidate = data.startsWith(PROVIDER_CALLBACK_PREFIX)
          ? data.slice(PROVIDER_CALLBACK_PREFIX.length)
          : "";

        if (isProvider(candidate)) {
          provider = candidate;
          const modelDefault = DEFAULT_MODEL[provider];
          await providerCtx.editMessageText(
            `Proveedor: ${provider}\n\nModelo por defecto: ${modelDefault}`,
          );
          break;
        }

        await providerCtx.reply("Proveedor no reconocido. Elegí uno de los botones o usá /cancel.");
        continue;
      }

      const text = providerCtx.message?.text?.trim() ?? "";

      if (isCancelCommand(text)) {
        await providerCtx.reply("Configuración cancelada.");
        await conversation.halt();
      }

      if (isSetApiKeyCommand(text)) {
        await providerCtx.reply(FLOW_IN_PROGRESS_MESSAGE);
        continue;
      }

      await providerCtx.reply("Elegí un proveedor con los botones o usá /cancel para cancelar.");
    }

    const modelDefault = DEFAULT_MODEL[provider];

    await ctx.reply(
      `Ingresá tu API key de ${provider}:\n\n` +
        "Recomendación: usá una key dedicada para el bot, así podés revocarla sin afectar otros usos.\n" +
        "La guardo cifrada, borro tu mensaje apenas la recibo y la verifico contra el proveedor.",
    );

    let keyCtx = await conversation.waitFor("message:text", {
      maxMilliseconds: SET_API_KEY_TIMEOUT_MS,
    });
    let apiKey: string | undefined;
    let pendingUnverifiedKey: string | undefined;

    for (;;) {
      const text = keyCtx.message.text.trim();

      if (isCancelCommand(text)) {
        await keyCtx.reply("Configuración cancelada.");
        await conversation.halt();
      }

      if (pendingUnverifiedKey) {
        if (isSaveAnywayCommand(text)) {
          apiKey = pendingUnverifiedKey;
          break;
        }

        if (text.startsWith("/")) {
          await keyCtx.reply(
            "Para guardar la key igual enviá /guardar; para reintentar, mandá otra key; o usá /cancel para cancelar.",
          );
          keyCtx = await conversation.waitFor("message:text", {
            maxMilliseconds: SET_API_KEY_TIMEOUT_MS,
          });
          continue;
        }

        pendingUnverifiedKey = undefined;
      }

      if (isSetApiKeyCommand(text)) {
        await keyCtx.reply(FLOW_IN_PROGRESS_MESSAGE);
        keyCtx = await conversation.waitFor("message:text", {
          maxMilliseconds: SET_API_KEY_TIMEOUT_MS,
        });
        continue;
      }

      // Cualquier texto que no sea un comando se borra, aun si después no pasa
      // la validación de formato: puede contener parte de la key.
      if (!text.startsWith("/")) {
        try {
          await keyCtx.deleteMessage();
        } catch (error) {
          logger.error({ err: error }, "failed to delete api key message");
          await keyCtx.reply(
            "⚠️ No pude borrar tu mensaje con la API key. Borralo a mano ahora mismo y revocá/rotá la key en tu proveedor; después volvé a configurarla con /setapikey. No guardé la key.",
          );
          return;
        }
      }

      const validation = validateApiKeyInput(text);
      if (!validation.ok) {
        await keyCtx.reply(validation.message);
        keyCtx = await conversation.waitFor("message:text", {
          maxMilliseconds: SET_API_KEY_TIMEOUT_MS,
        });
        continue;
      }

      const result = await conversation.external(() =>
        deps.apiKeyValidator.validate(provider, validation.value),
      );

      if (result.status === "valid") {
        apiKey = validation.value;
        break;
      }

      if (result.status === "invalid") {
        await keyCtx.reply(
          "❌ El proveedor rechazó esa API key. Verificala y volvé a escribirla, o usá /cancel para cancelar.",
        );
        keyCtx = await conversation.waitFor("message:text", {
          maxMilliseconds: SET_API_KEY_TIMEOUT_MS,
        });
        continue;
      }

      pendingUnverifiedKey = validation.value;
      await keyCtx.reply(
        `⚠️ No pude verificar la API key con el proveedor (${result.detail}). Podés reenviar otra key, enviar /guardar para guardarla igual bajo tu responsabilidad, o /cancel para cancelar.`,
      );
      keyCtx = await conversation.waitFor("message:text", {
        maxMilliseconds: SET_API_KEY_TIMEOUT_MS,
      });
    }

    if (!apiKey) return;

    const apiKeyEncrypted = await conversation.external(() => deps.cryptoService.encrypt(apiKey));
    await conversation.external(() =>
      deps.userService.createUser(userId, provider, modelDefault, apiKeyEncrypted),
    );

    // Descartamos el agente cacheado para que use la key nueva.
    await conversation.external(() => {
      deps.agentService.invalidateUser(userId);
    });

    await keyCtx.reply(
      `✅ Configuración guardada.\n\nProveedor: ${provider}\nModelo: ${modelDefault}\nAPI Key: configurada`,
    );
  };
}
