import { createAgent } from "langchain";
import { isProvider, type Provider } from "../config";
import { SYSTEM_PROMPT } from "../config/system-prompt";
import type { BunSqliteSaver } from "../db/checkpointer";
import type { UserRecord } from "../db/database";
import type { SpreadsheetRepository } from "../repository/spreadsheet.repository";
import { createSpreadsheetTools } from "../tools/spreadsheet.tools";
import { logger } from "../utils/logger";
import { extractText } from "../utils/text";
import {
  agentErrorMessage,
  classifyAgentError,
  errorStackFrames,
  extractHttpStatus,
} from "./agent-error";
import type { ChatModelFactory } from "./chat-model.factory";
import type { CryptoService } from "./crypto.service";
import { createHistoryLimitMiddleware } from "./history-limit.middleware";
import type { UserService } from "./user.service";

type Agent = ReturnType<typeof createAgent>;

export class AgentService {
  // Caché de agentes por usuario. Las credenciales vienen de la base de datos,
  // por lo que sobreviven reinicios del servidor.
  private readonly agents = new Map<string, Agent>();

  constructor(
    private readonly userService: UserService,
    private readonly cryptoService: CryptoService,
    private readonly checkpointer: BunSqliteSaver,
    private readonly chatModelFactory: ChatModelFactory,
    private readonly spreadsheetRepository: SpreadsheetRepository,
    private readonly historyMaxMessages = 20,
  ) {}

  async getResponse(message: string, sessionId: string, userId: string): Promise<string> {
    let provider: string | undefined;

    try {
      const user = await this.userService.getUser(userId);

      if (!user) {
        return "⚠️ Todavía no configuraste tu API key. Usá /setapikey para agregarla.";
      }

      provider = user.provider;

      if (!isProvider(user.provider)) {
        return `El proveedor "${user.provider}" no está soportado. Volvé a configurarlo con /setapikey.`;
      }

      const agent = this.getOrCreateAgent(userId, user, user.provider);

      const config = {
        configurable: {
          thread_id: sessionId,
        },
      };

      const result = await agent.invoke(
        {
          messages: [
            {
              role: "user",
              content: message,
            },
          ],
        },
        config,
      );

      const lastMessage = result.messages[result.messages.length - 1];
      const text = lastMessage && "content" in lastMessage ? extractText(lastMessage.content) : "";

      if (text.trim()) return text;

      return "El agente no devolvió una respuesta.";
    } catch (error) {
      const errorType = classifyAgentError(error);

      logger.error(
        {
          errorType,
          errorName: error instanceof Error ? error.name : typeof error,
          status: extractHttpStatus(error),
          stack: errorStackFrames(error),
          userId,
          provider,
        },
        "agent request failed",
      );

      return agentErrorMessage(errorType);
    }
  }

  // Se llama después de guardar una API key nueva para no usar la vieja.
  invalidateUser(userId: string): void {
    this.agents.delete(userId);
  }

  // Borra la memoria persistida de una conversación sin tocar la API key.
  async resetThread(sessionId: string): Promise<void> {
    await this.checkpointer.deleteThread(sessionId);
  }

  private getOrCreateAgent(userId: string, user: UserRecord, provider: Provider): Agent {
    const cached = this.agents.get(userId);

    if (cached) return cached;

    const agent = this.buildAgent(user, provider);
    this.agents.set(userId, agent);

    return agent;
  }

  private buildAgent(user: UserRecord, provider: Provider): Agent {
    const apiKey = this.cryptoService.decrypt(user.api_key_encrypted);

    const model = this.chatModelFactory.create({
      provider,
      model: user.model,
      apiKey,
    });

    const tools = createSpreadsheetTools({
      repository: this.spreadsheetRepository,
      userId: user.user_id,
    });

    return createAgent({
      model,
      tools,
      checkpointer: this.checkpointer,
      systemPrompt: SYSTEM_PROMPT,
      middleware: [createHistoryLimitMiddleware(this.historyMaxMessages)],
    });
  }
}
