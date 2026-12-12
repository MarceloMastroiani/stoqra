import type { BunSqliteSaver } from "../db/checkpointer";
import type { AgentService } from "./agent.service";
import type { UserService } from "./user.service";

// Borra todo lo que el bot guarda de una persona: el agente en memoria, las
// conversaciones persistidas y, al final, la fila con la API key cifrada.
export class UserDataService {
  constructor(
    private readonly userService: UserService,
    private readonly agentService: AgentService,
    private readonly checkpointer: BunSqliteSaver,
  ) {}

  async deleteUserData(userId: string): Promise<void> {
    this.agentService.invalidateUser(userId);
    await this.checkpointer.deleteUserThreads(userId);
    await this.userService.deleteUser(userId);
  }
}
