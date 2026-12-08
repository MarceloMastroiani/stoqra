import { describe, expect, test } from "bun:test";

import { CryptoService } from "../../src/services/crypto.service";

const KEY_A = Buffer.alloc(32, 1).toString("base64");
const KEY_B = Buffer.alloc(32, 2).toString("base64");

describe("CryptoService", () => {
  test("hace round-trip de un texto con unicode", () => {
    const crypto = new CryptoService(KEY_A);
    const plainText = "sk-secreto-ñandú-🔐";

    expect(crypto.decrypt(crypto.encrypt(plainText))).toBe(plainText);
  });

  test("hace round-trip de una cadena vacía", () => {
    const crypto = new CryptoService(KEY_A);

    expect(crypto.decrypt(crypto.encrypt(""))).toBe("");
  });

  test("usa un IV distinto en cada cifrado", () => {
    const crypto = new CryptoService(KEY_A);

    const first = crypto.encrypt("mismo texto");
    const second = crypto.encrypt("mismo texto");

    expect(first).not.toBe(second);
    expect(crypto.decrypt(first)).toBe("mismo texto");
    expect(crypto.decrypt(second)).toBe("mismo texto");
  });

  test("falla si el texto cifrado fue adulterado", () => {
    const crypto = new CryptoService(KEY_A);
    const data = Buffer.from(crypto.encrypt("texto original"), "base64");
    const lastIndex = data.length - 1;

    data[lastIndex] = (data[lastIndex] ?? 0) ^ 0xff;

    expect(() => crypto.decrypt(data.toString("base64"))).toThrow();
  });

  test("falla al descifrar con otra clave", () => {
    const original = new CryptoService(KEY_A);
    const other = new CryptoService(KEY_B);

    expect(() => other.decrypt(original.encrypt("texto"))).toThrow();
  });

  test("rechaza una clave que no decodifica a 32 bytes", () => {
    const shortKey = Buffer.alloc(16, 1).toString("base64");

    expect(() => new CryptoService(shortKey)).toThrow("32 bytes");
  });
});
