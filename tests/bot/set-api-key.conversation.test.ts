import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { Bot } from "grammy";
import type { Update, UserFromGetMe } from "grammy/types";
import type { BotContext } from "../../src/bot/context";
import {
  isCancelCommand,
  SET_API_KEY_TIMEOUT_MS,
  validateApiKeyInput,
  validateModelInput,
} from "../../src/bot/conversations/set-api-key.conversation";
import { DEFAULT_MODEL } from "../../src/config";
import type { Container } from "../../src/container";
import { BotController } from "../../src/controllers/bot.controller";
import type { UserRecord } from "../../src/db/database";
import type { SpreadsheetRepository } from "../../src/repository/spreadsheet.repository";
import { setUpRoutes } from "../../src/routes/bot.routes";
import type { AgentService } from "../../src/services/agent.service";
import type { ApiKeyValidationResult, ApiKeyValidator } from "../../src/services/api-key-validator";
import type { CryptoService } from "../../src/services/crypto.service";
import type { SpreadsheetService } from "../../src/services/spreadsheet.service";
import type { UserService } from "../../src/services/user.service";
import type { UserDataService } from "../../src/services/user-data.service";

const USER_ID = 7;
const PRIVATE_CHAT_ID = 7;
const GROUP_CHAT_ID = -100200300;
const VALID_KEY = "sk-test-1234567890abcdef";

const BOT_INFO: UserFromGetMe = {
  id: 999,
  is_bot: true,
  first_name: "Stoqra",
  username: "stoqra_test_bot",
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
};

type ChatType = "private" | "group";

type ApiCall = {
  method: string;
  payload: Record<string, unknown>;
};

type CreatedUser = {
  userId: string;
  provider: string;
  model: string | null;
  apiKeyEncrypted: string;
};

type Harness = {
  bot: Bot<BotContext>;
  calls: ApiCall[];
  createdUsers: CreatedUser[];
  deletedUsers: string[];
  invalidatedUsers: string[];
  validatedKeys: { provider: string; apiKey: string; model: string | undefined }[];
  failDeleteMessage: () => void;
  setValidationResult: (result: ApiKeyValidationResult) => void;
};

type HarnessOptions = {
  existingUser?: UserRecord | null;
};

let updateId = 1;

function nextUpdateId(): number {
  return updateId++;
}

function chat(chatType: ChatType) {
  return chatType === "private"
    ? { id: PRIVATE_CHAT_ID, type: "private" as const, first_name: "Test" }
    : { id: GROUP_CHAT_ID, type: "group" as const, title: "Grupo de prueba" };
}

function textUpdate(text: string, chatType: ChatType = "private"): Update {
  const id = nextUpdateId();
  const commandLength = text.split(" ")[0]?.length ?? 0;

  return {
    update_id: id,
    message: {
      message_id: id,
      date: Math.floor(Date.now() / 1000),
      chat: chat(chatType),
      from: { id: USER_ID, is_bot: false, first_name: "Test" },
      text,
      ...(text.startsWith("/")
        ? { entities: [{ type: "bot_command" as const, offset: 0, length: commandLength }] }
        : {}),
    },
  } as Update;
}

