import { Database } from "bun:sqlite";
import { mkdir, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";

import { logger } from "../utils/logger";

const BACKUP_PREFIX = "stoqra-";
const BACKUP_EXTENSION = ".db";
const BACKUP_PATTERN = /^stoqra-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(-\d+)?\.db$/;
const HOURS_TO_MS = 60 * 60 * 1000;

export type BackupServiceOptions = {
  dbPath: string;
  directory: string;
  keep: number;
  intervalHours: number;
  now?: () => Date;
};

// Copia consistente de la base con VACUUM INTO sobre una conexión de solo
// lectura. Los backups se rotan para no llenar el volumen.
export class BackupService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(private readonly options: BackupServiceOptions) {}

  async backupNow(): Promise<string> {
    await mkdir(this.options.directory, { recursive: true });

    const destination = await this.nextDestination();
    const source = new Database(this.options.dbPath, { readonly: true });

    try {
      source.run("VACUUM INTO ?", [destination]);
    } finally {
      source.close();
    }

    await this.rotate();

    return destination;
  }

  start(): void {
    if (this.timer) return;

    void this.runBackup();

    this.timer = setInterval(() => void this.runBackup(), this.options.intervalHours * HOURS_TO_MS);
  }

  stop(): void {
    if (!this.timer) return;

    clearInterval(this.timer);
    this.timer = null;
  }

  private async runBackup(): Promise<void> {
    if (this.running) return;

    this.running = true;

    try {
      const file = await this.backupNow();
      logger.info({ file }, "database backup created");
    } catch (error) {
      logger.error(
        { errorName: error instanceof Error ? error.name : typeof error },
        "database backup failed",
      );
    } finally {
      this.running = false;
    }
  }

  private async nextDestination(): Promise<string> {
    const base = this.timestamp();
    let candidate = join(this.options.directory, `${BACKUP_PREFIX}${base}${BACKUP_EXTENSION}`);
    let suffix = 1;

    while (await Bun.file(candidate).exists()) {
      candidate = join(
        this.options.directory,
        `${BACKUP_PREFIX}${base}-${suffix}${BACKUP_EXTENSION}`,
      );
      suffix++;
    }

    return candidate;
  }

  private timestamp(): string {
    const now = this.options.now?.() ?? new Date();
    return now.toISOString().replace(/[:.]/g, "-");
  }

  private async rotate(): Promise<void> {
    const files = (await readdir(this.options.directory))
      .filter((file) => BACKUP_PATTERN.test(file))
      .sort();

    const excess = files.length - this.options.keep;

    for (const file of files.slice(0, Math.max(0, excess))) {
      await unlink(join(this.options.directory, file));
    }
  }
}
