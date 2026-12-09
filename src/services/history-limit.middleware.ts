import type { BaseMessage } from "@langchain/core/messages";
import { RemoveMessage } from "@langchain/core/messages";
import { REMOVE_ALL_MESSAGES } from "@langchain/langgraph";
import { createMiddleware } from "langchain";

export function trimHistory(messages: BaseMessage[], maxMessages: number): BaseMessage[] {
  if (maxMessages <= 0 || messages.length <= maxMessages) return messages;

  return messages.slice(messages.length - maxMessages);
}

// Antes de cada llamada al modelo se recorta el estado persistido a los últimos
// `maxMessages` mensajes. Así el prompt no crece sin control ni se reenvía todo
// el historial en cada turno.
export function createHistoryLimitMiddleware(maxMessages: number) {
  return createMiddleware({
    name: "HistoryLimitMiddleware",
    beforeModel: async (state) => {
      const messages = state.messages ?? [];
      const trimmed = trimHistory(messages, maxMessages);

      if (trimmed.length === messages.length) return undefined;

      // El canal `messages` concatena por defecto. RemoveMessage con el id
      // centinela reemplaza el estado completo por los mensajes recortados.
      return { messages: [new RemoveMessage({ id: REMOVE_ALL_MESSAGES }), ...trimmed] };
    },
  });
}
