import { describe, expect, test } from "bun:test";

import { DEFAULT_MODEL, isProvider, PROVIDERS, resolveModel } from "../../src/config";

describe("resolveModel", () => {
  test("usa el modelo por defecto cuando el usuario no tiene modelo", () => {
    expect(resolveModel("openai", null)).toBe(DEFAULT_MODEL.openai);
  });

  test("usa el modelo por defecto cuando el modelo está vacío o solo tiene espacios", () => {
    expect(resolveModel("groq", "")).toBe(DEFAULT_MODEL.groq);
    expect(resolveModel("groq", "   ")).toBe(DEFAULT_MODEL.groq);
  });

  test("respeta el modelo elegido por el usuario", () => {
    expect(resolveModel("openai", "gpt-5")).toBe("gpt-5");
  });

  test("recorta los espacios del modelo elegido", () => {
    expect(resolveModel("openai", "  gpt-5  ")).toBe("gpt-5");
  });

  test("cubre todos los proveedores soportados", () => {
    for (const provider of PROVIDERS) {
      expect(resolveModel(provider, null)).toBe(DEFAULT_MODEL[provider]);
    }
  });
});

describe("isProvider", () => {
  test("acepta los proveedores soportados", () => {
    for (const provider of PROVIDERS) {
      expect(isProvider(provider)).toBe(true);
    }
  });

  test("rechaza valores desconocidos", () => {
    expect(isProvider("microsoft")).toBe(false);
    expect(isProvider("")).toBe(false);
  });
});
