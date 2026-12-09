import { describe, expect, test } from "bun:test";

import { DEFAULT_MODEL, PROVIDER_BASE_URLS, PROVIDERS } from "../../src/config";
import { ChatModelFactory } from "../../src/services/chat-model.factory";

const factory = new ChatModelFactory();

describe("ChatModelFactory", () => {
  test("usa el modelo por defecto cuando el usuario no tiene modelo", () => {
    const model = factory.create({ provider: "openai", model: null, apiKey: "test-key" });

    expect(model.model).toBe(DEFAULT_MODEL.openai);
    expect(model.baseURL).toBe(PROVIDER_BASE_URLS.openai);
  });

  test("respeta el modelo elegido por el usuario", () => {
    const model = factory.create({ provider: "openai", model: "gpt-5", apiKey: "test-key" });

    expect(model.model).toBe("gpt-5");
  });

  test("configura el baseURL de cada proveedor", () => {
    for (const provider of PROVIDERS) {
      const model = factory.create({ provider, model: null, apiKey: "test-key" });

      expect(model.model).toBe(DEFAULT_MODEL[provider]);
      expect(model.baseURL).toBe(PROVIDER_BASE_URLS[provider]);
    }
  });

  test("solo envía headers de atribución a OpenRouter", () => {
    const openrouter = factory.create({
      provider: "openrouter",
      model: null,
      apiKey: "test-key",
    });
    const openai = factory.create({ provider: "openai", model: null, apiKey: "test-key" });

    expect(openrouter.siteName).toBe("Stoqra");
    expect(openrouter.siteUrl).toContain("github.com/MarceloMastroiani/stoqra");
    expect(openai.siteName).toBe("");
    expect(openai.siteUrl).toBe("");
  });
});
