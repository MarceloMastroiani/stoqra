import type { Envs } from "./config/envs";
import { BotController } from "./controllers/bot.controller";
import { BunSqliteSaver } from "./db/checkpointer";
import { DatabaseService } from "./db/database";
import { UserRepository } from "./repository/user.repository";
import { AgentService } from "./services/agent.service";
import { ApiKeyValidator } from "./services/api-key-validator";
import { ChatModelFactory } from "./services/chat-model.factory";
import { CryptoService } from "./services/crypto.service";
import { UserService } from "./services/user.service";
import { UserDataService } from "./services/user-data.service";

// Hasta #18 la ruta de la base es fija; después pasa a `envs.dbPath`.
const DEFAULT_DB_PATH = "stoqra.db";

export type Container = {
  agentService: AgentService;
  apiKeyValidator: ApiKeyValidator;
  botController: BotController;
  cryptoService: CryptoService;
  userService: UserService;
  userDataService: UserDataService;
};

export function createContainer(envs: Envs): Container {
  const db = new DatabaseService(DEFAULT_DB_PATH);
  const cryptoService = new CryptoService(envs.masterKey);
  const userRepository = new UserRepository(db);
  const userService = new UserService(userRepository);
  const checkpointer = new BunSqliteSaver(db.getRawDb(), {
    checkpointsKeep: envs.checkpointsKeep,
  });
  const chatModelFactory = new ChatModelFactory();
  const apiKeyValidator = new ApiKeyValidator();
  const agentService = new AgentService(
    userService,
    cryptoService,
    checkpointer,
    chatModelFactory,
    envs.historyMaxMessages,
  );
  const botController = new BotController(agentService);
  const userDataService = new UserDataService(userService, agentService, checkpointer);

  return {
    agentService,
    apiKeyValidator,
    botController,
    cryptoService,
    userService,
    userDataService,
  };
}
