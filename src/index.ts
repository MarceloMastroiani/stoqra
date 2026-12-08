import { Bot } from "grammy";

import type { BotContext } from "./bot/context";
import { envs } from "./config/runtime-envs";
import { setUpRoutes } from "./routes/bot.routes";
import { logger } from "./utils/logger";

const bot = new Bot<BotContext>(envs.botToken);

setUpRoutes(bot);

bot.catch((err) => {
  logger.error({ err: err.error }, "bot middleware error");
  void err.ctx.reply("Ups, algo salió mal.");
});

void bot.start({
  onStart: (me) => logger.info({ username: me.username }, "bot started"),
});

process.once("SIGINT", () => bot.stop());
process.once("SIGTERM", () => bot.stop());
