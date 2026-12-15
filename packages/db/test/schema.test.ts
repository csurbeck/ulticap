import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { measured, selectPopularEdits, stateSchema, type PopularEdit, type State } from "@ulticap/core";
import { beforeEach, describe, expect, it } from "vitest";
import { addRow, editRow, removeRow, setup } from "../../core/test/helpers.ts";

const root = new URL("../", import.meta.url);
let db: PGlite;

beforeEach(async () => {
  db = new PGlite();
  const dir = new URL("migrations/", root);
  for (const file of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(file, dir), "utf8"));
});

const snake = (name: string) => name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** Inserts an object using snake_case column names. Objects are sent as JSON. */
async function insert(table: string, row: object, jsonColumns: string[] = []) {
  const entries = Object.entries(row);
  const columns = entries.map(([name]) => snake(name));
  const params = columns.map((c, i) => (jsonColumns.includes(c) ? `$${i + 1}::text::jsonb` : `$${i + 1}`));
  const values = entries.map(([, value], i) =>
    jsonColumns.includes(columns[i]!) && value !== null ? JSON.stringify(value) : value,
  );
  await db.query(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${params.join(", ")})`, values);
}

/** Loads what the local repositories stored, proving the two models line up. */
async function load(state: State) {
  await db.exec("BEGIN");
  for (const id of new Set(state.recipes.map((r) => r.ownerId))) {
    await insert("users", { id, displayName: "Test" });
  }
  for (const folder of state.folders) await insert("folders", folder);
  const isFork = (r: State["recipes"][number]) => r.origin === "fork";
  for (const recipes of [state.recipes.filter((r) => !isFork(r)), state.recipes.filter(isFork)]) {
    for (const { source, ...recipe } of recipes) {
      await insert("recipes", {
        ...recipe,
        sourceUrl: source?.url ?? null,
        sourceSiteName: source?.siteName ?? null,
        sourceAuthor: source?.author ?? null,
      });
    }
    const ids = new Set(recipes.map((r) => r.id));
    for (const v of state.versions) if (ids.has(v.recipeId)) await insert("recipe_versions", v, ["content"]);
  }
  for (const change of state.changes) await insert("recipe_changes", change, ["from_value", "to_value"]);
  for (const recipeId of state.statsQueue) await insert("stats_queue", { recipeId });
  await db.exec("COMMIT");
}

const stored = (app: ReturnType<typeof setup>) =>
  stateSchema.parse(JSON.parse(app.storage.getItem("ulticap")!));

describe("popular edits", () => {
  it("gives the same result in SQL as in memory", async () => {
    const app = setup({ perEditMinForks: 2, fullUnlockForks: 1000, privacyFloor: 2 });
    const original = await app.publishSeed();
    const id = original.recipe.id;
    const vanilla = (tsp: number) => addRow(app.newId, { item: "Vanilla", amount: measured(tsp, "tsp") });
    await app.forkMany(id, 3, editRow("butter", { amount: measured(80, "g") }));
    await app.forkMany(id, 2, editRow("butter", { amount: measured(30, "g"), note: null }));
    await app.forkMany(id, 2, removeRow("butter"));
    await app.forkMany(id, 1, vanilla(2));
    await app.forkMany(id, 2, vanilla(1));
    await app.forkMany(id, 1, (c) => vanilla(1)(vanilla(3)(c))); // one fork, two rows, one vote
    await app.forkMany(id, 2);
    const [removed] = await app.forkMany(id, 1, removeRow("honey"));
    await app.recipes.remove(removed!.userId, removed!.recipe.id);

    await load(stored(app));
    expect((await db.query("SELECT process_stats_queue() AS n")).rows).toEqual([{ n: 1 }]);
    expect((await db.query("SELECT * FROM stats_queue")).rows).toEqual([]);

    await app.stats.refresh();
    const local = stored(app);
    const { rows: stats } = await db.query("SELECT save_count, customization_count FROM recipe_stats");
    expect(stats).toEqual([{ save_count: 13, customization_count: 11 }]);
    expect(local.stats).toMatchObject([{ saveCount: 13, customizationCount: 11 }]);

    const query = readFileSync(new URL("queries/get_popular_edits.sql", root), "utf8");
    const { rows } = await db.query<Record<string, unknown>>(query, [id, 1]);
    const fromSql = rows.map((r) => ({
      parentId: r.parent_id,
      targetKey: r.target_key,
      blockId: r.block_id,
      field: r.field,
      fromKey: r.from_key,
      toKey: r.to_key,
      fromValue: r.from_value,
      toValue: r.to_value,
      forkCount: r.fork_count,
    })) as PopularEdit[];
    const byKey = (a: PopularEdit, b: PopularEdit) =>
      JSON.stringify([a.targetKey, a.field, a.toKey]) < JSON.stringify([b.targetKey, b.field, b.toKey]) ? -1 : 1;
    expect(fromSql.sort(byKey)).toEqual(local.popularEdits.sort(byKey));
    expect(fromSql).toHaveLength(5);

    const config = { perEditMinForks: 2, fullUnlockForks: 1000, privacyFloor: 2 };
    expect(selectPopularEdits(fromSql, 13, original.version.content, config)).toEqual(
      await app.recipes.getPopularEdits(app.author, id),
    );
  });
});

describe("constraints", () => {
  async function loaded() {
    const app = setup();
    const { recipe } = await app.publishSeed();
    const [fork] = await app.forkMany(recipe.id, 1);
    const folder = await app.folders.create(app.author, "Baking");
    await load(stored(app));
    return { app, recipe, fork: fork!, folder };
  }

  it("rejects a public import", async () => {
    const { recipe } = await loaded();
    await expect(
      db.query("UPDATE recipes SET origin = 'imported', source_url = 'https://example.com', source_site_name = 'Example' WHERE id = $1", [recipe.id]),
    ).rejects.toThrow(/public_needs_author_consent/);
  });

  it("rejects an import without a source", async () => {
    const { recipe } = await loaded();
    await expect(
      db.query("UPDATE recipes SET origin = 'imported', visibility = 'private' WHERE id = $1", [recipe.id]),
    ).rejects.toThrow(/imported_has_source/);
  });

  it("rejects a public fork", async () => {
    const { fork } = await loaded();
    await expect(
      db.query("UPDATE recipes SET visibility = 'public', forks_allowed_at = now() WHERE id = $1", [fork.recipe.id]),
    ).rejects.toThrow(/public_needs_author_consent/);
  });

  it("rejects another user's folder, and frees recipes when a folder is deleted", async () => {
    const { recipe, fork, folder } = await loaded();
    const move = "UPDATE recipes SET folder_id = $1 WHERE id = $2";
    await expect(db.query(move, [folder.id, fork.recipe.id])).rejects.toThrow(/foreign key/);
    await db.query(move, [folder.id, recipe.id]);
    await db.query("DELETE FROM folders WHERE id = $1", [folder.id]);
    const { rows } = await db.query("SELECT folder_id, owner_id FROM recipes WHERE id = $1", [recipe.id]);
    expect(rows).toEqual([{ folder_id: null, owner_id: recipe.ownerId }]);
  });

  it("rejects a second live fork of the same recipe", async () => {
    const { app, fork } = await loaded();
    const { source, ...row } = fork.recipe;
    await expect(insert("recipes", { ...row, id: app.newId() })).rejects.toThrow(/recipes_one_live_fork_idx/);
  });

  it("rejects changes to a saved version", async () => {
    await loaded();
    await expect(db.query("UPDATE recipe_versions SET number = 9")).rejects.toThrow(/immutable/);
  });
});
