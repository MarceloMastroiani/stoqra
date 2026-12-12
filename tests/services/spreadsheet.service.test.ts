import { describe, expect, test } from "bun:test";

import { DatabaseService } from "../../src/db/database";
import { SpreadsheetRepository } from "../../src/repository/spreadsheet.repository";
import { SpreadsheetService } from "../../src/services/spreadsheet.service";
import { SpreadsheetError } from "../../src/spreadsheet/parser";

const LIMITS = { maxRows: 100, maxSheets: 5 };

function service(options: { fetch?: typeof fetch; maxBytes?: number } = {}) {
  const repository = new SpreadsheetRepository(new DatabaseService(":memory:"));
  const instance = new SpreadsheetService(repository, {
    botToken: "123456:TEST-token",
    ...LIMITS,
    maxBytes: options.maxBytes,
    fetch: options.fetch,
    apiBase: "https://telegram.test",
  });

  return { instance, repository };
}

const CSV = new TextEncoder().encode("nombre,edad\nAna,30\nLuis,40\n");

describe("SpreadsheetService", () => {
  test("valida extensión y tamaño antes de descargar", () => {
    const { instance } = service({ maxBytes: 100 });

    expect(() => instance.assertSupported("datos.csv", 10)).not.toThrow();
    expect(() => instance.assertSupported("datos.txt", 10)).toThrow("Formato no soportado");
    expect(() => instance.assertSupported("datos.csv", 101)).toThrow("máximo es 100 B");
  });

  test("descarga el archivo usando el token del bot", async () => {
    const requests: string[] = [];
    const fakeFetch = async (input: string | URL | Request) => {
      requests.push(typeof input === "string" ? input : input.toString());
      return new Response(CSV, { status: 200 });
    };
    const { instance } = service({ fetch: fakeFetch as unknown as typeof fetch });

    const buffer = await instance.download("documents/file_1.csv");

    expect(buffer).toEqual(CSV);
    expect(requests).toEqual([
      "https://telegram.test/file/bot123456:TEST-token/documents/file_1.csv",
    ]);
  });

  test("convierte los errores de descarga en mensajes comprensibles", async () => {
    const fails = async () => {
      throw new Error("network down");
    };
    const { instance } = service({ fetch: fails as unknown as typeof fetch });

    await expect(instance.download("documents/file_1.csv")).rejects.toThrow(SpreadsheetError);
    await expect(instance.download("documents/file_1.csv")).rejects.toThrow(
      "No pude descargar el archivo",
    );
  });

  test("rechaza una descarga más grande que el máximo", async () => {
    const fakeFetch = async () => new Response(CSV, { status: 200 });
    const { instance } = service({
      fetch: fakeFetch as unknown as typeof fetch,
      maxBytes: 4,
    });

    await expect(instance.download("documents/file_1.csv")).rejects.toThrow("máximo es 4 B");
  });

  test("ingesta, guarda por usuario y arma un resumen", () => {
    const { instance, repository } = service();

    const data = instance.ingest("7", "datos.csv", CSV);
    const summary = instance.summary(data);

    expect(repository.get("7")?.fileName).toBe("datos.csv");
    expect(summary).toContain("Planilla cargada: datos.csv");
    expect(summary).toContain('Hoja "Sheet1": 2 filas, 2 columnas');
    expect(summary).toContain("Columnas: nombre, edad");
    expect(summary).toContain("Total: 2 filas en 1 hoja");
  });
});
