import { describe, expect, test } from "bun:test";
import * as XLSX from "xlsx";

import { parseSpreadsheet, SpreadsheetError } from "../../src/spreadsheet/parser";

const LIMITS = { maxRows: 100, maxSheets: 5 };

function xlsxBuffer(sheets: Record<string, unknown[][]>, bookType: "xlsx" | "xls" = "xlsx") {
  const workbook = XLSX.utils.book_new();

  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
  }

  return new Uint8Array(XLSX.write(workbook, { type: "array", bookType }) as ArrayBuffer);
}

function csvBuffer(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("parseSpreadsheet", () => {
  test("lee hojas, filas y columnas de un xlsx", () => {
    const buffer = xlsxBuffer({
      Ventas: [
        ["Producto", "Precio", "Fecha"],
        ["Uno", 10, new Date("2026-01-01T00:00:00Z")],
        ["Dos", 25.5, null],
      ],
      Vacía: [],
    });

    const data = parseSpreadsheet(buffer, "ventas.xlsx", LIMITS);

    expect(data.fileName).toBe("ventas.xlsx");
    expect(data.sheets).toHaveLength(2);
    expect(data.totalRows).toBe(2);

    const ventas = data.sheets[0];

    expect(ventas?.name).toBe("Ventas");
    expect(ventas?.columns).toEqual(["Producto", "Precio", "Fecha"]);
    expect(ventas?.rows).toEqual([
      { Producto: "Uno", Precio: 10, Fecha: "2026-01-01T00:00:00.000Z" },
      { Producto: "Dos", Precio: 25.5, Fecha: null },
    ]);

    expect(data.sheets[1]).toEqual({ name: "Vacía", columns: [], rows: [] });
  });

  test("completa encabezados vacíos y desambigua los repetidos", () => {
    const buffer = xlsxBuffer({
      Datos: [
        ["Nombre", "", "Nombre", "Nombre"],
        ["Ana", "x", "a", "b"],
      ],
    });

    const data = parseSpreadsheet(buffer, "datos.xlsx", LIMITS);

    expect(data.sheets[0]?.columns).toEqual(["Nombre", "Columna 2", "Nombre_2", "Nombre_3"]);
    expect(data.sheets[0]?.rows[0]).toEqual({
      Nombre: "Ana",
      "Columna 2": "x",
      Nombre_2: "a",
      Nombre_3: "b",
    });
  });

  test("lee un csv separado por comas", () => {
    const data = parseSpreadsheet(
      csvBuffer("nombre,edad\nAna,30\nLuis,40\n"),
      "personas.csv",
      LIMITS,
    );

    expect(data.sheets).toHaveLength(1);
    expect(data.sheets[0]?.columns).toEqual(["nombre", "edad"]);
    expect(data.sheets[0]?.rows).toEqual([
      { nombre: "Ana", edad: "30" },
      { nombre: "Luis", edad: "40" },
    ]);
    expect(data.totalRows).toBe(2);
  });

  test("rechaza formatos no soportados", () => {
    expect(() => parseSpreadsheet(csvBuffer("a,b"), "datos.txt", LIMITS)).toThrow(SpreadsheetError);
    expect(() => parseSpreadsheet(csvBuffer("a,b"), "datos.txt", LIMITS)).toThrow(
      "Formato no soportado",
    );
  });

  test("rechaza un archivo vacío o corrupto", () => {
    expect(() => parseSpreadsheet(new Uint8Array(), "vacio.csv", LIMITS)).toThrow("vacío");
    expect(() => parseSpreadsheet(csvBuffer("no es una planilla"), "roto.xlsx", LIMITS)).toThrow(
      SpreadsheetError,
    );
  });

  test("rechaza más hojas que el máximo", () => {
    const sheets = Object.fromEntries(
      Array.from({ length: 6 }, (_, index) => [`Hoja ${index + 1}`, [["a"], [1]]]),
    );

    const buffer = xlsxBuffer(sheets);

    expect(() => parseSpreadsheet(buffer, "muchas.xlsx", LIMITS)).toThrow("máximo permitido es 5");
  });

  test("rechaza más filas que el máximo", () => {
    const rows = [["numero"], ...Array.from({ length: 101 }, (_, index) => [index + 1])];
    const buffer = xlsxBuffer({ Datos: rows });

    expect(() => parseSpreadsheet(buffer, "larga.xlsx", LIMITS)).toThrow("máximo permitido es 100");
  });

  test("rechaza una planilla sin datos", () => {
    const buffer = xlsxBuffer({ Vacía: [] });

    expect(() => parseSpreadsheet(buffer, "vacia.xlsx", LIMITS)).toThrow("no tiene datos");
  });
});
