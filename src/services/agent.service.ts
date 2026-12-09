import { ChatOpenRouter } from "@langchain/openrouter";
import { createAgent } from "langchain";
import {
  DEFAULT_MAX_TOKENS,
  DEFAULT_TEMPERATURE,
  isProvider,
  PROVIDER_BASE_URLS,
  type Provider,
  resolveModel,
} from "../config";
import type { BunSqliteSaver } from "../db/checkpointer";
import type { UserRecord } from "../db/database";
import { logger } from "../utils/logger";
import type { CryptoService } from "./crypto.service";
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
  ) {}

  async getResponse(message: string, sessionId: string, userId: string): Promise<string> {
    try {
      const user = await this.userService.getUser(userId);

      if (!user) {
        return "⚠️ Todavía no configuraste tu API key. Usá /setapikey para agregarla.";
      }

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

      if (lastMessage && "content" in lastMessage) {
        return lastMessage.content as string;
      }

      return "El agente no devolvió una respuesta.";
    } catch (error) {
      logger.error({ err: error }, "agent request failed");
      return "No pude procesar tu mensaje. Verificá tu API key con /setapikey.";
    }
  }

  // Se llama después de guardar una API key nueva para no usar la vieja.
  invalidateUser(userId: string): void {
    this.agents.delete(userId);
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
    const baseURL = PROVIDER_BASE_URLS[provider];

    const model = new ChatOpenRouter({
      model: resolveModel(provider, user.model),
      apiKey,
      baseURL,
      temperature: DEFAULT_TEMPERATURE,
      maxTokens: DEFAULT_MAX_TOKENS,
      siteName: "Stoqra",
    });

    return createAgent({
      model,
      tools: [],
      checkpointer: this.checkpointer,
      systemPrompt: "You are a helpful assistant.",
    });
  }
}
