import "dotenv/config";

import { run, sequentialize } from "@grammyjs/runner";
import { Bot } from "grammy";
import { BOT_COMMANDS } from "./bot/commands";
import type { BotContext } from "./bot/context";
import { loadEnvs } from "./config/envs";
import { createContainer } from "./container";
import { setUpRoutes } from "./routes/bot.routes";
import { logger } from "./utils/logger";

const envs = loadEnvs();
const container = createContainer(envs);
const bot = new Bot<BotContext>(envs.botToken);

// El runner procesa updates en paralelo, pero cada chat mantiene su orden.
// Esto también es necesario para que el plugin de conversations funcione bien.
bot.use(sequentialize((ctx) => ctx.chat?.id.toString() ?? ctx.from?.id.toString()));

setUpRoutes(bot, container, envs);

bot.catch((err) => {
  logger.error(
    {
      errorName: err.error instanceof Error ? err.error.name : typeof err.error,
      userId: err.ctx.from?.id.toString(),
      chatId: err.ctx.chat?.id.toString(),
    },
    "bot middleware error",
  );

  void err.ctx.reply("Ups, algo salió mal.").catch(() => undefined);
});

await bot.init();

try {
  await bot.api.setMyCommands(BOT_COMMANDS);
} catch (error) {
  logger.error(
    { errorName: error instanceof Error ? error.name : typeof error },
    "failed to register bot commands",
  );
}

logger.info({ username: bot.botInfo.username }, "bot started");

const runner = run(bot);

async function shutdown(signal: string): Promise<void> {
  if (!runner.isRunning()) return;

  logger.info({ signal }, "stopping bot");
  await runner.stop();
  logger.info("bot stopped");
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