function callbackUpdate(data: string): Update {
  const id = nextUpdateId();

  return {
    update_id: id,
    callback_query: {
      id: String(id),
      from: { id: USER_ID, is_bot: false, first_name: "Test" },
      chat_instance: "test-instance",
      data,
      message: {
        message_id: 100,
        date: Math.floor(Date.now() / 1000),
        chat: chat("private"),
        from: BOT_INFO,
        text: "Selecciona tu proveedor de IA",
      },
    },
  } as Update;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createHarness(options: HarnessOptions = {}): Harness {
  const calls: ApiCall[] = [];
  const createdUsers: CreatedUser[] = [];
  const deletedUsers: string[] = [];
  const invalidatedUsers: string[] = [];
  const validatedKeys: { provider: string; apiKey: string; model: string | undefined }[] = [];
  let deleteMessageFails = false;
  let messageId = 1;
  const validationResults: ApiKeyValidationResult[] = [];

  const userService = {
    getUser: async () => options.existingUser ?? null,
    createUser: async (
      userId: string,
      provider: string,
      model: string | null,
      apiKeyEncrypted: string,
    ) => {
      createdUsers.push({ userId, provider, model, apiKeyEncrypted });
    },
    deleteUser: async () => {},
  };

  const userDataService = {
    deleteUserData: async (userId: string) => {
      deletedUsers.push(userId);
    },
  };

  const cryptoService = {
    encrypt: (plainText: string) => `enc:${plainText}`,
    decrypt: (cipherText: string) => cipherText.replace(/^enc:/, ""),
  };

  const agentService = {
    getResponse: async () => "respuesta simulada",
    invalidateUser: (userId: string) => {
      invalidatedUsers.push(userId);
    },
  };

  const apiKeyValidator = {
    validate: async (provider: string, apiKey: string, model?: string) => {
      validatedKeys.push({ provider, apiKey, model });
      return validationResults.shift() ?? { status: "valid" };
    },
  };

  const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = new URL(url).pathname.split("/").pop() ?? "";
    const payload =
      typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};

    calls.push({ method, payload });

    if (method === "deleteMessage" && deleteMessageFails) {
      return jsonResponse(
        { ok: false, error_code: 400, description: "Bad Request: message can't be deleted" },
        400,
      );
    }

    let result: unknown = true;

    if (method === "sendMessage" || method === "editMessageText") {
      result = {
        message_id: messageId++,
        date: Math.floor(Date.now() / 1000),
        chat: chat("private"),
        from: BOT_INFO,
        text: typeof payload.text === "string" ? payload.text : "",
      };
    }

    return jsonResponse({ ok: true, result });
  };

  const bot = new Bot<BotContext>("123456:TEST-token", {
    botInfo: BOT_INFO,
    client: { fetch: fetchImpl },
  });

  const spreadsheetService = {} as unknown as SpreadsheetService;
  const container: Container = {
    agentService: agentService as unknown as AgentService,
    apiKeyValidator: apiKeyValidator as unknown as ApiKeyValidator,
    botController: new BotController(agentService as unknown as AgentService, spreadsheetService),
    cryptoService: cryptoService as unknown as CryptoService,
    spreadsheetRepository: {} as unknown as SpreadsheetRepository,
    spreadsheetService,
    userService: userService as unknown as UserService,
    userDataService: userDataService as unknown as UserDataService,
  };

  setUpRoutes(bot, container, {
    rateLimitMaxMessages: 100,
    rateLimitWindowSeconds: 60,
    maxInputChars: 4096,
  });

  return {
    bot,
    calls,
    createdUsers,
    deletedUsers,
    invalidatedUsers,
    validatedKeys,
    failDeleteMessage: () => {
      deleteMessageFails = true;
    },
    setValidationResult: (result) => {
      validationResults.push(result);
    },
  };
}

function textReplies(calls: ApiCall[]): string[] {
  return calls
    .filter((call) => call.method === "sendMessage" || call.method === "editMessageText")
    .map((call) => (typeof call.payload.text === "string" ? call.payload.text : ""));
}

function countText(calls: ApiCall[], substring: string): number {
  return textReplies(calls).filter((text) => text.includes(substring)).length;
}

function hasText(calls: ApiCall[], substring: string): boolean {
  return countText(calls, substring) > 0;
}

async function startFlow(harness: Harness): Promise<void> {
  await harness.bot.handleUpdate(textUpdate("/setapikey"));
}

async function selectProvider(harness: Harness, provider = "openai"): Promise<void> {
  await harness.bot.handleUpdate(callbackUpdate(`provider:${provider}`));
}

async function selectDefaultModel(harness: Harness): Promise<void> {
  await harness.bot.handleUpdate(callbackUpdate("model:default"));
}

