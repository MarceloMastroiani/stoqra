import type { Envs } from "./config/envs";
import { BotController } from "./controllers/bot.controller";
import { BunSqliteSaver } from "./db/checkpointer";
import { DatabaseService } from "./db/database";
import { SpreadsheetRepository } from "./repository/spreadsheet.repository";
import { UserRepository } from "./repository/user.repository";
import { AgentService } from "./services/agent.service";
import { ApiKeyValidator } from "./services/api-key-validator";
import { ChatModelFactory } from "./services/chat-model.factory";
import { CryptoService } from "./services/crypto.service";
import { SpreadsheetService } from "./services/spreadsheet.service";
import { UserService } from "./services/user.service";
import { UserDataService } from "./services/user-data.service";

// La ruta de la base se configura con DB_PATH; en producción apunta al volumen
// persistente (por ejemplo /data/stoqra.db).
export type Container = {
  agentService: AgentService;
  apiKeyValidator: ApiKeyValidator;
  botController: BotController;
  cryptoService: CryptoService;
  spreadsheetRepository: SpreadsheetRepository;
  spreadsheetService: SpreadsheetService;
  userService: UserService;
  userDataService: UserDataService;
};

export function createContainer(envs: Envs): Container {
  const db = new DatabaseService(envs.dbPath);
  const cryptoService = new CryptoService(envs.masterKey);
  const userRepository = new UserRepository(db);
  const userService = new UserService(userRepository);
  const checkpointer = new BunSqliteSaver(db.getRawDb(), {
    checkpointsKeep: envs.checkpointsKeep,
  });
  const chatModelFactory = new ChatModelFactory();
  const apiKeyValidator = new ApiKeyValidator();
  const spreadsheetRepository = new SpreadsheetRepository(db);
  const agentService = new AgentService(
    userService,
    cryptoService,
    checkpointer,
    chatModelFactory,
    spreadsheetRepository,
    envs.historyMaxMessages,
  );
  const spreadsheetService = new SpreadsheetService(spreadsheetRepository, {
    botToken: envs.botToken,
    maxRows: envs.maxSpreadsheetRows,
    maxSheets: envs.maxSpreadsheetSheets,
  });
  const botController = new BotController(agentService, spreadsheetService);
  const userDataService = new UserDataService(
    userService,
    agentService,
    checkpointer,
    spreadsheetRepository,
  );

  return {
    agentService,
    apiKeyValidator,
    botController,
    cryptoService,
    spreadsheetRepository,
    spreadsheetService,
    userService,
    userDataService,
  };
}
