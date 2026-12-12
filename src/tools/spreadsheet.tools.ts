import { tool } from "@langchain/core/tools";
import { z } from "zod";

import type { SpreadsheetRepository } from "../repository/spreadsheet.repository";
import type {
  SpreadsheetCell,
  SpreadsheetData,
  SpreadsheetRow,
  SpreadsheetSheet,
} from "../spreadsheet/types";

const MAX_LIMIT = 20;

type SpreadsheetToolOptions = {
  repository: SpreadsheetRepository;
  userId: string;
};

function noSpreadsheet(): string {
  return JSON.stringify({
    error:
      "No hay ninguna planilla cargada. Pedile a la persona que envíe un archivo .xlsx, .xls o .csv.",
  });
}

function cellText(value: SpreadsheetCell): string {
  return value === null ? "" : String(value);
}

function isEmpty(value: SpreadsheetCell): boolean {
  return value === null || (typeof value === "string" && value.trim() === "");
}

function toNumber(value: SpreadsheetCell): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function findSheet(data: SpreadsheetData, name?: string): SpreadsheetSheet | undefined {
  if (!name) return data.sheets[0];

  const normalized = name.trim().toLowerCase();
  return data.sheets.find((sheet) => sheet.name.toLowerCase() === normalized);
}

function missingSheet(name?: string): string {
  return JSON.stringify({
    error: name
      ? `No existe una hoja llamada "${name}".`
      : "La planilla no tiene hojas disponibles.",
  });
}

function pickRow(row: SpreadsheetRow, columns: string[]): SpreadsheetRow {
  const result: SpreadsheetRow = {};
  for (const column of columns) result[column] = row[column] ?? null;

  return result;
}

function rowNumber(index: number): number {
  return index + 2;
}

