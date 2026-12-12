import { z } from "zod";

export const spreadsheetCellSchema = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

export type SpreadsheetCell = z.infer<typeof spreadsheetCellSchema>;

export const spreadsheetCellsSchema = z.array(spreadsheetCellSchema);

export const spreadsheetRowSchema = z.record(z.string(), spreadsheetCellSchema);

export type SpreadsheetRow = z.infer<typeof spreadsheetRowSchema>;

export const spreadsheetSheetSchema = z.object({
  name: z.string().min(1),
  columns: z.array(z.string().min(1)),
  rows: z.array(spreadsheetRowSchema),
});

export type SpreadsheetSheet = z.infer<typeof spreadsheetSheetSchema>;

export const spreadsheetDataSchema = z.object({
  fileName: z.string().min(1),
  sheets: z.array(spreadsheetSheetSchema).min(1),
  totalRows: z.number().int().nonnegative(),
});

export type SpreadsheetData = z.infer<typeof spreadsheetDataSchema>;
