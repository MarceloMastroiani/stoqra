import { beforeEach, describe, expect, test } from "bun:test";

import { DatabaseService } from "../../src/db/database";
import { UserRepository } from "../../src/repository/user.repository";
import { UserService } from "../../src/services/user.service";

let service: UserService;

beforeEach(() => {
  const db = new DatabaseService(":memory:");
  service = new UserService(new UserRepository(db));
});

describe("UserService", () => {
  test("crea un usuario y lo devuelve", async () => {
    await service.createUser("42", "openai", "gpt-5-mini", "encrypted-key");

    const user = await service.getUser("42");

    expect(user?.user_id).toBe("42");
    expect(user?.provider).toBe("openai");
    expect(user?.model).toBe("gpt-5-mini");
    expect(user?.api_key_encrypted).toBe("encrypted-key");
  });

  test("devuelve null si el usuario no existe", async () => {
    expect(await service.getUser("inexistente")).toBeNull();
  });

  test("actualiza la configuración de un usuario existente", async () => {
    await service.createUser("42", "openai", "gpt-5-mini", "old-key");
    await service.createUser("42", "openrouter", "deepseek/deepseek-chat", "new-key");

    const user = await service.getUser("42");

    expect(user?.provider).toBe("openrouter");
    expect(user?.model).toBe("deepseek/deepseek-chat");
    expect(user?.api_key_encrypted).toBe("new-key");
  });

  test("borra un usuario y su configuración", async () => {
    await service.createUser("42", "google", "gemini-2.5-flash", "key");

    await service.deleteUser("42");

    expect(await service.getUser("42")).toBeNull();
  });
});
