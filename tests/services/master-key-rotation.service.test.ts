import { describe, expect, test } from "bun:test";

import { DatabaseService } from "../../src/db/database";
import { CryptoService } from "../../src/services/crypto.service";
import { rotateMasterKeys } from "../../src/services/master-key-rotation.service";

const OLD_KEY = Buffer.alloc(32, 1).toString("base64");
const NEW_KEY = Buffer.alloc(32, 2).toString("base64");

function databaseWith(apiKey: string): DatabaseService {
  const db = new DatabaseService(":memory:");

  db.upsertUser("7", "openai", null, apiKey);

  return db;
}

describe("rotateMasterKeys", () => {
  test("re-cifra las keys con la clave nueva", () => {
    const oldCrypto = new CryptoService(OLD_KEY);
    const newCrypto = new CryptoService(NEW_KEY);
    const db = databaseWith(oldCrypto.encrypt("sk-test-123"));

    const count = rotateMasterKeys(db, oldCrypto, newCrypto);

    expect(count).toBe(1);

    const row = db.getUser("7");

    expect(row).not.toBeNull();
    expect(newCrypto.decrypt(row?.api_key_encrypted ?? "")).toBe("sk-test-123");
    expect(() => oldCrypto.decrypt(row?.api_key_encrypted ?? "")).toThrow();
  });

  test("no hace nada si no hay usuarios", () => {
    const db = new DatabaseService(":memory:");

    expect(rotateMasterKeys(db, new CryptoService(OLD_KEY), new CryptoService(NEW_KEY))).toBe(0);
  });

  test("no modifica nada si una key no se puede descifrar", () => {
    const oldCrypto = new CryptoService(OLD_KEY);
    const newCrypto = new CryptoService(NEW_KEY);
    const db = new DatabaseService(":memory:");

    db.upsertUser("7", "openai", null, oldCrypto.encrypt("sk-buena"));
    db.upsertUser("8", "anthropic", null, newCrypto.encrypt("sk-otra-clave"));

    expect(() => rotateMasterKeys(db, oldCrypto, newCrypto)).toThrow();

    const stillOld = db.getUser("7");

    expect(oldCrypto.decrypt(stillOld?.api_key_encrypted ?? "")).toBe("sk-buena");
  });
});
