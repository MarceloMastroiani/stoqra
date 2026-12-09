export type AgentErrorKind = "auth" | "rate_limit" | "timeout" | "internal";

const AUTH_MESSAGE_PATTERNS = [
  /unauthorized/i,
  /forbidden/i,
  /invalid api key/i,
  /incorrect api key/i,
  /authentication/i,
];

const RATE_LIMIT_MESSAGE_PATTERNS = [/rate limit/i, /too many requests/i, /\b429\b/];
const TIMEOUT_MESSAGE_PATTERNS = [
  /timeout/i,
  /timed out/i,
  /fetch failed/i,
  /econn(?:refused|reset|aborted)/i,
  /enotfound/i,
  /network error/i,
];
const TIMEOUT_NAME_PATTERNS = [/timeout/i, /abort/i, /connection/i, /network/i];
const RATE_LIMIT_NAME_PATTERNS = [/rate.?limit/i];
const AUTH_NAME_PATTERNS = [/auth/i];

function extractStatus(error: unknown, depth = 0): number | undefined {
  if (depth > 3 || typeof error !== "object" || error === null) return undefined;

  const record = error as Record<string, unknown>;

  for (const key of ["status", "statusCode"]) {
    const value = record[key];
    if (typeof value === "number") return value;
  }

  for (const key of ["error", "response", "cause"]) {
    const status = extractStatus(record[key], depth + 1);
    if (status !== undefined) return status;
  }

  return undefined;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name.toLowerCase() : "";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "";
}

export function classifyAgentError(error: unknown): AgentErrorKind {
  const status = extractStatus(error);

  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";

  const name = errorName(error);
  const message = errorMessage(error);

  if (
    TIMEOUT_NAME_PATTERNS.some((pattern) => pattern.test(name)) ||
    TIMEOUT_MESSAGE_PATTERNS.some((pattern) => pattern.test(message))
  ) {
    return "timeout";
  }

  if (
    RATE_LIMIT_NAME_PATTERNS.some((pattern) => pattern.test(name)) ||
    RATE_LIMIT_MESSAGE_PATTERNS.some((pattern) => pattern.test(message))
  ) {
    return "rate_limit";
  }

  if (
    AUTH_NAME_PATTERNS.some((pattern) => pattern.test(name)) ||
    AUTH_MESSAGE_PATTERNS.some((pattern) => pattern.test(message))
  ) {
    return "auth";
  }

  return "internal";
}

export function agentErrorMessage(kind: AgentErrorKind): string {
  switch (kind) {
    case "auth":
      return "🔑 El proveedor rechazó tu API key. Verificala y volvé a configurarla con /setapikey.";
    case "rate_limit":
      return "⏳ El proveedor está recibiendo demasiadas solicitudes. Esperá unos segundos y volvé a intentar.";
    case "timeout":
      return "🌐 No pude comunicarme con el proveedor (timeout o red). Revisá tu conexión y reintentá en un rato.";
    case "internal":
      return "⚠️ Ocurrió un error interno al procesar tu mensaje. Volvé a intentar en un rato.";
  }
}

export function extractHttpStatus(error: unknown): number | undefined {
  return extractStatus(error);
}

// Los proveedores pueden incluir el prompt o la key en el mensaje del error.
// Para el log conservamos solo el nombre y las líneas de stack (sin la primera,
// que repite el mensaje).
export function errorStackFrames(error: unknown): string | undefined {
  if (!(error instanceof Error) || !error.stack) return undefined;

  return error.stack.split("\n").slice(1).join("\n");
}
