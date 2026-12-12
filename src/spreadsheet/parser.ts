import * as XLSX from "xlsx";

import {
  type SpreadsheetCell,
  type SpreadsheetData,
  type SpreadsheetRow,
  type SpreadsheetSheet,
  spreadsheetCellSchema,
  spreadsheetCellsSchema,
} from "./types";

const SUPPORTED_EXTENSIONS = [".xlsx", ".xls", ".csv"] as const;

export type SpreadsheetLimits = {
  maxRows: number;
  maxSheets: number;
};

export class SpreadsheetError extends Error {
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = "SpreadsheetError";
  }
}

export function fileExtension(fileName: string): string {
  const index = fileName.lastIndexOf(".");
  return index === -1 ? "" : fileName.slice(index).toLowerCase();
}

export function isSupportedSpreadsheetFile(fileName: string): boolean {
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(fileExtension(fileName));
}

export function supportedExtensionsLabel(): string {
  return SUPPORTED_EXTENSIONS.join(", ");
}

function normalizeCell(value: unknown): SpreadsheetCell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  return String(value);
}

function isBlankRow(row: unknown[]): boolean {
  return row.every((value) => value === null || value === undefined || String(value).trim() === "");
}

// Los encabezados vacíos o repetidos romperían el objeto de cada fila, así que
// se completan con un nombre estable y un sufijo.
function normalizeHeaders(headerRow: unknown[], width: number): string[] {
  const seen = new Map<string, number>();
  const columns: string[] = [];

  for (let index = 0; index < width; index++) {
    const raw = headerRow[index];
    const base =
      raw === null || raw === undefined || String(raw).trim() === ""
        ? `Columna ${index + 1}`
        : String(raw).trim();
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    columns.push(count === 1 ? base : `${base}_${count}`);
  }

  return columns;
}

function parseSheet(name: string, sheet: XLSX.WorkSheet): SpreadsheetSheet {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: false,
  });

  if (matrix.length === 0) return { name, columns: [], rows: [] };

  const headerRow = matrix[0] ?? [];
  const dataRows = matrix.slice(1).filter((row) => !isBlankRow(row));
  const width = Math.max(headerRow.length, ...dataRows.map((row) => row.length));
  const columns = normalizeHeaders(headerRow, width);
  const rows: SpreadsheetRow[] = [];

  dataRows.forEach((row, rowIndex) => {
    const padded = Array.from({ length: width }, (_, index) => normalizeCell(row[index]));
    const parsedRow = spreadsheetCellsSchema.safeParse(padded);

    if (!parsedRow.success) {
      throw new SpreadsheetError(
        `La hoja "${name}" tiene una fila inválida en la posición ${rowIndex + 2}. Revisá que las celdas no estén dañadas.`,
      );
    }

    // Volvemos a validar cada celda para que el objeto final no dependa del
    // orden ni del largo original de la fila.
    const cells = padded.map((cell) => spreadsheetCellSchema.parse(cell));
    const object: SpreadsheetRow = {};
    columns.forEach((column, index) => {
      object[column] = cells[index] ?? null;
    });
    rows.push(object);
  });

  return { name, columns, rows };
}

export function parseSpreadsheet(
  buffer: Uint8Array,
  fileName: string,
  limits: SpreadsheetLimits,
): SpreadsheetData {
  if (!isSupportedSpreadsheetFile(fileName)) {
    throw new SpreadsheetError(
      `Formato no soportado. Mandá un archivo ${supportedExtensionsLabel()}.`,
    );
  }

  if (buffer.byteLength === 0) {
    throw new SpreadsheetError("El archivo está vacío. Mandá una planilla con datos.");
  }

  let workbook: XLSX.WorkBook;

  try {
    workbook =
      fileExtension(fileName) === ".csv"
        ? XLSX.read(new TextDecoder().decode(buffer), {
            type: "string",
            cellDates: true,
            raw: true,
          })
        : XLSX.read(buffer, { type: "array", cellDates: true, raw: true });
  } catch {
    throw new SpreadsheetError(
      "No pude leer el archivo. Puede estar corrupto o no ser una planilla válida.",
    );
  }

  if (workbook.SheetNames.length === 0) {
    throw new SpreadsheetError("La planilla no tiene hojas con datos.");
  }

  if (workbook.SheetNames.length > limits.maxSheets) {
    throw new SpreadsheetError(
      `La planilla tiene ${workbook.SheetNames.length} hojas y el máximo permitido es ${limits.maxSheets}.`,
    );
  }

  const sheets = workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    if (!sheet) throw new SpreadsheetError(`No pude leer la hoja "${name}".`);
    return parseSheet(name, sheet);
  });

  if (sheets.length === 0) {
    throw new SpreadsheetError("La planilla no tiene datos para cargar.");
  }

  const totalRows = sheets.reduce((total, sheet) => total + sheet.rows.length, 0);

  if (totalRows === 0) {
    throw new SpreadsheetError("La planilla no tiene datos para cargar.");
  }

  if (totalRows > limits.maxRows) {
    throw new SpreadsheetError(
      `La planilla tiene ${totalRows} filas y el máximo permitido es ${limits.maxRows}.`,
    );
  }

  return { fileName, sheets, totalRows };
}
