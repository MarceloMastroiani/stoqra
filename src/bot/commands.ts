import type { BotCommand } from "grammy/types";

export const BOT_COMMANDS: BotCommand[] = [
  { command: "start", description: "Iniciar el bot y ver cómo configurarlo" },
  { command: "setapikey", description: "Configurar proveedor, modelo y API key" },
  { command: "reset", description: "Borrar la memoria de esta conversación" },
  { command: "borrarkey", description: "Eliminar tu API key y tus datos" },
  { command: "help", description: "Ver los comandos disponibles" },
  { command: "cancel", description: "Cancelar una configuración en curso" },
];

export const HELP_TEXT = [
  "🤖 Comandos disponibles:",
  "",
  "/start — Saluda y explica cómo configurar el bot.",
  "/setapikey — Configura tu proveedor, modelo y API key.",
  "/reset — Borra la memoria de esta conversación.",
  "/borrarkey — Elimina tu API key, tus conversaciones y tus datos.",
  "/help — Muestra esta lista.",
  "/cancel — Cancela una configuración en curso.",
  "/guardar — Guarda la API key cuando el proveedor no pudo verificarla.",
].join("\n");
