import "dotenv/config";

import { DatabaseService } from "../src/db/database";
import { CryptoService } from "../src/services/crypto.service";
import { rotateMasterKeys } from "../src/services/master-key-rotation.service";

function required(name: string): string {
  const value = process.env[name];

  if (!value) {
    console.error(`Falta la variable ${name}.`);
    process.exit(1);
  }

  return value;
}

const dbPath = process.env.DB_PATH ?? "stoqra.db";

if (!(await Bun.file(dbPath).exists())) {
  console.error(`No existe la base de datos en ${dbPath}.`);
  process.exit(1);
}

const oldKey = required("OLD_MASTER_KEY");
const newKey = required("NEW_MASTER_KEY");

if (oldKey === newKey) {
  console.error("OLD_MASTER_KEY y NEW_MASTER_KEY son iguales; no hay nada que rotar.");
  process.exit(1);
}

let db: DatabaseService | null = null;

try {
  db = new DatabaseService(dbPath);

  const count = rotateMasterKeys(db, new CryptoService(oldKey), new CryptoService(newKey));

  console.log(`Rotated ${count} API key(s) in ${dbPath}.`);
} catch (error) {
  console.error(
    `No se pudieron rotar las keys: ${error instanceof Error ? error.message : "error desconocido"}`,
  );
  process.exitCode = 1;
} finally {
  db?.getRawDb().close();
}
