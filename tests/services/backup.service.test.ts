import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BackupService } from "../../src/services/backup.service";

const roots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "stoqra-backup-"));

  roots.push(root);

  return root;
}

function createDb(path: string): void {
  const db = new Database(path);

  db.run("CREATE TABLE users (user_id TEXT PRIMARY KEY)");
  db.run("INSERT INTO users VALUES ('7')");
  db.close();
}

function fixedClock(dates: string[]) {
  let index = 0;

  return () => new Date(dates[Math.min(index++, dates.length - 1)] ?? dates[0] ?? Date.now());
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("BackupService", () => {
  test("crea un backup consistente de la base", async () => {
    const root = await tempRoot();
    const dbPath = join(root, "stoqra.db");
    createDb(dbPath);

    const service = new BackupService({
      dbPath,
      directory: join(root, "backups"),
      keep: 7,
      intervalHours: 24,
      now: fixedClock(["2026-01-01T00:00:00.000Z"]),
    });

    const file = await service.backupNow();
    const backup = new Database(file, { readonly: true });

    expect(await Bun.file(file).exists()).toBe(true);
    expect(backup.query("SELECT user_id FROM users").all()).toEqual([{ user_id: "7" }]);

    backup.close();
  });

  test("rota los backups y conserva solo los últimos", async () => {
    const root = await tempRoot();
    const dbPath = join(root, "stoqra.db");
    const directory = join(root, "backups");
    createDb(dbPath);

    const service = new BackupService({
      dbPath,
      directory,
      keep: 2,
      intervalHours: 24,
      now: fixedClock([
        "2026-01-01T00:00:00.000Z",
        "2026-01-02T00:00:00.000Z",
        "2026-01-03T00:00:00.000Z",
      ]),
    });

    await service.backupNow();
    await service.backupNow();
    await service.backupNow();

    expect((await readdir(directory)).sort()).toEqual([
      "stoqra-2026-01-02T00-00-00-000Z.db",
      "stoqra-2026-01-03T00-00-00-000Z.db",
    ]);
  });

  test("no pisa un backup si coincide el timestamp", async () => {
    const root = await tempRoot();
    const dbPath = join(root, "stoqra.db");
    const directory = join(root, "backups");
    createDb(dbPath);

    const service = new BackupService({
      dbPath,
      directory,
      keep: 7,
      intervalHours: 24,
      now: fixedClock(["2026-01-01T00:00:00.000Z"]),
    });

    await service.backupNow();
    await service.backupNow();

    expect((await readdir(directory)).sort()).toEqual([
      "stoqra-2026-01-01T00-00-00-000Z-1.db",
      "stoqra-2026-01-01T00-00-00-000Z.db",
    ]);
  });
});
