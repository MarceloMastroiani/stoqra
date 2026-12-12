import { describe, expect, test } from "bun:test";

import type { SpreadsheetRepository } from "../../src/repository/spreadsheet.repository";
import type { SpreadsheetData } from "../../src/spreadsheet/types";
import { createSpreadsheetTools } from "../../src/tools/spreadsheet.tools";

const DATA: SpreadsheetData = {
  fileName: "ventas.xlsx",
  totalRows: 3,
  sheets: [
    {
      name: "Ventas",
      columns: ["Producto", "Precio", "Stock"],
      rows: [
        { Producto: "Uno", Precio: 10, Stock: "5" },
        { Producto: "Dos", Precio: 25.5, Stock: null },
        { Producto: "Tres", Precio: 5, Stock: 7 },
      ],
    },
    {
      name: "Clientes",
      columns: ["Nombre", "Ciudad"],
      rows: [{ Nombre: "Ana", Ciudad: "Rosario" }],
    },
  ],
};

type AnyTool = {
  name: string;
  invoke: (input: Record<string, unknown>) => Promise<unknown>;
};

function toolsFor(data: SpreadsheetData | null = DATA, userId = "7") {
  const repository = {
    get: (id: string) => (id === userId ? data : null),
  } as unknown as SpreadsheetRepository;

  const tools = createSpreadsheetTools({ repository, userId });
  const map = new Map<string, AnyTool>(
    tools.map((tool) => [tool.name, tool as unknown as AnyTool]),
  );

  const call = async (name: string, input: Record<string, unknown> = {}) => {
    const tool = map.get(name);
    if (!tool) throw new Error(`No existe la tool ${name}`);
    return JSON.parse((await tool.invoke(input)) as string);
  };

  return { call, names: [...map.keys()] };
}

describe("createSpreadsheetTools", () => {
  test("registra las tools esperadas", () => {
    const { names } = toolsFor();

    expect(names).toEqual([
      "list_sheets",
      "search_rows",
      "filter_rows",
      "summarize_column",
      "find_missing_values",
    ]);
  });

  test("list_sheets devuelve hojas, filas y columnas", async () => {
    const { call } = toolsFor();

    const result = await call("list_sheets");

    expect(result.fileName).toBe("ventas.xlsx");
    expect(result.totalRows).toBe(3);
    expect(result.sheets).toEqual([
      { name: "Ventas", rows: 3, columns: ["Producto", "Precio", "Stock"] },
      { name: "Clientes", rows: 1, columns: ["Nombre", "Ciudad"] },
    ]);
  });

  test("search_rows busca en todas las hojas sin distinguir mayúsculas", async () => {
    const { call } = toolsFor();

    const result = await call("search_rows", { query: "ana" });

    expect(result.returned).toBe(1);
    expect(result.matches[0]).toEqual({
      sheet: "Clientes",
      row: 2,
      values: { Nombre: "Ana", Ciudad: "Rosario" },
    });
  });

  test("search_rows respeta la hoja y el límite", async () => {
    const { call } = toolsFor();

    const result = await call("search_rows", { query: "o", sheet: "ventas", limit: 1 });

    expect(result.returned).toBe(1);
    expect(result.limit).toBe(1);
    expect(result.matches[0].sheet).toBe("Ventas");
  });

  test("filter_rows compara números y textos", async () => {
    const { call } = toolsFor();

    const greater = await call("filter_rows", {
      sheet: "Ventas",
      column: "Precio",
      operator: "gt",
      value: "10",
    });

    expect(
      greater.matches.map((match: { values: { Producto: string } }) => match.values.Producto),
    ).toEqual(["Dos"]);

    const equals = await call("filter_rows", {
      column: "Producto",
      operator: "equals",
      value: "uno",
    });

    expect(equals.matches[0].values.Precio).toBe(10);
  });

  test("filter_rows avisa si la columna no existe", async () => {
    const { call } = toolsFor();

    const result = await call("filter_rows", {
      sheet: "Ventas",
      column: "Inexistente",
      operator: "contains",
      value: "x",
    });

    expect(result.error).toContain('no tiene la columna "Inexistente"');
    expect(result.error).toContain("Producto, Precio, Stock");
  });

  test("summarize_column calcula estadísticas y valores frecuentes", async () => {
    const { call } = toolsFor();

    const result = await call("summarize_column", { sheet: "Ventas", column: "Precio" });

    expect(result.rows).toBe(3);
    expect(result.empty).toBe(0);
    expect(result.distinct).toBe(3);
    expect(result.numeric).toEqual({ count: 3, sum: 40.5, average: 13.5, min: 5, max: 25.5 });
    expect(result.topValues).toHaveLength(3);
  });

  test("find_missing_values detecta celdas vacías", async () => {
    const { call } = toolsFor();

    const result = await call("find_missing_values", { sheet: "Ventas", column: "Stock" });

    expect(result.rowsWithMissing).toBe(1);
    expect(result.rows[0]).toEqual({
      row: 3,
      values: { Producto: "Dos", Precio: 25.5, Stock: null },
    });
  });

  test("responde un error claro si no hay planilla cargada", async () => {
    const { call } = toolsFor(null);

    for (const name of ["list_sheets", "search_rows", "filter_rows"]) {
      const result = await call(name, {
        query: "x",
        column: "x",
        operator: "equals",
        value: "x",
      });

      expect(result.error).toContain("No hay ninguna planilla cargada");
    }
  });

  test("avisa si la hoja pedida no existe", async () => {
    const { call } = toolsFor();

    const result = await call("search_rows", { query: "x", sheet: "Otra" });

    expect(result.error).toContain('No existe una hoja llamada "Otra"');
  });
});