async function startDeleteFlow(harness: Harness): Promise<void> {
  await harness.bot.handleUpdate(textUpdate("/borrarkey"));
}

afterEach(() => {
  setSystemTime();
});

describe("validación de la API key", () => {
  test("acepta una key sin espacios y con largo suficiente", () => {
    expect(validateApiKeyInput(`  ${VALID_KEY}  `)).toEqual({ ok: true, value: VALID_KEY });
  });

  test("rechaza comandos", () => {
    const result = validateApiKeyInput("/start");

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("debía rechazar el comando");
    expect(result.message).toContain("comando");
  });

  test("rechaza keys con espacios internos", () => {
    const result = validateApiKeyInput("sk con espacios dentro");

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("debía rechazar los espacios");
    expect(result.message).toContain("espacios");
  });

  test("rechaza keys demasiado cortas", () => {
    const result = validateApiKeyInput("corta");

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("debía rechazar la key corta");
    expect(result.message).toContain("demasiado corta");
  });

  test("reconoce /cancel con y sin usuario", () => {
    expect(isCancelCommand("/cancel")).toBe(true);
    expect(isCancelCommand("/cancel@stoqra_test_bot")).toBe(true);
    expect(isCancelCommand("/start")).toBe(false);
  });
});

describe("validación del modelo", () => {
  test("acepta un nombre de modelo común", () => {
    expect(validateModelInput("  gpt-5-mini  ")).toEqual({ ok: true, value: "gpt-5-mini" });
  });

  test("acepta identificadores con barra y dos puntos", () => {
    expect(validateModelInput("deepseek/deepseek-chat").ok).toBe(true);
    expect(validateModelInput("accounts/fireworks/models/llama-v3:70b").ok).toBe(true);
  });

  test("rechaza comandos", () => {
    const result = validateModelInput("/start");

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("debía rechazar el comando");
    expect(result.message).toContain("comando");
  });

  test("rechaza nombres con espacios", () => {
    const result = validateModelInput("modelo con espacios");

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("debía rechazar los espacios");
    expect(result.message).toContain("espacios");
  });

  test("rechaza nombres demasiado largos", () => {
    const result = validateModelInput("m".repeat(101));

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("debía rechazar el nombre largo");
    expect(result.message).toContain("demasiado largo");
  });
});