export function createSpreadsheetTools({ repository, userId }: SpreadsheetToolOptions) {
  const load = (): SpreadsheetData | null => repository.get(userId);

  return [
    tool(
      async () => {
        const data = load();
        if (!data) return noSpreadsheet();

        return JSON.stringify({
          fileName: data.fileName,
          totalRows: data.totalRows,
          sheets: data.sheets.map((sheet) => ({
            name: sheet.name,
            rows: sheet.rows.length,
            columns: sheet.columns,
          })),
        });
      },
      {
        name: "list_sheets",
        description:
          "Lista las hojas de la planilla cargada, con cantidad de filas y nombres de columnas. Usala primero para saber qué datos hay.",
        schema: z.object({}),
      },
    ),
    tool(
      async ({ query, sheet, limit }) => {
        const data = load();
        if (!data) return noSpreadsheet();

        const sheets = sheet
          ? [findSheet(data, sheet)].filter((value): value is SpreadsheetSheet => Boolean(value))
          : data.sheets;
        if (sheets.length === 0) return missingSheet(sheet);

        const needle = query.toLowerCase();
        const matches: { sheet: string; row: number; values: SpreadsheetRow }[] = [];

        for (const current of sheets) {
          current.rows.forEach((row, index) => {
            if (matches.length >= limit) return;
            const hit = current.columns.some((column) =>
              cellText(row[column] ?? null)
                .toLowerCase()
                .includes(needle),
            );
            if (hit) {
              matches.push({
                sheet: current.name,
                row: rowNumber(index),
                values: pickRow(row, current.columns),
              });
            }
          });
        }

        return JSON.stringify({ query, matches, returned: matches.length, limit });
      },
      {
        name: "search_rows",
        description:
          "Busca un texto en todas las celdas (o en una hoja) y devuelve hasta 20 filas coincidentes. No devuelve la planilla completa.",
        schema: z.object({
          query: z.string().min(1).max(200).describe("Texto a buscar, sin distinguir mayúsculas."),
          sheet: z
            .string()
            .optional()
            .describe("Nombre exacto de la hoja; si se omite, busca en todas."),
          limit: z.number().int().min(1).max(MAX_LIMIT).default(10),
        }),
      },
    ),
    tool(
      async ({ sheet, column, operator, value, limit }) => {
        const data = load();
        if (!data) return noSpreadsheet();

        const selected = findSheet(data, sheet);
        if (!selected) return missingSheet(sheet);

        if (!selected.columns.includes(column)) {
          return JSON.stringify({
            error: `La hoja "${selected.name}" no tiene la columna "${column}". Columnas disponibles: ${selected.columns.join(", ")}.`,
          });
        }

        const needle = value.toLowerCase();
        const needleNumber = Number(value);
        const matches: { row: number; values: SpreadsheetRow }[] = [];

        selected.rows.forEach((row, index) => {
          if (matches.length >= limit) return;

          const cell = row[column] ?? null;
          const text = cellText(cell).toLowerCase();
          const number = toNumber(cell);
          let hit = false;

          switch (operator) {
            case "equals":
              hit =
                text === needle ||
                (number !== null && Number.isFinite(needleNumber) && number === needleNumber);
              break;
            case "contains":
              hit = text.includes(needle);
              break;
            case "gt":
              hit = number !== null && Number.isFinite(needleNumber) && number > needleNumber;
              break;
            case "gte":
              hit = number !== null && Number.isFinite(needleNumber) && number >= needleNumber;
              break;
            case "lt":
              hit = number !== null && Number.isFinite(needleNumber) && number < needleNumber;
              break;
            case "lte":
              hit = number !== null && Number.isFinite(needleNumber) && number <= needleNumber;
              break;
          }

          if (hit)
            matches.push({
              row: rowNumber(index),
              values: pickRow(row, selected.columns),
            });
        });

        return JSON.stringify({
          sheet: selected.name,
          column,
          operator,
          value,
          matches,
          returned: matches.length,
          limit,
        });
      },
      {
        name: "filter_rows",
        description:
          "Filtra filas por una columna y un operador (equals, contains, gt, gte, lt, lte). Devuelve el total de coincidencias y hasta 20 filas. Los operadores numéricos ignoran celdas no numéricas.",
        schema: z.object({
          sheet: z
            .string()
            .optional()
            .describe("Nombre exacto de la hoja; si se omite, usa la primera."),
          column: z.string().min(1).describe("Nombre exacto de la columna."),
          operator: z.enum(["equals", "contains", "gt", "gte", "lt", "lte"]),
          value: z.string().describe("Valor de comparación como texto."),
          limit: z.number().int().min(1).max(MAX_LIMIT).default(10),
        }),
      },
    ),
    tool(
      async ({ sheet, column }) => {
        const data = load();
        if (!data) return noSpreadsheet();

        const selected = findSheet(data, sheet);
        if (!selected) return missingSheet(sheet);

        if (!selected.columns.includes(column)) {
          return JSON.stringify({
            error: `La hoja "${selected.name}" no tiene la columna "${column}". Columnas disponibles: ${selected.columns.join(", ")}.`,
          });
        }

        let empty = 0;
        const numeric: number[] = [];
        const frequencies = new Map<string, number>();

        for (const row of selected.rows) {
          const cell = row[column] ?? null;
          if (isEmpty(cell)) {
            empty++;
            continue;
          }

          const number = toNumber(cell);
          if (number !== null) numeric.push(number);

          const text = cellText(cell);
          frequencies.set(text, (frequencies.get(text) ?? 0) + 1);
        }

        const topValues = [...frequencies.entries()]
          .sort((left, right) => right[1] - left[1])
          .slice(0, 5)
          .map(([value, count]) => ({ value, count }));

        return JSON.stringify({
          sheet: selected.name,
          column,
          rows: selected.rows.length,
          empty,
          nonEmpty: selected.rows.length - empty,
          distinct: frequencies.size,
          numeric:
            numeric.length > 0
              ? {
                  count: numeric.length,
                  sum: numeric.reduce((total, value) => total + value, 0),
                  average: numeric.reduce((total, value) => total + value, 0) / numeric.length,
                  min: Math.min(...numeric),
                  max: Math.max(...numeric),
                }
              : null,
          topValues,
        });
      },
      {
        name: "summarize_column",
        description:
          "Resume una columna: filas, vacías, valores distintos, estadísticas numéricas y valores más frecuentes. No devuelve todas las filas.",
        schema: z.object({
          sheet: z
            .string()
            .optional()
            .describe("Nombre exacto de la hoja; si se omite, usa la primera."),
          column: z.string().min(1).describe("Nombre exacto de la columna."),
        }),
      },
    ),
    tool(
      async ({ sheet, column, limit }) => {
        const data = load();
        if (!data) return noSpreadsheet();

        const selected = findSheet(data, sheet);
        if (!selected) return missingSheet(sheet);

        if (column && !selected.columns.includes(column)) {
          return JSON.stringify({
            error: `La hoja "${selected.name}" no tiene la columna "${column}". Columnas disponibles: ${selected.columns.join(", ")}.`,
          });
        }

        const columns = column ? [column] : selected.columns;
        const rows: { row: number; values: SpreadsheetRow }[] = [];
        let total = 0;

        selected.rows.forEach((row, index) => {
          const missing = columns.filter((name) => isEmpty(row[name] ?? null));
          if (missing.length === 0) return;

          total++;
          if (rows.length < limit) {
            rows.push({
              row: rowNumber(index),
              values: pickRow(row, selected.columns),
            });
          }
        });

        return JSON.stringify({
          sheet: selected.name,
          columns,
          rowsWithMissing: total,
          returned: rows.length,
          limit,
          rows,
        });
      },
      {
        name: "find_missing_values",
        description:
          "Cuenta y muestra hasta 20 filas con celdas vacías. Si se indica una columna, revisa solo esa; si no, cualquier columna.",
        schema: z.object({
          sheet: z
            .string()
            .optional()
            .describe("Nombre exacto de la hoja; si se omite, usa la primera."),
          column: z.string().optional().describe("Columna a revisar; si se omite, revisa todas."),
          limit: z.number().int().min(1).max(MAX_LIMIT).default(10),
        }),
      },
    ),
  ];
}
