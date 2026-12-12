import { describe, expect, test } from "bun:test";

import type { BunSqliteSaver } from "../../src/db/checkpointer";
import type { AgentService } from "../../src/services/agent.service";
import type { UserService } from "../../src/services/user.service";
import { UserDataService } from "../../src/services/user-data.service";

describe("UserDataService", () => {
  test("invalida el agente, borra los threads y elimina la fila del usuario", async () => {
    const operations: string[] = [];

    const userService = {
      deleteUser: async (userId: string) => {
        operations.push(`user:${userId}`);
      },
    } as unknown as UserService;
    const agentService = {
      invalidateUser: (userId: string) => {
        operations.push(`agent:${userId}`);
      },
    } as unknown as AgentService;
    const checkpointer = {
      deleteUserThreads: async (userId: string) => {
        operations.push(`threads:${userId}`);
        return [`${userId}-1`];
      },
    } as unknown as BunSqliteSaver;

    const service = new UserDataService(userService, agentService, checkpointer);

    await service.deleteUserData("7");

    expect(operations).toEqual(["agent:7", "threads:7", "user:7"]);
  });
});
