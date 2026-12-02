import { createClient } from "@libsql/client";
import { bathWeek, todayKey, weekStartOf } from "./util.js";

export const db = createClient({
  url: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

// One bowl session per day (morning). The `slot` column is kept for schema
// compatibility; every row uses SLOT.
const SLOT = "evening";

let ready = false;
export async function ensureSchema() {
  if (ready) return;
  await db.batch(
    [
      `CREATE TABLE IF NOT EXISTS bowls (
         date  TEXT NOT NULL,
         slot  TEXT NOT NULL CHECK (slot IN ('morning','evening')),
         water INTEGER NOT NULL DEFAULT 0,
         food  INTEGER NOT NULL DEFAULT 0,
         skipped INTEGER NOT NULL DEFAULT 0,
         PRIMARY KEY (date, slot)
       )`,
      `CREATE TABLE IF NOT EXISTS baths (
         week TEXT PRIMARY KEY,
         done INTEGER NOT NULL DEFAULT 0,
         skipped INTEGER NOT NULL DEFAULT 0
       )`,
      `CREATE TABLE IF NOT EXISTS leetcode (
         date    TEXT PRIMARY KEY,
         done    INTEGER NOT NULL DEFAULT 0,
         skipped INTEGER NOT NULL DEFAULT 0
       )`,
      `CREATE TABLE IF NOT EXISTS bible (
         date    TEXT PRIMARY KEY,
         done    INTEGER NOT NULL DEFAULT 0,
         skipped INTEGER NOT NULL DEFAULT 0
       )`,
      `CREATE TABLE IF NOT EXISTS quant (
         date    TEXT PRIMARY KEY,
         done    INTEGER NOT NULL DEFAULT 0,
         skipped INTEGER NOT NULL DEFAULT 0
       )`,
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

/** Ensure a row exists for `date`, then flip one item. Returns new state. */
export async function toggleBowl(date, item) {
  await ensureSchema();
  // Fall back to "food" so buttons in older Telegram messages keep working.
  const col = { water: "water", food: "food", skip: "skipped" }[item] ?? "food";
  await db.batch(
    [
      {
        sql: "INSERT OR IGNORE INTO bowls (date, slot) VALUES (?, ?)",
        args: [date, SLOT],
      },
      {
        sql: `UPDATE bowls SET ${col} = 1 - ${col} WHERE date = ? AND slot = ?`,
        args: [date, SLOT],
      },
    ],
    "write",
  );
  const r = await db.execute({
    sql: "SELECT water, food, skipped FROM bowls WHERE date = ? AND slot = ?",
    args: [date, SLOT],
  });
  return r.rows[0];
}

/** Read (creating if absent) the state for `date` without toggling. */
export async function getBowl(date) {
  await ensureSchema();
  await db.execute({
    sql: "INSERT OR IGNORE INTO bowls (date, slot) VALUES (?, ?)",
    args: [date, SLOT],
  });
  const r = await db.execute({
    sql: "SELECT water, food, skipped FROM bowls WHERE date = ? AND slot = ?",
    args: [date, SLOT],
  });
  return r.rows[0];
}

/** Read (creating if absent) the state for `date` on a done+skipped table. */
async function getDaily(table, date) {
  await ensureSchema();
  await db.execute({ sql: `INSERT OR IGNORE INTO ${table} (date) VALUES (?)`, args: [date] });
  const r = await db.execute({
    sql: `SELECT done, skipped FROM ${table} WHERE date = ?`,
    args: [date],
  });
  return { done: r.rows[0].done === 1, skipped: r.rows[0].skipped === 1 };
}

/** Ensure a row exists for `date`, then flip one item, on a done+skipped table. */
async function toggleDaily(table, date, item) {
  await ensureSchema();
  const col = item === "skip" ? "skipped" : "done";
  await db.batch(
    [
      { sql: `INSERT OR IGNORE INTO ${table} (date) VALUES (?)`, args: [date] },
      { sql: `UPDATE ${table} SET ${col} = 1 - ${col} WHERE date = ?`, args: [date] },
    ],
    "write",
  );
  return getDaily(table, date);
}

export const getLeetcode = (date) => getDaily("leetcode", date);
export const toggleLeetcode = (date, item) => toggleDaily("leetcode", date, item);
export const getBible = (date) => getDaily("bible", date);
export const toggleBible = (date, item) => toggleDaily("bible", date, item);
export const getQuant = (date) => getDaily("quant", date);
export const toggleQuant = (date, item) => toggleDaily("quant", date, item);

export async function getBath(week) {
  await ensureSchema();
  await db.execute({ sql: "INSERT OR IGNORE INTO baths (week) VALUES (?)", args: [week] });
  const r = await db.execute({
    sql: "SELECT done, skipped FROM baths WHERE week = ?",
    args: [week],
  });
  return { done: r.rows[0].done === 1, skipped: r.rows[0].skipped === 1 };
}

export async function toggleBath(week, item) {
  await ensureSchema();
  const col = item === "skip" ? "skipped" : "done";
  await db.batch(
    [
      { sql: "INSERT OR IGNORE INTO baths (week) VALUES (?)", args: [week] },
      { sql: `UPDATE baths SET ${col} = 1 - ${col} WHERE week = ?`, args: [week] },
    ],
    "write",
  );
  const r = await db.execute({
    sql: "SELECT done, skipped FROM baths WHERE week = ?",
    args: [week],
  });
  return { done: r.rows[0].done === 1, skipped: r.rows[0].skipped === 1 };
}

/** Tracked-days/done/missed/skipped breakdown for one table's "done" condition. */
async function columnStats(table, doneExpr, start, todayStr) {
  const trackedDays = Math.round((Date.parse(todayStr) - Date.parse(start)) / 86400000) + 1;
  const r = await db.execute({
    sql: `SELECT
            SUM(CASE WHEN (${doneExpr}) OR skipped = 1 THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN skipped = 1 THEN 1 ELSE 0 END) AS skipped
          FROM ${table} WHERE date >= ? AND date <= ?`,
    args: [start, todayStr],
  });
  const doneDays = Number(r.rows[0].done ?? 0);
  const skippedDays = Number(r.rows[0].skipped ?? 0);
  return {
    trackedDays,
    doneDays,
    missedDays: trackedDays - doneDays,
    missedPct: Math.round(((trackedDays - doneDays) / trackedDays) * 100),
    donePct: Math.round((doneDays / trackedDays) * 100),
    skippedDays,
    skippedPct: Math.round((skippedDays / trackedDays) * 100),
  };
}

/** Done/missed/skipped breakdown of the Sat..Fri bath weeks from `start` to `todayStr`. */
async function bathStats(start, todayStr) {
  const weeks = new Set();
  for (let t = Date.parse(start); t <= Date.parse(todayStr); t += 86400000) {
    weeks.add(bathWeek(new Date(t)));
  }
  const r = await db.execute({
    sql: `SELECT
            SUM(CASE WHEN done = 1 OR skipped = 1 THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN skipped = 1 THEN 1 ELSE 0 END) AS skipped
          FROM baths WHERE week IN (${[...weeks].map(() => "?").join(",")})`,
    args: [...weeks],
  });
  const trackedWeeks = weeks.size;
  const bathsDone = Number(r.rows[0].done ?? 0);
  const bathsSkipped = Number(r.rows[0].skipped ?? 0);
  return {
    trackedWeeks,
    bathsDone,
    bathsMissed: trackedWeeks - bathsDone,
    bathDonePct: Math.round((bathsDone / trackedWeeks) * 100),
    bathMissedPct: Math.round(((trackedWeeks - bathsDone) / trackedWeeks) * 100),
    bathsSkipped,
    bathSkippedPct: Math.round((bathsSkipped / trackedWeeks) * 100),
  };
}

/**
 * Stats over the last `days` days (default 30). Each chore counts from its own
 * first row, so days before a chore existed are not "missed", and a chore with
 * no rows is null. A day (or bath week) counts as done if its items were
 * ticked, or it was skipped; skipped days and weeks are also tallied
 * separately. `start` is the earliest chore start, for the /status header.
 * Returns null when no chore has any rows.
 */
export async function getStats(todayStr, days = 30) {
  await ensureSchema();

  const first = async (sql) => (await db.execute(sql)).rows[0]?.v ?? null;
  const firstBowl = await first("SELECT MIN(date) AS v FROM bowls");
  const firstBible = await first("SELECT MIN(date) AS v FROM bible");
  const firstLeetcode = await first("SELECT MIN(date) AS v FROM leetcode");
  const firstQuant = await first("SELECT MIN(date) AS v FROM quant");
  const firstBathWeek = await first("SELECT MIN(week) AS v FROM baths");
  const firstBathDay = firstBathWeek && weekStartOf(firstBathWeek);

  // Quant is off (not in /status), so it does not move the header's start.
  const starts = [firstBowl, firstBible, firstLeetcode, firstBathDay].filter(Boolean);
  if (starts.length === 0) return null;

  const windowStart = new Date(Date.parse(todayStr) - (days - 1) * 86400000)
    .toISOString()
    .slice(0, 10);
  const clampToWindow = (d) => (d > windowStart ? d : windowStart);
  const start = clampToWindow(starts.sort()[0]);
  const daily = (table, doneExpr, firstDay) =>
    firstDay ? columnStats(table, doneExpr, clampToWindow(firstDay), todayStr) : null;

  return {
    start,
    trackedDays: Math.round((Date.parse(todayStr) - Date.parse(start)) / 86400000) + 1,
    bowls: await daily("bowls", "water = 1 AND food = 1", firstBowl),
    bible: await daily("bible", "done = 1", firstBible),
    leetcode: await daily("leetcode", "done = 1", firstLeetcode),
    quant: await daily("quant", "done = 1", firstQuant),
    bath: firstBathDay ? await bathStats(clampToWindow(firstBathDay), todayStr) : null,
  };
}
