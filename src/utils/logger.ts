import pino from "pino";

// Rutas que nunca deben aparecer en los logs: credenciales de usuarios,
// el token del bot y la clave maestra.
const REDACT_PATHS = [
  "apiKey",
  "api_key",
  "api_key_encrypted",
  "token",
  "masterKey",
  "*.apiKey",
  "*.api_key",
  "*.api_key_encrypted",
  "*.token",
  "*.masterKey",
];

type CreateLoggerOptions = {
  level?: string;
  destination?: pino.DestinationStream;
};

export function createLogger(options: CreateLoggerOptions = {}): pino.Logger {
  return pino(
    {
      level: options.level ?? "info",
      redact: {
        paths: REDACT_PATHS,
        censor: "[REDACTED]",
      },
    },
    options.destination,
  );
}

export const logger = createLogger();
