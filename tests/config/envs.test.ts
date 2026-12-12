import { describe, expect, test } from "bun:test";

import { EnvConfigError, type Envs, loadEnvs, parseEnvs } from "../../src/config/envs";

const VALID_KEY = Buffer.alloc(32, 7).toString("base64");
const VALID_TOKEN = "123456:bot-token";

function expectedEnvs(overrides: Partial<Envs> = {}): Envs {
  return {
    botToken: VALID_TOKEN,
    masterKey: VALID_KEY,
    dbPath: "stoqra.db",
    historyMaxMessages: 20,
    checkpointsKeep: 200,
    rateLimitMaxMessages: 10,
    rateLimitWindowSeconds: 60,
    maxInputChars: 4000,
    maxSpreadsheetRows: 5000,
    maxSpreadsheetSheets: 10,
    backupDir: "./backups",
    backupIntervalHours: 24,
    backupKeep: 7,
    ...overrides,
  };
}

function parseError(source: Record<string, string | undefined>): EnvConfigError {
  try {
    parseEnvs(source);
  } catch (error) {
    if (error instanceof EnvConfigError) return error;
    throw error;
  }

  throw new Error("parseEnvs debía fallar");
}

describe("parseEnvs", () => {
  test("mapea las variables válidas", () => {
    expect(parseEnvs({ BOT_TOKEN: VALID_TOKEN, MASTER_KEY: VALID_KEY })).toEqual(expectedEnvs());
  });

  test("usa los valores por defecto de historial, checkpoints y límites", () => {
    const envs = parseEnvs({ BOT_TOKEN: VALID_TOKEN, MASTER_KEY: VALID_KEY });

    expect(envs.dbPath).toBe("stoqra.db");
    expect(envs.historyMaxMessages).toBe(20);
    expect(envs.checkpointsKeep).toBe(200);
    expect(envs.rateLimitMaxMessages).toBe(10);
    expect(envs.rateLimitWindowSeconds).toBe(60);
    expect(envs.maxInputChars).toBe(4000);
    expect(envs.maxSpreadsheetRows).toBe(5000);
    expect(envs.maxSpreadsheetSheets).toBe(10);
    expect(envs.backupDir).toBe("./backups");
    expect(envs.backupIntervalHours).toBe(24);
    expect(envs.backupKeep).toBe(7);
  });

  test("acepta límites configurados por variables de entorno", () => {
    expect(
      parseEnvs({
        BOT_TOKEN: VALID_TOKEN,
        MASTER_KEY: VALID_KEY,
        DB_PATH: "/data/stoqra.db",
        HISTORY_MAX_MESSAGES: "8",
        CHECKPOINTS_KEEP: "50",
        RATE_LIMIT_MAX_MESSAGES: "3",
        RATE_LIMIT_WINDOW_SECONDS: "30",
        MAX_INPUT_CHARS: "1500",
        MAX_SPREADSHEET_ROWS: "800",
        MAX_SPREADSHEET_SHEETS: "4",
        BACKUP_DIR: "/data/backups",
        BACKUP_INTERVAL_HOURS: "6",
        BACKUP_KEEP: "3",
      }),
    ).toEqual(
      expectedEnvs({
        dbPath: "/data/stoqra.db",
        historyMaxMessages: 8,
        checkpointsKeep: 50,
        rateLimitMaxMessages: 3,
        rateLimitWindowSeconds: 30,
        maxInputChars: 1500,
        maxSpreadsheetRows: 800,
        maxSpreadsheetSheets: 4,
        backupDir: "/data/backups",
        backupIntervalHours: 6,
        backupKeep: 3,
      }),
    );
  });

  test("rechaza límites que no son enteros positivos", () => {
    const error = parseError({
      BOT_TOKEN: VALID_TOKEN,
      MASTER_KEY: VALID_KEY,
      HISTORY_MAX_MESSAGES: "0",
      CHECKPOINTS_KEEP: "-1",
      RATE_LIMIT_MAX_MESSAGES: "2.5",
      RATE_LIMIT_WINDOW_SECONDS: "abc",
      MAX_INPUT_CHARS: "",
      MAX_SPREADSHEET_ROWS: "0",
      MAX_SPREADSHEET_SHEETS: "abc",
      DB_PATH: "",
      BACKUP_DIR: "",
      BACKUP_INTERVAL_HOURS: "0",
      BACKUP_KEEP: "abc",
    });

    expect(error.issues.map((issue) => issue.variable)).toEqual([
      "DB_PATH",
      "HISTORY_MAX_MESSAGES",
      "CHECKPOINTS_KEEP",
      "RATE_LIMIT_MAX_MESSAGES",
      "RATE_LIMIT_WINDOW_SECONDS",
      "MAX_INPUT_CHARS",
      "MAX_SPREADSHEET_ROWS",
      "MAX_SPREADSHEET_SHEETS",
      "BACKUP_DIR",
      "BACKUP_INTERVAL_HOURS",
      "BACKUP_KEEP",
    ]);
  });

  test("rechaza BOT_TOKEN ausente", () => {
    const error = parseError({ MASTER_KEY: VALID_KEY });

    expect(error.issues.map((issue) => issue.variable)).toEqual(["BOT_TOKEN"]);
  });

  test("rechaza BOT_TOKEN vacío", () => {
    const error = parseError({ BOT_TOKEN: "", MASTER_KEY: VALID_KEY });

    expect(error.issues).toContainEqual({
      variable: "BOT_TOKEN",
      message: "BOT_TOKEN es obligatorio",
    });
  });

  test("rechaza MASTER_KEY que no decodifica a 32 bytes", () => {
    const shortKey = Buffer.alloc(16, 7).toString("base64");
    const error = parseError({ BOT_TOKEN: VALID_TOKEN, MASTER_KEY: shortKey });

    expect(error.issues.map((issue) => issue.variable)).toEqual(["MASTER_KEY"]);
    expect(error.message).toContain("32 bytes");
    expect(error.message).toContain("openssl rand -base64 32");
  });

  test("rechaza MASTER_KEY con caracteres que no son base64", () => {
    const error = parseError({ BOT_TOKEN: VALID_TOKEN, MASTER_KEY: "*".repeat(44) });

    expect(error.issues.map((issue) => issue.variable)).toEqual(["MASTER_KEY"]);
  });

  test("reporta todas las variables inválidas juntas", () => {
    const error = parseError({ BOT_TOKEN: "", MASTER_KEY: "no-es-base64!" });

    expect(error.issues.map((issue) => issue.variable)).toEqual(["BOT_TOKEN", "MASTER_KEY"]);
  });

  test("no incluye los valores en el mensaje de error", () => {
    const error = parseError({
      BOT_TOKEN: "token-super-secreto",
      MASTER_KEY: "clave-super-secreta",
    });

    expect(error.message).not.toContain("token-super-secreto");
    expect(error.message).not.toContain("clave-super-secreta");
  });
});

describe("loadEnvs", () => {
  test("devuelve las variables cuando son válidas", () => {
    expect(loadEnvs({ BOT_TOKEN: VALID_TOKEN, MASTER_KEY: VALID_KEY })).toEqual(expectedEnvs());
  });

  test("imprime los errores y sale con código 1", () => {
    const printed: string[] = [];
    let exitCode: number | undefined;

    expect(() =>
      loadEnvs(
        { BOT_TOKEN: "", MASTER_KEY: "no-es-base64!" },
        {
          print: (message) => printed.push(message),
          exit: (code): never => {
            exitCode = code;
            throw new Error("exit");
          },
        },
      ),
    ).toThrow("exit");

    const output = printed.join("\n");

    expect(exitCode).toBe(1);
    expect(output).toContain("Configuración de entorno inválida");
    expect(output).toContain("BOT_TOKEN");
    expect(output).toContain("MASTER_KEY");
  });
});
