import { describe, expect, test } from "bun:test";

import { DatabaseService } from "../../src/db/database";
import { SpreadsheetRepository } from "../../src/repository/spreadsheet.repository";
import type { SpreadsheetData } from "../../src/spreadsheet/types";

function sample(fileName = "ventas.xlsx"): SpreadsheetData {
  return {
    fileName,
    totalRows: 1,
    sheets: [
      {
        name: "Ventas",
        columns: ["Producto", "Precio"],
        rows: [{ Producto: "Uno", Precio: 10 }],
      },
    ],
  };
}

describe("SpreadsheetRepository", () => {
  test("guarda la última planilla del usuario y la recupera", () => {
    const repository = new SpreadsheetRepository(new DatabaseService(":memory:"));

    repository.save("7", sample());

    expect(repository.get("7")).toEqual(sample());
    expect(repository.get("8")).toBeNull();
  });

  test("reemplaza la planilla anterior del mismo usuario", () => {
    const repository = new SpreadsheetRepository(new DatabaseService(":memory:"));

    repository.save("7", sample("vieja.xlsx"));
    repository.save("7", sample("nueva.xlsx"));

    expect(repository.get("7")?.fileName).toBe("nueva.xlsx");
  });

  test("devuelve null si el JSON guardado no es válido", () => {
    const db = new DatabaseService(":memory:");
    const repository = new SpreadsheetRepository(db);

    db.getRawDb().run("INSERT INTO spreadsheets (user_id, file_name, data) VALUES (?, ?, ?)", [
      "7",
      "rota.xlsx",
      "{no-es-json",
    ]);

    expect(repository.get("7")).toBeNull();
  });

  test("delete elimina solo la planilla del usuario indicado", () => {
    const repository = new SpreadsheetRepository(new DatabaseService(":memory:"));

    repository.save("7", sample());
    repository.save("8", sample());

    repository.delete("7");

    expect(repository.get("7")).toBeNull();
    expect(repository.get("8")).not.toBeNull();
  });
});
