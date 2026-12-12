import { describe, expect, test } from "bun:test";

import { BOT_COMMANDS, HELP_TEXT } from "../../src/bot/commands";

describe("comandos del bot", () => {
  test("registra los comandos públicos en el menú de Telegram", () => {
    expect(BOT_COMMANDS.map((command) => command.command)).toEqual([
      "start",
      "setapikey",
      "reset",
      "borrarkey",
      "help",
      "cancel",
    ]);
  });

  test("la ayuda menciona los comandos disponibles", () => {
    for (const command of BOT_COMMANDS) {
      expect(HELP_TEXT).toContain(`/${command.command}`);
    }

    expect(HELP_TEXT).toContain("/guardar");
  });
});