describe("conversación /setapikey", () => {
  test("no inicia la conversación en grupos", async () => {
    const harness = createHarness();

    await harness.bot.handleUpdate(textUpdate("/setapikey", "group"));

    expect(hasText(harness.calls, "por privado")).toBe(true);
    expect(hasText(harness.calls, "Selecciona tu proveedor")).toBe(false);
    expect(harness.createdUsers).toHaveLength(0);
  });

  test("guarda la key y descarta el agente cacheado", async () => {
    const harness = createHarness();

    await startFlow(harness);
    await selectProvider(harness, "openrouter");
    await selectDefaultModel(harness);
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(harness.createdUsers).toEqual([
      {
        userId: String(USER_ID),
        provider: "openrouter",
        model: DEFAULT_MODEL.openrouter,
        apiKeyEncrypted: `enc:${VALID_KEY}`,
      },
    ]);
    expect(harness.invalidatedUsers).toEqual([String(USER_ID)]);
    expect(hasText(harness.calls, "Configuración guardada")).toBe(true);
    expect(hasText(harness.calls, "usá una key dedicada")).toBe(true);
  });

  test("permite elegir un modelo distinto al por defecto y lo guarda", async () => {
    const harness = createHarness();

    await startFlow(harness);
    await selectProvider(harness);
    await harness.bot.handleUpdate(textUpdate("gpt-4.1-mini"));
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(harness.createdUsers).toEqual([
      {
        userId: String(USER_ID),
        provider: "openai",
        model: "gpt-4.1-mini",
        apiKeyEncrypted: `enc:${VALID_KEY}`,
      },
    ]);
    expect(harness.validatedKeys).toEqual([
      { provider: "openai", apiKey: VALID_KEY, model: "gpt-4.1-mini" },
    ]);
    expect(hasText(harness.calls, "Modelo: gpt-4.1-mini")).toBe(true);
  });

  test("un modelo rechazado no se guarda y permite elegir otro sin reenviar la key", async () => {
    const harness = createHarness();
    harness.setValidationResult({
      status: "invalid",
      detail: 'modelo "modelo-malo" no disponible',
      reason: "model",
    });
    harness.setValidationResult({ status: "valid" });

    await startFlow(harness);
    await selectProvider(harness);
    await harness.bot.handleUpdate(textUpdate("modelo-malo"));
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(hasText(harness.calls, "no está disponible")).toBe(true);
    expect(harness.createdUsers).toHaveLength(0);

    await harness.bot.handleUpdate(textUpdate("modelo-bueno"));

    expect(harness.validatedKeys).toEqual([
      { provider: "openai", apiKey: VALID_KEY, model: "modelo-malo" },
      { provider: "openai", apiKey: VALID_KEY, model: "modelo-bueno" },
    ]);
    expect(harness.createdUsers).toHaveLength(1);
    expect(harness.createdUsers[0]?.model).toBe("modelo-bueno");
  });

  test("rechaza un comando como modelo y vuelve a pedirlo", async () => {
    const harness = createHarness();

    await startFlow(harness);
    await selectProvider(harness);
    await harness.bot.handleUpdate(textUpdate("/start"));
    await harness.bot.handleUpdate(textUpdate("gpt-4.1-mini"));
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(hasText(harness.calls, "Eso es un comando")).toBe(true);
    expect(harness.createdUsers).toHaveLength(1);
    expect(harness.createdUsers[0]?.model).toBe("gpt-4.1-mini");
  });

  test("si falla el borrado, avisa y no guarda la key", async () => {
    const harness = createHarness();

    await startFlow(harness);
    await selectProvider(harness);
    await selectDefaultModel(harness);
    harness.failDeleteMessage();
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(hasText(harness.calls, "No pude borrar")).toBe(true);
    expect(hasText(harness.calls, "revocá/rotá")).toBe(true);
    expect(harness.createdUsers).toHaveLength(0);
    expect(harness.invalidatedUsers).toHaveLength(0);
  });

  test("un comando en el paso de la key no se guarda y vuelve a pedir la key", async () => {
    const harness = createHarness();

    await startFlow(harness);
    await selectProvider(harness);
    await selectDefaultModel(harness);

    await harness.bot.handleUpdate(textUpdate("/start"));
    await harness.bot.handleUpdate(textUpdate("/setapikey"));

    expect(harness.createdUsers).toHaveLength(0);
    expect(countText(harness.calls, "Eso es un comando")).toBe(1);
    expect(hasText(harness.calls, "Ya hay una configuración en curso")).toBe(true);
    expect(countText(harness.calls, "Selecciona tu proveedor")).toBe(1);

    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(harness.createdUsers).toHaveLength(1);
  });

  test("rechaza una key con espacios y una demasiado corta, y luego acepta la válida", async () => {
    const harness = createHarness();

    await startFlow(harness);
    await selectProvider(harness);
    await selectDefaultModel(harness);

    await harness.bot.handleUpdate(textUpdate("sk con espacios dentro"));
    await harness.bot.handleUpdate(textUpdate("corta"));
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(hasText(harness.calls, "no puede tener espacios")).toBe(true);
    expect(hasText(harness.calls, "demasiado corta")).toBe(true);
    expect(harness.createdUsers).toHaveLength(1);
    expect(harness.createdUsers[0]?.apiKeyEncrypted).toBe(`enc:${VALID_KEY}`);
  });

  test("una key rechazada por el proveedor no se guarda, se borra y permite reintentar", async () => {
    const harness = createHarness();
    harness.setValidationResult({ status: "invalid", detail: "HTTP 401" });

    await startFlow(harness);
    await selectProvider(harness);
    await selectDefaultModel(harness);
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(harness.validatedKeys).toEqual([
      { provider: "openai", apiKey: VALID_KEY, model: DEFAULT_MODEL.openai },
    ]);
    expect(hasText(harness.calls, "rechazó esa API key")).toBe(true);
    expect(harness.createdUsers).toHaveLength(0);
    expect(harness.calls.filter((call) => call.method === "deleteMessage")).toHaveLength(1);

    harness.setValidationResult({ status: "valid" });
    await harness.bot.handleUpdate(textUpdate("sk-otra-key-1234567890"));

    expect(harness.createdUsers).toHaveLength(1);
    expect(harness.createdUsers[0]?.apiKeyEncrypted).toBe("enc:sk-otra-key-1234567890");
  });

  test("una key no verificable pide confirmación y /guardar la guarda", async () => {
    const harness = createHarness();
    harness.setValidationResult({ status: "unverified", detail: "timeout" });

    await startFlow(harness);
    await selectProvider(harness);
    await selectDefaultModel(harness);
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(hasText(harness.calls, "No pude verificar la API key")).toBe(true);
    expect(hasText(harness.calls, "/guardar")).toBe(true);
    expect(harness.createdUsers).toHaveLength(0);

    await harness.bot.handleUpdate(textUpdate("/guardar"));

    expect(harness.createdUsers).toHaveLength(1);
    expect(harness.createdUsers[0]?.apiKeyEncrypted).toBe(`enc:${VALID_KEY}`);
  });

  test("una key no verificable se descarta cuando el usuario manda otra", async () => {
    const harness = createHarness();
    harness.setValidationResult({ status: "unverified", detail: "HTTP 500" });

    await startFlow(harness);
    await selectProvider(harness);
    await selectDefaultModel(harness);
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(hasText(harness.calls, "No pude verificar la API key")).toBe(true);

    harness.setValidationResult({ status: "valid" });
    await harness.bot.handleUpdate(textUpdate("sk-otra-key-1234567890"));

    expect(harness.createdUsers).toHaveLength(1);
    expect(harness.createdUsers[0]?.apiKeyEncrypted).toBe("enc:sk-otra-key-1234567890");
  });

  test("un comando tras una key no verificable no la guarda ni la descarta", async () => {
    const harness = createHarness();
    harness.setValidationResult({ status: "unverified", detail: "timeout" });

    await startFlow(harness);
    await selectProvider(harness);
    await selectDefaultModel(harness);
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));
    await harness.bot.handleUpdate(textUpdate("/start"));

    expect(hasText(harness.calls, "Para guardar la key igual")).toBe(true);
    expect(harness.createdUsers).toHaveLength(0);

    await harness.bot.handleUpdate(textUpdate("/guardar"));

    expect(harness.createdUsers).toHaveLength(1);
    expect(harness.createdUsers[0]?.apiKeyEncrypted).toBe(`enc:${VALID_KEY}`);
  });

  test("/cancel corta el flujo en la elección del proveedor y permite reiniciar", async () => {
    const harness = createHarness();

    await startFlow(harness);
    await harness.bot.handleUpdate(textUpdate("/cancel"));

    expect(hasText(harness.calls, "Configuración cancelada")).toBe(true);
    expect(harness.createdUsers).toHaveLength(0);

    await startFlow(harness);

    expect(countText(harness.calls, "Selecciona tu proveedor")).toBe(2);
  });

  test("/cancel corta el flujo en el paso de la key y permite reiniciar", async () => {
    const harness = createHarness();

    await startFlow(harness);
    await selectProvider(harness);
    await selectDefaultModel(harness);
    await harness.bot.handleUpdate(textUpdate("/cancel"));

    expect(hasText(harness.calls, "Configuración cancelada")).toBe(true);
    expect(harness.createdUsers).toHaveLength(0);

    await startFlow(harness);

    expect(countText(harness.calls, "Selecciona tu proveedor")).toBe(2);
  });

  test("reenviar /setapikey durante el flujo no lo reinicia", async () => {
    const harness = createHarness();

    await startFlow(harness);
    await startFlow(harness);

    expect(hasText(harness.calls, "Ya hay una configuración en curso")).toBe(true);
    expect(countText(harness.calls, "Selecciona tu proveedor")).toBe(1);

    await selectProvider(harness);
    await selectDefaultModel(harness);
    await harness.bot.handleUpdate(textUpdate(VALID_KEY));

    expect(harness.createdUsers).toHaveLength(1);
  });

  test("una conversación abandonada se cierra por timeout y se puede reiniciar", async () => {
    setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const harness = createHarness();

    await startFlow(harness);
    setSystemTime(new Date(Date.now() + SET_API_KEY_TIMEOUT_MS + 60_000));
    await harness.bot.handleUpdate(callbackUpdate("provider:openai"));

    expect(countText(harness.calls, "Ingresá tu API key")).toBe(0);
    expect(harness.createdUsers).toHaveLength(0);

    await startFlow(harness);

    expect(countText(harness.calls, "Selecciona tu proveedor")).toBe(2);
  });
});

