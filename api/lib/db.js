import { createClient } from "@libsql/client";
import { ACTIVE, CHORES, keyFor } from "./chores.js";
import { todayKey, weekStartOf } from "./util.js";

export const db = createClient({
  url: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

// Bowl rows also carry a `slot` column in their primary key, from an early
// design with two bowl sessions a day. Every row uses this slot.
const BOWL_SLOT = "evening";

/** The column that holds a row's key: a date, or a Sat..Fri week. */
const keyCol = (chore) => (chore.period === "week" ? "week" : "date");

/** SQL pieces that pick `chore`'s row for `key`. */
function row(chore, key) {
  const k = chore.table === "bowls" ? { date: key, slot: BOWL_SLOT } : { [keyCol(chore)]: key };
  const cols = Object.keys(k);
  return {
    args: Object.values(k),
    insert: `INSERT OR IGNORE INTO ${chore.table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    where: cols.map((c) => `${c} = ?`).join(" AND "),
  };
}

let ready = false;
export async function ensureSchema() {
  if (ready) return;
  await db.batch(
    [
      // Bowls keep their original schema, with the slot column.
      `CREATE TABLE IF NOT EXISTS bowls (
         date  TEXT NOT NULL,
         slot  TEXT NOT NULL CHECK (slot IN ('morning','evening')),
         water INTEGER NOT NULL DEFAULT 0,
         food  INTEGER NOT NULL DEFAULT 0,
         skipped INTEGER NOT NULL DEFAULT 0,
         PRIMARY KEY (date, slot)
       )`,
      ...CHORES.filter((c) => c.table !== "bowls").map(
        (c) => `CREATE TABLE IF NOT EXISTS ${c.table} (
         ${keyCol(c)} TEXT PRIMARY KEY,
         ${c.items.map((i) => `${i.col} INTEGER NOT NULL DEFAULT 0`).join(",\n         ")},
         skipped INTEGER NOT NULL DEFAULT 0
       )`,
      ),
      `CREATE TABLE IF NOT EXISTS meta (
         key   TEXT PRIMARY KEY,
         value TEXT NOT NULL
       )`,
    ],
    "write",
  );
  // Databases created before the skip column existed lack it; add it in place.
  const migrations = { bowls: ["skipped"], baths: ["skipped"] };
  for (const [table, cols] of Object.entries(migrations)) {
    const info = await db.execute(`PRAGMA table_info(${table})`);
    const existing = new Set(info.rows.map((r) => r.name));
    for (const col of cols) {
      if (!existing.has(col)) {
        await db.execute(`ALTER TABLE ${table} ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 0`);
      }
    }
  }
  // Bible/leetcode briefly lived as columns on bowls before becoming their
  // own tables; move today's row over (the only day that design was live)
  // so it isn't lost. Guarded by a meta flag so it only ever runs once.
  const splitDone = (await db.execute("SELECT value FROM meta WHERE key = 'splitBibleLeetcode'"))
    .rows[0];
  if (!splitDone) {
    const bowlsCols = new Set(
      (await db.execute("PRAGMA table_info(bowls)")).rows.map((r) => r.name),
    );
    const today = todayKey();
    if (bowlsCols.has("leetcode")) {
      await db.execute({
        sql: "INSERT OR IGNORE INTO leetcode (date, done, skipped) SELECT date, leetcode, skipped FROM bowls WHERE date = ?",
        args: [today],
      });
    }
    if (bowlsCols.has("bible")) {
      await db.execute({
        sql: "INSERT OR IGNORE INTO bible (date, done, skipped) SELECT date, bible, skipped FROM bowls WHERE date = ?",
        args: [today],
      });
    }
    await db.execute("INSERT OR IGNORE INTO meta (key, value) VALUES ('splitBibleLeetcode', '1')");
  }
  ready = true;
}

/**
 * Read (creating if absent) `chore`'s row for `key` (a date, or a week):
 * { <item col>: bool, ..., skipped: bool }.
 */
export async function getState(chore, key) {
  await ensureSchema();
  const r = row(chore, key);
  await db.execute({ sql: r.insert, args: r.args });
  const cols = [...chore.items.map((i) => i.col), "skipped"];
  const res = await db.execute({
    sql: `SELECT ${cols.join(", ")} FROM ${chore.table} WHERE ${r.where}`,
    args: r.args,
  });
  return Object.fromEntries(cols.map((c) => [c, res.rows[0][c] === 1]));
}

/**
 * Flip one item ("skip", or an item's `col`) of `chore`'s row for `key`, and
 * return the new state. An unknown item flips the last item, so buttons on
 * older messages keep working.
 */
export async function toggle(chore, key, item) {
  await ensureSchema();
  const col =
    item === "skip"
      ? "skipped"
      : (chore.items.find((i) => i.col === item) ?? chore.items.at(-1)).col;
  const r = row(chore, key);
  await db.batch(
    [
      { sql: r.insert, args: r.args },
      { sql: `UPDATE ${chore.table} SET ${col} = 1 - ${col} WHERE ${r.where}`, args: r.args },
    ],
    "write",
  );
  return getState(chore, key);
}

/**
 * `chore`'s counts from `start` to `todayStr`, in days or Sat..Fri weeks. A day
 * or week is done if all its items were ticked, or it was skipped; skipped
 * ones are also counted on their own.
 */
async function choreStats(chore, start, todayStr) {
  const keys = new Set();
  for (let t = Date.parse(start); t <= Date.parse(todayStr); t += 86400000) {
    keys.add(keyFor(chore, new Date(t).toISOString().slice(0, 10)));
  }
  const allTicked = chore.items.map((i) => `${i.col} = 1`).join(" AND ");
  const r = await db.execute({
    sql: `SELECT
            SUM(CASE WHEN (${allTicked}) OR skipped = 1 THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN skipped = 1 THEN 1 ELSE 0 END) AS skipped
          FROM ${chore.table} WHERE ${keyCol(chore)} IN (${[...keys].map(() => "?").join(",")})`,
    args: [...keys],
  });
  const tracked = keys.size;
  const done = Number(r.rows[0].done ?? 0);
  const skipped = Number(r.rows[0].skipped ?? 0);
  const pct = (n) => Math.round((n / tracked) * 100);
  return {
    tracked,
    done,
    donePct: pct(done),
    missed: tracked - done,
    missedPct: pct(tracked - done),
    skipped,
    skippedPct: pct(skipped),
  };
}

/**
 * Stats over the last `days` days (default 30) for every chore that is not
 * off. Each chore counts from its own first row, so days before a chore
 * existed are not "missed"; a chore with no rows is null. `start` is the
 * earliest chore start, for the /status header. Returns null when no chore
 * has any rows.
 */
export async function getStats(todayStr, days = 30) {
  await ensureSchema();
  const windowStart = new Date(Date.parse(todayStr) - (days - 1) * 86400000)
    .toISOString()
    .slice(0, 10);
  const clampToWindow = (d) => (d > windowStart ? d : windowStart);

  const chores = {};
  const starts = [];
  for (const chore of ACTIVE) {
    const first = (await db.execute(`SELECT MIN(${keyCol(chore)}) AS v FROM ${chore.table}`))
      .rows[0]?.v;
    if (!first) {
      chores[chore.id] = null;
      continue;
    }
    const start = clampToWindow(chore.period === "week" ? weekStartOf(first) : first);
    starts.push(start);
    chores[chore.id] = await choreStats(chore, start, todayStr);
  }
  if (starts.length === 0) return null;

  const start = starts.sort()[0];
  return {
    start,
    trackedDays: Math.round((Date.parse(todayStr) - Date.parse(start)) / 86400000) + 1,
    chores,
  };
}
