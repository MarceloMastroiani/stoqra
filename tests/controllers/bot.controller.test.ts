import { describe, expect, test } from "bun:test";
import type { BotController } from "../../src/controllers/bot.controller";
import { BotController as Controller } from "../../src/controllers/bot.controller";
import type { AgentService } from "../../src/services/agent.service";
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
  return new Controller({ getResponse } as unknown as AgentService);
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
    const controller = new Controller({
      getResponse: async () => "",
      resetThread: async (sessionId: string) => {
        resets.push(sessionId);
      },
    } as unknown as AgentService);

    await controller.reset(
      textContext("", replies) as unknown as Parameters<Controller["reset"]>[0],
    );

    expect(resets).toEqual(["7-7"]);
    expect(replies[0]).toContain("Borré la memoria");
  });

  test("avisa si no pudo borrar la memoria", async () => {
    const replies: string[] = [];
    const controller = new Controller({
      getResponse: async () => "",
      resetThread: async () => {
        throw new Error("db caída");
      },
    } as unknown as AgentService);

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
