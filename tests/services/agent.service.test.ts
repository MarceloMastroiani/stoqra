import { Database } from "bun:sqlite";
import { describe, expect, spyOn, test } from "bun:test";
import type { BaseMessage } from "@langchain/core/messages";
import { FakeListChatModel } from "@langchain/core/utils/testing";

import { BunSqliteSaver } from "../../src/db/checkpointer";
import type { UserRecord } from "../../src/db/database";
import type { SpreadsheetRepository } from "../../src/repository/spreadsheet.repository";
import { AgentService } from "../../src/services/agent.service";
import type { ChatModelFactory } from "../../src/services/chat-model.factory";
import type { CryptoService } from "../../src/services/crypto.service";
import type { UserService } from "../../src/services/user.service";

// FakeListChatModel.bindTools devuelve una copia nueva en cada llamada, lo que
// reinicia el contador de respuestas. Para los tests devolvemos la misma
// instancia y registramos los mensajes que recibe el modelo en cada turno.
class RecordingChatModel extends FakeListChatModel {
  readonly calls: BaseMessage[][] = [];
  readonly boundTools: unknown[][] = [];

  override bindTools(tools: Parameters<FakeListChatModel["bindTools"]>[0]) {
    this.boundTools.push(tools);
    return this;
  }

  override async _generate(...args: Parameters<FakeListChatModel["_generate"]>) {
    const [messages] = args;
    this.calls.push(messages);
    return super._generate(...args);
  }
}

function user(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    user_id: "u1",
    provider: "openai",
    model: null,
    api_key_encrypted: "enc:sk-test-1234567890abcdef",
    created_at: "2026-01-01 00:00:00",
    updated_at: "2026-01-01 00:00:00",
    ...overrides,
  };
}

function factoryFor(model: RecordingChatModel): ChatModelFactory {
  return { create: () => model } as unknown as ChatModelFactory;
}

function createService(
  userRecord: UserRecord | null,
  factory: ChatModelFactory,
  historyMaxMessages?: number,
): AgentService {
  const userService = { getUser: async () => userRecord } as unknown as UserService;
  const cryptoService = {
    decrypt: (value: string) => value.replace(/^enc:/, ""),
  } as unknown as CryptoService;
  const checkpointer = new BunSqliteSaver(new Database(":memory:"));
  const spreadsheetRepository = {
    get: () => null,
  } as unknown as SpreadsheetRepository;

  return new AgentService(
    userService,
    cryptoService,
    checkpointer,
    factory,
    spreadsheetRepository,
    historyMaxMessages,
  );
}

function messageText(message: BaseMessage): string {
  return typeof message.content === "string" ? message.content : JSON.stringify(message.content);
}

