import { describe, expect, test } from "bun:test";

import { ApiKeyValidator } from "../../src/services/api-key-validator";

type CapturedRequest = {
  url: string;
  method: string | undefined;
  headers: Record<string, string>;
};

function response(status: number): Response {
  return new Response(null, { status });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function captureFetch(handler: (request: CapturedRequest) => Response | Promise<Response>) {
  const requests: CapturedRequest[] = [];

  const fakeFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    const request: CapturedRequest = {
      url,
      method: init?.method,
      headers: Object.fromEntries(headers.entries()),
    };

    requests.push(request);

    return handler(request);
  };

  return { fetch: fakeFetch as unknown as typeof fetch, requests };
}

const KEY = "sk-test-1234567890abcdef";

describe("ApiKeyValidator", () => {
  test("usa /models con Bearer para proveedores compatibles con OpenAI", async () => {
    const { fetch, requests } = captureFetch(() => response(200));
    const validator = new ApiKeyValidator({ fetch });

    const result = await validator.validate("openai", KEY);

    expect(result).toEqual({ status: "valid" });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe("https://api.openai.com/v1/models");
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
  });

  test("recorta la barra final y arma el endpoint de modelos de cada proveedor", async () => {
    const { fetch, requests } = captureFetch(() => response(200));
    const validator = new ApiKeyValidator({ fetch });

    await validator.validate("google", KEY);

    expect(requests[0]?.url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/models");
  });

  test("valida Anthropic con x-api-key y anthropic-version", async () => {
    const { fetch, requests } = captureFetch(() => response(200));
    const validator = new ApiKeyValidator({ fetch });

    const result = await validator.validate("anthropic", KEY);

    expect(result).toEqual({ status: "valid" });
    expect(requests[0]?.url).toBe("https://api.anthropic.com/v1/models");
    expect(requests[0]?.headers["x-api-key"]).toBe(KEY);
    expect(requests[0]?.headers["anthropic-version"]).toBe("2023-06-01");
    expect(requests[0]?.headers.authorization).toBeUndefined();
  });

  test("valida OpenRouter contra /key porque /models es público", async () => {
    const { fetch, requests } = captureFetch(() => response(200));
    const validator = new ApiKeyValidator({ fetch });

    const result = await validator.validate("openrouter", KEY);

    expect(result).toEqual({ status: "valid" });
    expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/key");
    expect(requests[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
  });

  test("marca 401 y 403 como key inválida", async () => {
    for (const status of [401, 403]) {
      const { fetch } = captureFetch(() => response(status));
      const validator = new ApiKeyValidator({ fetch });

      const result = await validator.validate("openai", KEY);

      expect(result).toEqual({ status: "invalid", detail: `HTTP ${status}` });
    }
  });

  test("un error del proveedor queda como no verificado", async () => {
    const { fetch } = captureFetch(() => response(500));
    const validator = new ApiKeyValidator({ fetch });

    const result = await validator.validate("groq", KEY);

    expect(result).toEqual({ status: "unverified", detail: "HTTP 500" });
  });

  test("un error de red queda como no verificado", async () => {
    const { fetch } = captureFetch(() => {
      throw new Error("network down");
    });
    const validator = new ApiKeyValidator({ fetch });

    const result = await validator.validate("deepseek", KEY);

    expect(result).toEqual({ status: "unverified", detail: "Error" });
  });

  test("un timeout queda como no verificado con detalle explícito", async () => {
    const { fetch } = captureFetch(() => {
      const error = new Error("timed out");
      error.name = "TimeoutError";
      throw error;
    });
    const validator = new ApiKeyValidator({ fetch });

    const result = await validator.validate("openai", KEY);

    expect(result).toEqual({ status: "unverified", detail: "timeout" });
  });

  test("valida que el modelo elegido exista en la lista del proveedor", async () => {
    const { fetch, requests } = captureFetch((request) =>
      request.url.endsWith("/key")
        ? response(200)
        : jsonResponse({ data: [{ id: "gpt-5-mini" }, { id: "gpt-5" }] }),
    );
    const validator = new ApiKeyValidator({ fetch });

    const result = await validator.validate("openai", KEY, "gpt-5");

    expect(result).toEqual({ status: "valid" });
    expect(requests.map((request) => request.url)).toEqual([
      "https://api.openai.com/v1/models",
      "https://api.openai.com/v1/models",
    ]);
  });

  test("marca como inválido un modelo que no está en la lista", async () => {
    const { fetch } = captureFetch(() => jsonResponse({ data: [{ id: "gpt-5-mini" }] }));
    const validator = new ApiKeyValidator({ fetch });

    const result = await validator.validate("openai", KEY, "modelo-inexistente");

    expect(result).toEqual({
      status: "invalid",
      detail: 'modelo "modelo-inexistente" no disponible',
      reason: "model",
    });
  });

  test("consulta la lista pública de OpenRouter después de validar /key", async () => {
    const { fetch, requests } = captureFetch((request) =>
      request.url.endsWith("/key")
        ? response(200)
        : jsonResponse({ data: [{ id: "deepseek/deepseek-chat" }] }),
    );
    const validator = new ApiKeyValidator({ fetch });

    const result = await validator.validate("openrouter", KEY, "deepseek/deepseek-chat");

    expect(result).toEqual({ status: "valid" });
    expect(requests.map((request) => request.url)).toEqual([
      "https://openrouter.ai/api/v1/key",
      "https://openrouter.ai/api/v1/models",
    ]);
  });

  test("una lista de modelos inaccesible deja el modelo como no verificado", async () => {
    const { fetch } = captureFetch((request) =>
      request.url.endsWith("/key") ? response(200) : response(500),
    );
    const validator = new ApiKeyValidator({ fetch });

    const result = await validator.validate("openrouter", KEY, "deepseek/deepseek-chat");

    expect(result).toEqual({ status: "unverified", detail: "HTTP 500" });
  });
});