describe("conversación /borrarkey", () => {
  const existingUser: UserRecord = {
    user_id: String(USER_ID),
    provider: "openai",
    model: "gpt-5-mini",
    api_key_encrypted: "enc:sk-test-1234567890abcdef",
    created_at: "2026-01-01 00:00:00",
    updated_at: "2026-01-01 00:00:00",
  };

  test("solo se puede usar por privado", async () => {
    const harness = createHarness({ existingUser });

    await harness.bot.handleUpdate(textUpdate("/borrarkey", "group"));

    expect(hasText(harness.calls, "por privado")).toBe(true);
    expect(harness.deletedUsers).toHaveLength(0);
  });

  test("avisa si no hay una API key configurada", async () => {
    const harness = createHarness();

    await startDeleteFlow(harness);

    expect(hasText(harness.calls, "No tenés una API key configurada")).toBe(true);
    expect(harness.deletedUsers).toHaveLength(0);
  });

  test("no borra nada si se cancela con el botón", async () => {
    const harness = createHarness({ existingUser });

    await startDeleteFlow(harness);
    await harness.bot.handleUpdate(callbackUpdate("borrarkey:cancel"));

    expect(hasText(harness.calls, "No borré nada")).toBe(true);
    expect(harness.deletedUsers).toHaveLength(0);
  });

  test("no borra nada si se cancela con /cancel", async () => {
    const harness = createHarness({ existingUser });

    await startDeleteFlow(harness);
    await harness.bot.handleUpdate(textUpdate("/cancel"));

    expect(hasText(harness.calls, "No borré nada")).toBe(true);
    expect(harness.deletedUsers).toHaveLength(0);
  });

  test("borra los datos al confirmar y recuerda revocar la key", async () => {
    const harness = createHarness({ existingUser });

    await startDeleteFlow(harness);
    await harness.bot.handleUpdate(callbackUpdate("borrarkey:confirm"));

    expect(harness.deletedUsers).toEqual([String(USER_ID)]);
    expect(hasText(harness.calls, "No queda ningún dato tuyo")).toBe(true);
    expect(hasText(harness.calls, "revocar la key en el panel de openai")).toBe(true);
  });

  test("reenviar /borrarkey durante la confirmación no reinicia el flujo", async () => {
    const harness = createHarness({ existingUser });

    await startDeleteFlow(harness);
    await startDeleteFlow(harness);

    expect(hasText(harness.calls, "Ya hay una confirmación en curso")).toBe(true);
    expect(countText(harness.calls, "Vas a borrar tu configuración")).toBe(1);
  });
});
