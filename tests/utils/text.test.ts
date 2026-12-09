import { describe, expect, test } from "bun:test";

import { extractText, splitMessage, TELEGRAM_MAX_MESSAGE_LENGTH } from "../../src/utils/text";

describe("extractText", () => {
  test("devuelve el string tal cual", () => {
    expect(extractText("Hola mundo")).toBe("Hola mundo");
  });

  test("concatena solo los bloques de texto", () => {
    const content = [
      { type: "text", text: "Hola " },
      { type: "tool_use", id: "tool-1", name: "buscar", input: {} },
      { type: "reasoning", text: "no mostrar" },
      { type: "text", text: "mundo" },
    ];

    expect(extractText(content)).toBe("Hola mundo");
  });

  test("acepta strings sueltos dentro del array", () => {
    expect(extractText(["Hola", " ", "mundo"])).toBe("Hola mundo");
  });

  test("devuelve vacío para contenido desconocido", () => {
    expect(extractText(null)).toBe("");
    expect(extractText({ type: "text", text: "suelto" })).toBe("");
    expect(extractText([{ type: "image_url", image_url: { url: "x" } }])).toBe("");
  });
});

describe("splitMessage", () => {
  test("devuelve un solo mensaje si entra en el límite", () => {
    expect(splitMessage("Hola mundo")).toEqual(["Hola mundo"]);
  });

  test("devuelve vacío para texto vacío", () => {
    expect(splitMessage("")).toEqual([]);
  });

  test("deja intacto un texto que mide exactamente el límite", () => {
    const text = "a".repeat(TELEGRAM_MAX_MESSAGE_LENGTH);

    expect(splitMessage(text)).toEqual([text]);
  });

  test("prefiere cortar en un párrafo", () => {
    const first = "a".repeat(3000);
    const second = "b".repeat(3000);

    expect(splitMessage(`${first}\n\n${second}`)).toEqual([first, second]);
  });

  test("corta una palabra larga sin pasarse del límite", () => {
    const text = "x".repeat(9000);
    const chunks = splitMessage(text);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= TELEGRAM_MAX_MESSAGE_LENGTH)).toBe(true);
    expect(chunks.join("")).toBe(text);
  });

  test("no parte un par surrogate (emoji)", () => {
    const text = `${"a".repeat(4095)}😀b`;
    const chunks = splitMessage(text);

    expect(chunks.join("")).toBe(text);
    expect(chunks.length).toBeGreaterThan(1);

    const lastCode = chunks[0]?.charCodeAt((chunks[0]?.length ?? 0) - 1) ?? 0;
    expect(lastCode >= 0xd800 && lastCode <= 0xdbff).toBe(false);
  });

  test("conserva todo el contenido en textos largos con espacios", () => {
    const text = "palabra ".repeat(1200);
    const chunks = splitMessage(text);
    const normalized = (value: string) => value.replace(/\s+/g, " ").trim();

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= TELEGRAM_MAX_MESSAGE_LENGTH)).toBe(true);
    expect(normalized(chunks.join(" "))).toBe(normalized(text));
  });
});
