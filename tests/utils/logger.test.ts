import { describe, expect, test } from "bun:test";

import { createLogger } from "../../src/utils/logger";

function captureDestination() {
  const chunks: string[] = [];

  return {
    destination: {
      write(chunk: string) {
        chunks.push(chunk);
      },
    },
    output: () => chunks.join(""),
  };
}

describe("createLogger", () => {
  test("redacta los campos sensibles", () => {
    const { destination, output } = captureDestination();
    const logger = createLogger({ level: "info", destination });

    logger.info(
      {
        apiKey: "sk-secret",
        nested: { api_key_encrypted: "enc-secret", token: "bot-token" },
        safe: "visible",
      },
      "test",
    );

    const logs = output();

    expect(logs).not.toContain("sk-secret");
    expect(logs).not.toContain("enc-secret");
    expect(logs).not.toContain("bot-token");
    expect(logs).toContain("[REDACTED]");
    expect(logs).toContain("visible");
  });

  test("respeta el nivel configurado", () => {
    const { destination, output } = captureDestination();
    const logger = createLogger({ level: "warn", destination });

    logger.info("no debería aparecer");
    logger.warn("sí debería aparecer");

    const logs = output();

    expect(logs).not.toContain("no debería aparecer");
    expect(logs).toContain("sí debería aparecer");
  });
});
