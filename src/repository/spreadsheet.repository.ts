import type { DatabaseService } from "../db/database";
import { type SpreadsheetData, spreadsheetDataSchema } from "../spreadsheet/types";

// Se guarda la última planilla de cada usuario como JSON. Con los límites de
// filas y hojas acotados, el tamaño se mantiene predecible y las tools pueden
// cargarla completa en memoria para consultarla.
export class SpreadsheetRepository {
  constructor(private readonly db: DatabaseService) {
    this.db.getRawDb().run(`
      CREATE TABLE IF NOT EXISTS spreadsheets (
        user_id TEXT PRIMARY KEY,
        file_name TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
  }

  save(userId: string, data: SpreadsheetData): void {
    this.db.getRawDb().run(
      `INSERT INTO spreadsheets (user_id, file_name, data)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         file_name = excluded.file_name,
         data = excluded.data,
         updated_at = datetime('now')`,
      [userId, data.fileName, JSON.stringify(data)],
    );
  }

  get(userId: string): SpreadsheetData | null {
    const row = this.db
      .getRawDb()
      .query<{ data: string }, [string]>("SELECT data FROM spreadsheets WHERE user_id = ?")
      .get(userId);

    if (!row) return null;

    try {
      const parsed = spreadsheetDataSchema.safeParse(JSON.parse(row.data));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  delete(userId: string): void {
    this.db.getRawDb().run("DELETE FROM spreadsheets WHERE user_id = ?", [userId]);
  }
}
