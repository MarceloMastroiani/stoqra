import { PROVIDER_BASE_URLS, type Provider } from "../config";

const DEFAULT_TIMEOUT_MS = 10_000;
const ANTHROPIC_VERSION = "2023-06-01";

export type ApiKeyValidationResult =
  | { status: "valid" }
  | { status: "invalid"; detail: string }
  | { status: "unverified"; detail: string };

export type ApiKeyValidatorLike = {
  validate(provider: Provider, apiKey: string): Promise<ApiKeyValidationResult>;
};

export type ApiKeyValidatorOptions = {
  fetch?: typeof fetch;
  timeoutMs?: number;
};

type ValidationRequest = {
  url: string;
  headers: Record<string, string>;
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

function describeError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "timeout";
    return error.name || "error de red";
  }

  return "error de red";
}

export class ApiKeyValidator implements ApiKeyValidatorLike {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: ApiKeyValidatorOptions = {}) {
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async validate(provider: Provider, apiKey: string): Promise<ApiKeyValidationResult> {
    const request = buildRequest(provider, apiKey);

    try {
      const response = await this.fetchImpl(request.url, {
        method: "GET",
        headers: request.headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (response.ok) {
        return { status: "valid" };
      }

      if (response.status === 401 || response.status === 403) {
        return { status: "invalid", detail: `HTTP ${response.status}` };
      }

      return { status: "unverified", detail: `HTTP ${response.status}` };
    } catch (error) {
      return { status: "unverified", detail: describeError(error) };
    }
  }
}
