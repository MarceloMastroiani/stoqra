import { beforeEach, describe, expect, test } from "bun:test";

import { DatabaseService } from "../../src/db/database";
import { UserRepository } from "../../src/repository/user.repository";

let repository: UserRepository;

beforeEach(() => {
  const db = new DatabaseService(":memory:");
  repository = new UserRepository(db);
});

describe("UserRepository", () => {
  test("crea y lee un usuario", () => {
    repository.upsertUser("42", "openai", "gpt-5-mini", "encrypted-key");

    const user = repository.getUser("42");

    expect(user).not.toBeNull();
    expect(user?.user_id).toBe("42");
    expect(user?.provider).toBe("openai");
    expect(user?.model).toBe("gpt-5-mini");
    expect(user?.api_key_encrypted).toBe("encrypted-key");
  });

  test("devuelve null si el usuario no existe", () => {
    expect(repository.getUser("inexistente")).toBeNull();
  });

  test("reemplaza los datos de un usuario existente", () => {
    repository.upsertUser("42", "openai", "gpt-5-mini", "old-key");
    repository.upsertUser("42", "groq", "llama-3.3-70b-versatile", "new-key");

    const user = repository.getUser("42");

    expect(user?.provider).toBe("groq");
    expect(user?.model).toBe("llama-3.3-70b-versatile");
    expect(user?.api_key_encrypted).toBe("new-key");
  });

  test("borra un usuario", () => {
    repository.upsertUser("42", "deepseek", null, "key");

    repository.deleteUser("42");

    expect(repository.getUser("42")).toBeNull();
  });

  test("borrar un usuario inexistente no falla", () => {
    expect(() => repository.deleteUser("inexistente")).not.toThrow();
  });
});
