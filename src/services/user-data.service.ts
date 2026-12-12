import type { BunSqliteSaver } from "../db/checkpointer";
import type { SpreadsheetRepository } from "../repository/spreadsheet.repository";
import type { AgentService } from "./agent.service";
import type { UserService } from "./user.service";

// Borra todo lo que el bot guarda de una persona: el agente en memoria, las
// conversaciones persistidas, las planillas y, al final, la fila con la API key.
export class UserDataService {
  constructor(
    private readonly userService: UserService,
    private readonly agentService: AgentService,
    private readonly checkpointer: BunSqliteSaver,
    private readonly spreadsheetRepository: SpreadsheetRepository,
  ) {}

  async deleteUserData(userId: string): Promise<void> {
    this.agentService.invalidateUser(userId);
    await this.checkpointer.deleteUserThreads(userId);
    this.spreadsheetRepository.delete(userId);
    await this.userService.deleteUser(userId);
  }
}
