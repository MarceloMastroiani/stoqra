import "dotenv/config";

import { Bot } from "grammy";

import type { BotContext } from "./bot/context";
import { loadEnvs } from "./config/envs";
import { createContainer } from "./container";
import { setUpRoutes } from "./routes/bot.routes";
import { logger } from "./utils/logger";

const envs = loadEnvs();
const container = createContainer(envs);
const bot = new Bot<BotContext>(envs.botToken);

setUpRoutes(bot, container);

bot.catch((err) => {
  logger.error({ err: err.error }, "bot middleware error");
  void err.ctx.reply("Ups, algo salió mal.");
});

void bot.start({
  onStart: (me) => logger.info({ username: me.username }, "bot started"),
});

process.once("SIGINT", () => bot.stop());
process.once("SIGTERM", () => bot.stop());
