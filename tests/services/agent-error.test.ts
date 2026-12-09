import { describe, expect, test } from "bun:test";

import {
  agentErrorMessage,
  classifyAgentError,
  errorStackFrames,
  extractHttpStatus,
} from "../../src/services/agent-error";

function errorWithName(name: string, message = "falló"): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

describe("classifyAgentError", () => {
  test("clasifica 401 y 403 como autenticación", () => {
    expect(classifyAgentError({ status: 401 })).toBe("auth");
    expect(classifyAgentError({ status: 403 })).toBe("auth");
    expect(classifyAgentError({ error: { status: 401 } })).toBe("auth");
    expect(classifyAgentError({ response: { status: 403 } })).toBe("auth");
  });

  test("clasifica 429 como rate limit", () => {
    expect(classifyAgentError({ statusCode: 429 })).toBe("rate_limit");
  });

  test("clasifica timeouts y errores de red", () => {
    expect(classifyAgentError(errorWithName("TimeoutError"))).toBe("timeout");
    expect(classifyAgentError(errorWithName("AbortError"))).toBe("timeout");
    expect(classifyAgentError(new Error("fetch failed"))).toBe("timeout");
    expect(classifyAgentError(new Error("connect ECONNREFUSED 127.0.0.1"))).toBe("timeout");
    expect(classifyAgentError(new Error("getaddrinfo ENOTFOUND api.example.com"))).toBe("timeout");
  });

  test("reconoce rate limit y auth por nombre o mensaje", () => {
    expect(classifyAgentError(errorWithName("RateLimitError"))).toBe("rate_limit");
    expect(classifyAgentError(new Error("Rate limit exceeded"))).toBe("rate_limit");
    expect(classifyAgentError(new Error("429 Too Many Requests"))).toBe("rate_limit");
    expect(classifyAgentError(errorWithName("AuthenticationError"))).toBe("auth");
    expect(classifyAgentError(new Error("Invalid API key provided"))).toBe("auth");
    expect(classifyAgentError(new Error("Unauthorized"))).toBe("auth");
  });

  test("deja el resto como interno", () => {
    expect(classifyAgentError(new Error("boom"))).toBe("internal");
    expect(classifyAgentError("texto suelto")).toBe("internal");
    expect(classifyAgentError(undefined)).toBe("internal");
  });
});

describe("agentErrorMessage", () => {
  test("devuelve un mensaje distinto por tipo", () => {
    const messages = [
      agentErrorMessage("auth"),
      agentErrorMessage("rate_limit"),
      agentErrorMessage("timeout"),
      agentErrorMessage("internal"),
    ];

    expect(new Set(messages).size).toBe(4);
    expect(messages[0]).toContain("/setapikey");
    expect(messages[1]).toContain("solicitudes");
    expect(messages[2]).toContain("timeout");
    expect(messages[3]).toContain("error interno");
  });
});

describe("extractHttpStatus", () => {
  test("lee el status en distintos niveles sin entrar en ciclos", () => {
    expect(extractHttpStatus({ status: 418 })).toBe(418);
    expect(extractHttpStatus({ cause: { response: { status: 500 } } })).toBe(500);
    expect(extractHttpStatus(new Error("sin status"))).toBeUndefined();

    const cyclic: Record<string, unknown> = {};
    cyclic.cause = cyclic;
    expect(extractHttpStatus(cyclic)).toBeUndefined();
  });
});

describe("errorStackFrames", () => {
  test("omite la primera línea del stack para no loguear el mensaje del error", () => {
    const error = new Error("contenido sensible que no debe loguearse");
    const frames = errorStackFrames(error);

    expect(frames).toBeDefined();
    expect(frames).not.toContain("contenido sensible");
    expect(frames?.trimStart().startsWith("Error:")).toBe(false);
    expect(frames).toContain("at ");
  });
});
