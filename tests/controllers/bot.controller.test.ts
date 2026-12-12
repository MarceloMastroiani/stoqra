import { describe, expect, test } from "bun:test";
import type { BotController } from "../../src/controllers/bot.controller";
import { BotController as Controller } from "../../src/controllers/bot.controller";
import type { AgentService } from "../../src/services/agent.service";
import type { SpreadsheetService } from "../../src/services/spreadsheet.service";
import { SpreadsheetError } from "../../src/spreadsheet/parser";
import { TELEGRAM_MAX_MESSAGE_LENGTH } from "../../src/utils/text";

type TextContext = Parameters<BotController["message"]>[0];

function textContext(text: string, replies: string[]): TextContext {
  return {
    message: { text },
    from: { id: 7 },
    chat: { id: 7 },
    reply: async (value: string) => {
      replies.push(value);
      return {};
    },
  } as unknown as TextContext;
}

function controllerWith(getResponse: AgentService["getResponse"]): Controller {
  return new Controller({ getResponse } as unknown as AgentService, {} as SpreadsheetService);
}

describe("BotController.message", () => {
  test("envía una respuesta corta en un solo mensaje", async () => {
    const replies: string[] = [];
    const controller = controllerWith(async () => "respuesta corta");

    await controller.message(textContext("hola", replies));

    expect(replies).toEqual(["respuesta corta"]);
  });

  test("parte una respuesta larga en varios mensajes sin perder contenido", async () => {
    const longText = "palabra ".repeat(1200);
    const replies: string[] = [];
    const controller = controllerWith(async () => longText);

    await controller.message(textContext("hola", replies));

    expect(replies.length).toBeGreaterThan(1);
    expect(replies.every((reply) => reply.length <= TELEGRAM_MAX_MESSAGE_LENGTH)).toBe(true);
    expect(replies.join(" ").replace(/\s+/g, " ").trim()).toBe(
      longText.replace(/\s+/g, " ").trim(),
    );
  });

  test("responde un mensaje genérico si el agente falla", async () => {
    const replies: string[] = [];
    const controller = controllerWith(async () => {
      throw new Error("falló");
    });

    await controller.message(textContext("hola", replies));

    expect(replies).toEqual(["Algo salió mal. Intentá de nuevo en un rato."]);
  });

  test("ignora mensajes vacíos", async () => {
    const replies: string[] = [];
    const controller = controllerWith(async () => "no debería llamarse");

    await controller.message(textContext("   ", replies));

    expect(replies).toEqual([]);
  });
});

describe("BotController.reset", () => {
  test("borra la memoria del thread usuario-chat y confirma", async () => {
    const replies: string[] = [];
    const resets: string[] = [];
    const controller = new Controller(
      {
        getResponse: async () => "",
        resetThread: async (sessionId: string) => {
          resets.push(sessionId);
        },
      } as unknown as AgentService,
      {} as SpreadsheetService,
    );

    await controller.reset(
      textContext("", replies) as unknown as Parameters<Controller["reset"]>[0],
    );

    expect(resets).toEqual(["7-7"]);
    expect(replies[0]).toContain("Borré la memoria");
  });

  test("avisa si no pudo borrar la memoria", async () => {
    const replies: string[] = [];
    const controller = new Controller(
      {
        getResponse: async () => "",
        resetThread: async () => {
          throw new Error("db caída");
        },
      } as unknown as AgentService,
      {} as SpreadsheetService,
    );

    await controller.reset(
      textContext("", replies) as unknown as Parameters<Controller["reset"]>[0],
    );

    expect(replies[0]).toContain("No pude borrar la memoria");
  });
});

describe("BotController.help", () => {
  test("lista los comandos disponibles", async () => {
    const replies: string[] = [];
    const controller = controllerWith(async () => "");

    await controller.help(textContext("", replies) as unknown as Parameters<Controller["help"]>[0]);

    expect(replies[0]).toContain("/setapikey");
    expect(replies[0]).toContain("/reset");
    expect(replies[0]).toContain("/help");
  });
});

function spreadsheetStub(overrides: Partial<SpreadsheetService> = {}): SpreadsheetService {
  return {
    assertSupported: () => {},
    download: async () => new Uint8Array([1, 2, 3]),
    ingest: () => ({
      fileName: "datos.csv",
      totalRows: 1,
      sheets: [{ name: "Sheet1", columns: ["a"], rows: [{ a: 1 }] }],
    }),
    summary: () => "✅ Planilla cargada",
    ...overrides,
  } as unknown as SpreadsheetService;
}

function documentContext(
  replies: string[],
  options: { fileName?: string; userId?: number | null; fileError?: Error } = {},
) {
  let getFileCalls = 0;

  const ctx = {
    message: {
      document: {
        file_id: "file-1",
        file_name: options.fileName ?? "datos.csv",
        file_size: 10,
      },
    },
    from: options.userId === null ? undefined : { id: options.userId ?? 7 },
    chat: { id: 7 },
    getFile: async () => {
      getFileCalls++;
      if (options.fileError) throw options.fileError;
      return { file_id: "file-1", file_path: "documents/file_1.csv" };
    },
    reply: async (value: string) => {
      replies.push(value);
      return {};
    },
  } as unknown as Parameters<BotController["handleDocument"]>[0];

  return { ctx, getFileCalls: () => getFileCalls };
}

describe("BotController.handleDocument", () => {
  test("descarga, procesa y responde el resumen de la planilla", async () => {
    const replies: string[] = [];
    const controller = new Controller({} as AgentService, spreadsheetStub());
    const { ctx } = documentContext(replies);

    await controller.handleDocument(ctx);

    expect(replies).toEqual(["✅ Planilla cargada"]);
  });

  test("valida el archivo antes de descargarlo", async () => {
    const replies: string[] = [];
    const controller = new Controller(
      {} as AgentService,
      spreadsheetStub({
        assertSupported: () => {
          throw new SpreadsheetError("Formato no soportado. Mandá un archivo .xlsx, .xls, .csv.");
        },
      }),
    );
    const { ctx, getFileCalls } = documentContext(replies);

    await controller.handleDocument(ctx);

    expect(replies).toEqual(["Formato no soportado. Mandá un archivo .xlsx, .xls, .csv."]);
    expect(getFileCalls()).toBe(0);
  });

  test("responde un error comprensible si el archivo no se puede leer", async () => {
    const replies: string[] = [];
    const controller = new Controller(
      {} as AgentService,
      spreadsheetStub({
        download: async () => {
          throw new SpreadsheetError("No pude descargar el archivo desde Telegram.");
        },
      }),
    );
    const { ctx } = documentContext(replies);

    await controller.handleDocument(ctx);

    expect(replies).toEqual(["No pude descargar el archivo desde Telegram."]);
  });

  test("responde un mensaje genérico ante un error inesperado", async () => {
    const replies: string[] = [];
    const controller = new Controller({} as AgentService, spreadsheetStub());
    const { ctx } = documentContext(replies, { fileError: new Error("boom") });

    await controller.handleDocument(ctx);

    expect(replies).toEqual(["No pude procesar el archivo. Intentá de nuevo en un rato."]);
  });

  test("ignora documentos sin usuario", async () => {
    const replies: string[] = [];
    const controller = new Controller({} as AgentService, spreadsheetStub());
    const { ctx, getFileCalls } = documentContext(replies, { userId: null });

    await controller.handleDocument(ctx);

    expect(replies).toEqual([]);
    expect(getFileCalls()).toBe(0);
  });
});
