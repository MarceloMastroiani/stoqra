import type { SpreadsheetRepository } from "../repository/spreadsheet.repository";
import {
  isSupportedSpreadsheetFile,
  parseSpreadsheet,
  SpreadsheetError,
  type SpreadsheetLimits,
  supportedExtensionsLabel,
} from "../spreadsheet/parser";
import type { SpreadsheetData, SpreadsheetSheet } from "../spreadsheet/types";

const TELEGRAM_MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
const SUMMARY_COLUMNS_LIMIT = 12;

export type SpreadsheetServiceOptions = SpreadsheetLimits & {
  botToken: string;
  maxBytes?: number;
  fetch?: typeof fetch;
  apiBase?: string;
  timeoutMs?: number;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function describeSheet(sheet: SpreadsheetSheet): string {
  const columns =
    sheet.columns.length > SUMMARY_COLUMNS_LIMIT
      ? `${sheet.columns.slice(0, SUMMARY_COLUMNS_LIMIT).join(", ")}…`
      : sheet.columns.join(", ");

  return `• Hoja "${sheet.name}": ${sheet.rows.length} filas, ${sheet.columns.length} columnas\n  Columnas: ${columns}`;
}

export class SpreadsheetService {
  private readonly fetchImpl: typeof fetch;
  private readonly maxBytes: number;
  private readonly apiBase: string;
  private readonly timeoutMs: number;

  constructor(
    private readonly repository: SpreadsheetRepository,
    private readonly options: SpreadsheetServiceOptions,
  ) {
    this.fetchImpl = options.fetch ?? fetch;
    this.maxBytes = options.maxBytes ?? TELEGRAM_MAX_DOCUMENT_BYTES;
    this.apiBase = options.apiBase ?? "https://api.telegram.org";
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  assertSupported(fileName: string, fileSize: number | undefined): void {
    if (!isSupportedSpreadsheetFile(fileName)) {
      throw new SpreadsheetError(
        `Formato no soportado. Mandá un archivo ${supportedExtensionsLabel()}.`,
      );
    }

    if (fileSize !== undefined && fileSize > this.maxBytes) {
      throw new SpreadsheetError(
        `El archivo pesa ${formatBytes(fileSize)} y el máximo es ${formatBytes(this.maxBytes)}.`,
      );
    }
  }

  async download(filePath: string): Promise<Uint8Array> {
    let response: Response;

    try {
      response = await this.fetchImpl(
        `${this.apiBase}/file/bot${this.options.botToken}/${filePath}`,
        {
          method: "GET",
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
    } catch {
      throw new SpreadsheetError(
        "No pude descargar el archivo desde Telegram. Intentá de nuevo en un rato.",
      );
    }

    if (!response.ok) {
      throw new SpreadsheetError(
        "No pude descargar el archivo desde Telegram. Intentá de nuevo en un rato.",
      );
    }

    const buffer = new Uint8Array(await response.arrayBuffer());

    if (buffer.byteLength > this.maxBytes) {
      throw new SpreadsheetError(
        `El archivo pesa ${formatBytes(buffer.byteLength)} y el máximo es ${formatBytes(this.maxBytes)}.`,
      );
    }

    return buffer;
  }

  ingest(userId: string, fileName: string, buffer: Uint8Array): SpreadsheetData {
    if (buffer.byteLength > this.maxBytes) {
      throw new SpreadsheetError(
        `El archivo pesa ${formatBytes(buffer.byteLength)} y el máximo es ${formatBytes(this.maxBytes)}.`,
      );
    }

    const data = parseSpreadsheet(buffer, fileName, {
      maxRows: this.options.maxRows,
      maxSheets: this.options.maxSheets,
    });

    this.repository.save(userId, data);

    return data;
  }

  summary(data: SpreadsheetData): string {
    const sheetLines = data.sheets.map(describeSheet).join("\n");
    const sheetLabel = data.sheets.length === 1 ? "1 hoja" : `${data.sheets.length} hojas`;

    return [
      `✅ Planilla cargada: ${data.fileName}`,
      "",
      sheetLines,
      "",
      `Total: ${data.totalRows} filas en ${sheetLabel}.`,
      "Ya podés preguntarme sobre estos datos: buscar, filtrar, resumir o revisar celdas faltantes.",
    ].join("\n");
  }
}
