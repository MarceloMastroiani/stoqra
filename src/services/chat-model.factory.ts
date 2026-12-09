import { ChatOpenRouter } from "@langchain/openrouter";

import {
  DEFAULT_MAX_TOKENS,
  DEFAULT_TEMPERATURE,
  PROVIDER_BASE_URLS,
  type Provider,
  resolveModel,
} from "../config";

type ChatModelInput = {
  provider: Provider;
  model: string | null;
  apiKey: string;
};

export class ChatModelFactory {
  create({ provider, model, apiKey }: ChatModelInput): ChatOpenRouter {
    const isOpenRouter = provider === "openrouter";

    return new ChatOpenRouter({
      model: resolveModel(provider, model),
      apiKey,
      baseURL: PROVIDER_BASE_URLS[provider],
      temperature: DEFAULT_TEMPERATURE,
      maxTokens: DEFAULT_MAX_TOKENS,
      // ChatOpenRouter agrega headers de atribución propios. Solo tienen
      // sentido contra OpenRouter; con "" el cliente no los envía.
      siteName: isOpenRouter ? "Stoqra" : "",
      siteUrl: isOpenRouter ? "https://github.com/MarceloMastroiani/stoqra" : "",
    });
  }
}
