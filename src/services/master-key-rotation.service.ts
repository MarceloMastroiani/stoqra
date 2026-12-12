import type { DatabaseService } from "../db/database";
import type { CryptoService } from "./crypto.service";

type EncryptedRow = {
  user_id: string;
  api_key_encrypted: string;
};

// Re-cifra todas las API keys con la clave nueva en una única transacción: si
// una fila falla, no queda una base mezclada con dos claves.
export function rotateMasterKeys(
  db: DatabaseService,
  oldCrypto: CryptoService,
  newCrypto: CryptoService,
): number {
  const rows = db
    .getRawDb()
    .query<EncryptedRow, []>("SELECT user_id, api_key_encrypted FROM users")
    .all();

  const update = db
    .getRawDb()
    .prepare(
      "UPDATE users SET api_key_encrypted = ?, updated_at = datetime('now') WHERE user_id = ?",
    );

  const rotate = db.getRawDb().transaction((items: EncryptedRow[]) => {
    for (const row of items) {
      const apiKey = oldCrypto.decrypt(row.api_key_encrypted);
      update.run(newCrypto.encrypt(apiKey), row.user_id);
    }
  });

  rotate(rows);

  return rows.length;
}