describe("AgentService", () => {
  test("avisa cuando el usuario no configuró su API key y no crea el agente", async () => {
    let createCalls = 0;
    const factory = {
      create: () => {
        createCalls++;
        return new RecordingChatModel({ responses: ["no"] });
      },
    } as unknown as ChatModelFactory;
    const service = createService(null, factory);

    const response = await service.getResponse("hola", "u1-chat-1", "u1");

    expect(response).toContain("Todavía no configuraste tu API key");
    expect(createCalls).toBe(0);
  });

  test("avisa cuando el provider no está soportado", async () => {
    let createCalls = 0;
    const factory = {
      create: () => {
        createCalls++;
        return new RecordingChatModel({ responses: ["no"] });
      },
    } as unknown as ChatModelFactory;
    const service = createService(user({ provider: "microsoft" }), factory);

    const response = await service.getResponse("hola", "u1-chat-1", "u1");

    expect(response).toContain('El proveedor "microsoft" no está soportado');
    expect(createCalls).toBe(0);
  });

  test("mantiene la memoria de la conversación entre turnos", async () => {
    const model = new RecordingChatModel({
      responses: ["primera respuesta", "segunda respuesta"],
    });
    const service = createService(user(), factoryFor(model));

    const first = await service.getResponse("hola", "u1-chat-1", "u1");
    const second = await service.getResponse("¿y ahora?", "u1-chat-1", "u1");

    expect(first).toBe("primera respuesta");
    expect(second).toBe("segunda respuesta");
    expect(model.calls).toHaveLength(2);

    const secondMessages = model.calls[1] ?? [];
    const texts = secondMessages.map(messageText);

    expect(texts).toContain("hola");
    expect(texts).toContain("primera respuesta");
    expect(texts[texts.length - 1]).toBe("¿y ahora?");
  });

  test("no comparte memoria entre sesiones distintas", async () => {
    const model = new RecordingChatModel({ responses: ["uno", "dos"] });
    const service = createService(user(), factoryFor(model));

    await service.getResponse("hola", "u1-chat-1", "u1");
    await service.getResponse("hola", "u1-chat-2", "u1");

    const secondMessages = model.calls[1] ?? [];
    const texts = secondMessages.map(messageText);

    expect(texts).toContain("hola");
    expect(texts).not.toContain("uno");
  });

  test("recorta el historial enviado al modelo al límite configurado", async () => {
    const model = new RecordingChatModel({ responses: ["r1", "r2", "r3"] });
    const service = createService(user(), factoryFor(model), 4);

    await service.getResponse("uno", "u1-chat-1", "u1");
    await service.getResponse("dos", "u1-chat-1", "u1");
    await service.getResponse("tres", "u1-chat-1", "u1");

    const lastCall = model.calls[2] ?? [];
    const history = lastCall.filter((message) => message.getType() !== "system");
    const texts = history.map(messageText);

    expect(history.length).toBeLessThanOrEqual(4);
    expect(texts[texts.length - 1]).toBe("tres");
    expect(texts).not.toContain("uno");
  });

  test("resetThread borra el historial persistido de la conversación", async () => {
    const model = new RecordingChatModel({ responses: ["r1", "r2"] });
    const service = createService(user(), factoryFor(model));

    await service.getResponse("uno", "u1-chat-1", "u1");
    await service.resetThread("u1-chat-1");
    await service.getResponse("dos", "u1-chat-1", "u1");

    const secondCall = (model.calls[1] ?? []).filter((message) => message.getType() !== "system");

    expect(secondCall.map(messageText)).toEqual(["dos"]);
  });

  test("crea el agente con las tools de planillas", async () => {
    const model = new RecordingChatModel({ responses: ["ok"] });
    const service = createService(user(), factoryFor(model));

    await service.getResponse("hola", "u1-chat-1", "u1");

    const names = model.boundTools.flat().map((tool) => (tool as { name: string }).name);

    expect(names).toContain("list_sheets");
    expect(names).toContain("search_rows");
    expect(names).toContain("filter_rows");
    expect(names).toContain("summarize_column");
    expect(names).toContain("find_missing_values");
  });

  test("usa el system prompt de Stoqra en español", async () => {
    const model = new RecordingChatModel({ responses: ["ok"] });
    const service = createService(user(), factoryFor(model));

    await service.getResponse("hola", "u1-chat-1", "u1");

    const system = (model.calls[0] ?? []).find((message) => message.getType() === "system");
    const text = system ? messageText(system) : "";

    expect(text).toContain("Stoqra");
    expect(text).toContain("español");
    expect(text).toContain("No pidas ni repitas API keys");
  });

  test("invalidateUser obliga a reconstruir el agente", async () => {
    const models: RecordingChatModel[] = [];
    const factory = {
      create: () => {
        const model = new RecordingChatModel({ responses: ["ok"] });
        models.push(model);
        return model;
      },
    } as unknown as ChatModelFactory;
    const service = createService(user(), factory);

    await service.getResponse("hola", "u1-chat-1", "u1");
    await service.getResponse("hola", "u1-chat-1", "u1");
    expect(models).toHaveLength(1);

    service.invalidateUser("u1");
    await service.getResponse("hola", "u1-chat-1", "u1");

    expect(models).toHaveLength(2);
  });

  test("traduce el error del modelo a un mensaje distinto según el tipo", async () => {
    const cases: { error: unknown; expected: string }[] = [
      { error: Object.assign(new Error("unauthorized"), { status: 401 }), expected: "API key" },
      {
        error: Object.assign(new Error("too many"), { status: 429 }),
        expected: "demasiadas solicitudes",
      },
      { error: new Error("boom"), expected: "error interno" },
    ];

    for (const { error, expected } of cases) {
      const model = new RecordingChatModel({ responses: ["ok"] });
      spyOn(model, "_generate").mockImplementation(async () => {
        throw error;
      });
      const service = createService(user(), factoryFor(model));

      const response = await service.getResponse("hola", `u1-${expected}`, "u1");

      expect(response).toContain(expected);
    }
  });
});
