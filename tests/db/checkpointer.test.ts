import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import type { RunnableConfig } from "@langchain/core/runnables";
import type { Checkpoint, CheckpointMetadata } from "@langchain/langgraph-checkpoint";

import { BunSqliteSaver } from "../../src/db/checkpointer";

function checkpoint(id: string, channelValues: Record<string, unknown> = {}): Checkpoint {
  return {
    v: 4,
    id,
    ts: "2026-01-01T00:00:00.000Z",
    channel_values: channelValues,
    channel_versions: { messages: 1 },
    versions_seen: {},
  };
}

function metadata(step: number): CheckpointMetadata {
  return { source: "input", step, parents: {} };
}

function config(threadId: string, checkpointId?: string): RunnableConfig {
  return {
    configurable: {
      thread_id: threadId,
      ...(checkpointId ? { checkpoint_id: checkpointId } : {}),
    },
  };
}

async function collectIds(saver: BunSqliteSaver, configArg: RunnableConfig) {
  const ids: string[] = [];

  for await (const tuple of saver.list(configArg)) {
    ids.push(tuple.checkpoint.id);
  }

  return ids;
}

let saver: BunSqliteSaver;

beforeEach(() => {
  saver = new BunSqliteSaver(new Database(":memory:"));
});

describe("BunSqliteSaver", () => {
  test("put guarda y getTuple recupera checkpoint, metadata y config", async () => {
    const saved = await saver.put(
      config("thread-1"),
      checkpoint("0001", { messages: ["hola"] }),
      metadata(-1),
    );

    expect(saved).toEqual({
      configurable: { thread_id: "thread-1", checkpoint_ns: "", checkpoint_id: "0001" },
    });

    const tuple = await saver.getTuple(config("thread-1"));

    expect(tuple?.checkpoint.id).toBe("0001");
    expect(tuple?.checkpoint.channel_values).toEqual({ messages: ["hola"] });
    expect(tuple?.metadata).toEqual(metadata(-1));
    expect(tuple?.config.configurable?.checkpoint_id).toBe("0001");
    expect(tuple?.parentConfig).toBeUndefined();
    expect(tuple?.pendingWrites).toEqual([]);
  });

  test("getTuple devuelve undefined para un thread inexistente", async () => {
    expect(await saver.getTuple(config("no-existe"))).toBeUndefined();
  });

  test("getTuple sin checkpoint_id toma el último y enlaza el padre", async () => {
    await saver.put(config("thread-1"), checkpoint("0001"), metadata(-1));
    await saver.put(config("thread-1", "0001"), checkpoint("0002"), metadata(0));

    const latest = await saver.getTuple(config("thread-1"));

    expect(latest?.checkpoint.id).toBe("0002");
    expect(latest?.parentConfig?.configurable?.checkpoint_id).toBe("0001");

    const first = await saver.getTuple(config("thread-1", "0001"));

    expect(first?.checkpoint.id).toBe("0001");
    expect(first?.parentConfig).toBeUndefined();
  });

  test("put actualiza un checkpoint existente en lugar de duplicarlo", async () => {
    await saver.put(config("thread-1"), checkpoint("0001", { messages: ["viejo"] }), metadata(0));
    await saver.put(config("thread-1"), checkpoint("0001", { messages: ["nuevo"] }), metadata(1));

    const tuple = await saver.getTuple(config("thread-1", "0001"));

    expect(tuple?.checkpoint.channel_values).toEqual({ messages: ["nuevo"] });
    expect(tuple?.metadata).toEqual(metadata(1));
    expect(await collectIds(saver, config("thread-1"))).toEqual(["0001"]);
  });

  test("putWrites guarda pendientes ordenados por task_id e idx", async () => {
    await saver.put(config("thread-1"), checkpoint("0001"), metadata(0));
    await saver.putWrites(
      config("thread-1", "0001"),
      [
        ["messages", ["hola"]],
        ["output", { ok: true }],
      ],
      "task-2",
    );
    await saver.putWrites(config("thread-1", "0001"), [["messages", ["chau"]]], "task-1");

    const tuple = await saver.getTuple(config("thread-1", "0001"));

    expect(tuple?.pendingWrites).toEqual([
      ["task-1", "messages", ["chau"]],
      ["task-2", "messages", ["hola"]],
      ["task-2", "output", { ok: true }],
    ]);
  });

  test("putWrites hace upsert del mismo task_id e idx", async () => {
    await saver.put(config("thread-1"), checkpoint("0001"), metadata(0));
    await saver.putWrites(config("thread-1", "0001"), [["messages", ["viejo"]]], "task-1");
    await saver.putWrites(config("thread-1", "0001"), [["messages", ["nuevo"]]], "task-1");

    const tuple = await saver.getTuple(config("thread-1", "0001"));

    expect(tuple?.pendingWrites).toEqual([["task-1", "messages", ["nuevo"]]]);
  });

  test("list recorre el historial más nuevo primero, con limit y before", async () => {
    await saver.put(config("thread-1"), checkpoint("0001"), metadata(-1));
    await saver.put(config("thread-1", "0001"), checkpoint("0002"), metadata(0));
    await saver.put(config("thread-1", "0002"), checkpoint("0003"), metadata(1));
    await saver.put(config("thread-2"), checkpoint("0001"), metadata(-1));

    expect(await collectIds(saver, config("thread-1"))).toEqual(["0003", "0002", "0001"]);
    expect(await collectIds(saver, config("thread-1"))).not.toContain("thread-2");

    const limited: string[] = [];
    for await (const tuple of saver.list(config("thread-1"), { limit: 2 })) {
      limited.push(tuple.checkpoint.id);
    }
    expect(limited).toEqual(["0003", "0002"]);

    const before: string[] = [];
    for await (const tuple of saver.list(config("thread-1"), {
      before: config("thread-1", "0003"),
    })) {
      before.push(tuple.checkpoint.id);
    }
    expect(before).toEqual(["0002", "0001"]);
  });

  test("conserva solo los últimos checkpoints configurados y limpia writes huérfanos", async () => {
    const db = new Database(":memory:");
    const limited = new BunSqliteSaver(db, { checkpointsKeep: 3 });

    for (let index = 1; index <= 5; index++) {
      const id = String(index).padStart(4, "0");
      await limited.put(config("thread-1"), checkpoint(id), metadata(index));
      await limited.putWrites(config("thread-1", id), [["messages", [id]]], `task-${index}`);
    }

    expect(await collectIds(limited, config("thread-1"))).toEqual(["0005", "0004", "0003"]);
    expect(await limited.getTuple(config("thread-1", "0001"))).toBeUndefined();

    const writeRows = db
      .query("SELECT DISTINCT checkpoint_id FROM writes ORDER BY checkpoint_id")
      .all() as { checkpoint_id: string }[];

    expect(writeRows.map((row) => row.checkpoint_id)).toEqual(["0003", "0004", "0005"]);
  });

  test("deleteThread borra checkpoints y writes solo de ese thread", async () => {
    await saver.put(config("thread-1"), checkpoint("0001"), metadata(0));
    await saver.putWrites(config("thread-1", "0001"), [["messages", ["hola"]]], "task-1");
    await saver.put(config("thread-2"), checkpoint("0001"), metadata(0));

    await saver.deleteThread("thread-1");

    expect(await saver.getTuple(config("thread-1"))).toBeUndefined();
    expect(await collectIds(saver, config("thread-1"))).toEqual([]);
    expect(await saver.getTuple(config("thread-2"))).toBeDefined();
  });

  test("deleteUserThreads borra solo los threads del usuario", async () => {
    await saver.put(config("7-7"), checkpoint("0001"), metadata(0));
    await saver.putWrites(config("7-7", "0001"), [["messages", ["hola"]]], "task-1");
    await saver.put(config("7-8"), checkpoint("0001"), metadata(0));
    await saver.put(config("8-7"), checkpoint("0001"), metadata(0));
    await saver.putWrites(config("8-7", "0001"), [["messages", ["chau"]]], "task-2");

    const removed = await saver.deleteUserThreads("7");

    expect(removed.sort()).toEqual(["7-7", "7-8"]);
    expect(await saver.getTuple(config("7-7"))).toBeUndefined();
    expect(await saver.getTuple(config("7-8"))).toBeUndefined();
    expect(await saver.getTuple(config("8-7"))).toBeDefined();
  });
});
