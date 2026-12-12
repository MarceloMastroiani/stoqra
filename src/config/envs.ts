import { z } from "zod";

const MASTER_KEY_BYTES = 32;
const MASTER_KEY_HINT = "Generala con: openssl rand -base64 32";

type EnvSource = Record<string, string | undefined>;

export type EnvIssue = {
  variable: string;
  message: string;
};

export type Envs = {
  botToken: string;
  masterKey: string;
  dbPath: string;
  historyMaxMessages: number;
  checkpointsKeep: number;
  rateLimitMaxMessages: number;
  rateLimitWindowSeconds: number;
  maxInputChars: number;
  maxSpreadsheetRows: number;
  maxSpreadsheetSheets: number;
  backupDir: string;
  backupIntervalHours: number;
  backupKeep: number;
};

function isMasterKey(value: string): boolean {
  if (value.length % 4 !== 0) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  return Buffer.from(value, "base64").length === MASTER_KEY_BYTES;
}

const envsSchema = z.object({
  BOT_TOKEN: z.string().min(1, "BOT_TOKEN es obligatorio"),
  MASTER_KEY: z
    .string()
    .min(1, "MASTER_KEY es obligatoria")
    .refine(
      isMasterKey,
      `MASTER_KEY debe ser una clave de ${MASTER_KEY_BYTES} bytes codificada en base64. ${MASTER_KEY_HINT}`,
    ),
  DB_PATH: z.string().min(1).default("stoqra.db"),
  HISTORY_MAX_MESSAGES: z.coerce.number().int().positive().default(20),
  CHECKPOINTS_KEEP: z.coerce.number().int().positive().default(200),
  RATE_LIMIT_MAX_MESSAGES: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  MAX_INPUT_CHARS: z.coerce.number().int().positive().default(4000),
  MAX_SPREADSHEET_ROWS: z.coerce.number().int().positive().default(5000),
  MAX_SPREADSHEET_SHEETS: z.coerce.number().int().positive().default(10),
  BACKUP_DIR: z.string().min(1).default("./backups"),
  BACKUP_INTERVAL_HOURS: z.coerce.number().positive().default(24),
  BACKUP_KEEP: z.coerce.number().int().positive().default(7),
});

function formatIssues(issues: EnvIssue[]): string {
  const lines = issues.map((issue) => `  - ${issue.variable}: ${issue.message}`);
  return ["Configuración de entorno inválida:", ...lines].join("\n");
}

export class EnvConfigError extends Error {
  readonly issues: EnvIssue[];

  constructor(issues: EnvIssue[]) {
    super(formatIssues(issues));
    this.name = "EnvConfigError";
    this.issues = issues;
  }
}

/**
 * Valida y normaliza las variables de entorno sin tocar `process`.
 * Lanza `EnvConfigError` con un mensaje legible por variable (nunca con los valores).
 */
export function parseEnvs(source: EnvSource): Envs {
  const result = envsSchema.safeParse(source);

  if (!result.success) {
    const issues: EnvIssue[] = result.error.issues.map((issue) => ({
      variable: issue.path.join(".") || "desconocida",
      message: issue.message,
    }));
    throw new EnvConfigError(issues);
  }

  return {
    botToken: result.data.BOT_TOKEN,
    masterKey: result.data.MASTER_KEY,
    dbPath: result.data.DB_PATH,
    historyMaxMessages: result.data.HISTORY_MAX_MESSAGES,
    checkpointsKeep: result.data.CHECKPOINTS_KEEP,
    rateLimitMaxMessages: result.data.RATE_LIMIT_MAX_MESSAGES,
    rateLimitWindowSeconds: result.data.RATE_LIMIT_WINDOW_SECONDS,
    maxInputChars: result.data.MAX_INPUT_CHARS,
    maxSpreadsheetRows: result.data.MAX_SPREADSHEET_ROWS,
    maxSpreadsheetSheets: result.data.MAX_SPREADSHEET_SHEETS,
    backupDir: result.data.BACKUP_DIR,
    backupIntervalHours: result.data.BACKUP_INTERVAL_HOURS,
    backupKeep: result.data.BACKUP_KEEP,
  };
}

type LoadEnvsDeps = {
  print?: (message: string) => void;
  exit?: (code: number) => never;
};

/**
 * Punto de entrada para la app: imprime los errores y termina el proceso.
 * `print` y `exit` son inyectables para poder testear el camino de error.
 */
export function loadEnvs(source: EnvSource = process.env, deps: LoadEnvsDeps = {}): Envs {
  const print = deps.print ?? ((message: string) => process.stderr.write(`${message}\n`));
  const exit = deps.exit ?? ((code: number): never => process.exit(code));

  try {
    return parseEnvs(source);
  } catch (error) {
    const message =
      error instanceof EnvConfigError
        ? error.message
        : "No se pudo leer la configuración de entorno.";
    print(message);
    return exit(1);
  }
}
