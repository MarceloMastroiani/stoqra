import { PROVIDER_BASE_URLS, type Provider } from "../config";

const DEFAULT_TIMEOUT_MS = 10_000;
const ANTHROPIC_VERSION = "2023-06-01";

export type ApiKeyValidationResult =
  | { status: "valid" }
  | { status: "invalid"; detail: string; reason?: "api_key" | "model" }
  | { status: "unverified"; detail: string };

export type ApiKeyValidatorLike = {
  validate(
    provider: Provider,
    apiKey: string,
    model?: string | null,
  ): Promise<ApiKeyValidationResult>;
};

export type ApiKeyValidatorOptions = {
  fetch?: typeof fetch;
  timeoutMs?: number;
};

type ValidationRequest = {
  url: string;
  headers: Record<string, string>;
};

type ModelList = {
  data?: { id?: unknown }[];
};

function modelsUrl(baseURL: string): string {
  return `${baseURL.replace(/\/+$/, "")}/models`;
}

function buildRequest(provider: Provider, apiKey: string): ValidationRequest {
  if (provider === "anthropic") {
    return {
      url: "https://api.anthropic.com/v1/models",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
    };
  }

  if (provider === "openrouter") {
    return {
      // /models es público en OpenRouter, así que validamos contra /key.
      url: "https://openrouter.ai/api/v1/key",
      headers: { Authorization: `Bearer ${apiKey}` },
    };
  }

  return {
    url: modelsUrl(PROVIDER_BASE_URLS[provider]),
    headers: { Authorization: `Bearer ${apiKey}` },
  };
}

// Lista de modelos disponibles. En OpenRouter es pública, pero mandar la key
// no molesta y mantiene el mismo esquema para todos los proveedores.
function buildModelsRequest(provider: Provider, apiKey: string): ValidationRequest {
  if (provider === "anthropic") {
    return {
      url: "https://api.anthropic.com/v1/models?limit=1000",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
    };
  }

  if (provider === "openrouter") {
    return {
      url: "https://openrouter.ai/api/v1/models",
      headers: { Authorization: `Bearer ${apiKey}` },
    };
  }

  return {
    url: modelsUrl(PROVIDER_BASE_URLS[provider]),
    headers: { Authorization: `Bearer ${apiKey}` },
  };
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "timeout";
    return error.name || "error de red";
  }

  return "error de red";
}

function invalidStatus(status: number): ApiKeyValidationResult {
  if (status === 401 || status === 403) {
    return { status: "invalid", detail: `HTTP ${status}` };
  }

  return { status: "unverified", detail: `HTTP ${status}` };
}

export class ApiKeyValidator implements ApiKeyValidatorLike {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: ApiKeyValidatorOptions = {}) {
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async validate(
    provider: Provider,
    apiKey: string,
    model?: string | null,
  ): Promise<ApiKeyValidationResult> {
    const keyResult = await this.request(buildRequest(provider, apiKey));

    if (keyResult.status !== "valid" || !model) return keyResult;

    return this.checkModel(provider, apiKey, model);
  }

  // Confirma que el modelo pedido aparezca en la lista del proveedor. Sin red
  // no se puede afirmar que no exista, así que queda como "unverified".
  private async checkModel(
    provider: Provider,
    apiKey: string,
    model: string,
  ): Promise<ApiKeyValidationResult> {
    const request = buildModelsRequest(provider, apiKey);

    try {
      const response = await this.fetchImpl(request.url, {
        method: "GET",
        headers: request.headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) return invalidStatus(response.status);

      const body = (await response.json()) as ModelList;
      const ids = Array.isArray(body.data)
        ? body.data
            .map((entry) => entry?.id)
            .filter((id): id is string => typeof id === "string" && id.length > 0)
        : [];

      if (ids.length === 0) return { status: "unverified", detail: "sin lista de modelos" };

      if (!ids.includes(model)) {
        return { status: "invalid", detail: `modelo "${model}" no disponible`, reason: "model" };
      }

      return { status: "valid" };
    } catch (error) {
      return { status: "unverified", detail: describeError(error) };
    }
  }

  private async request(request: ValidationRequest): Promise<ApiKeyValidationResult> {
    try {
      const response = await this.fetchImpl(request.url, {
        method: "GET",
        headers: request.headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (response.ok) return { status: "valid" };

      return invalidStatus(response.status);
    } catch (error) {
      return { status: "unverified", detail: describeError(error) };
    }
  }
}
