import assert from "node:assert/strict";
import { test } from "node:test";
import { CHORES } from "../api/lib/chores.js";
import { db, getState, getStats, toggle } from "../api/lib/db.js";

const chore = (id) => CHORES.find((c) => c.id === id);
const [BOWLS, BIBLE, BATH, QUANT] = ["bowls", "bible", "bath", "quant"].map(chore);

test.beforeEach(async () => {
  const tables = ["bowls", "baths", "bible", "leetcode", "quant"];
  await db
    .batch(
      tables.map((t) => `DELETE FROM ${t}`),
      "write",
    )
    .catch(() => {});
});

test("getState creates a blank bowls row; toggle flips items independently", async () => {
  assert.deepEqual(
    { ...(await getState(BOWLS, "2026-08-18")) },
    { water: false, food: false, skipped: false },
  );
  let s = await toggle(BOWLS, "2026-08-18", "water");
  assert.equal(s.water, true);
  assert.equal(s.food, false);
  s = await toggle(BOWLS, "2026-08-18", "food");
  assert.equal(s.water, true);
  assert.equal(s.food, true);
  s = await toggle(BOWLS, "2026-08-18", "water");
  assert.equal(s.water, false);
  assert.equal(s.food, true);
});

test("toggle flips the bath per week", async () => {
  assert.deepEqual(await toggle(BATH, "2026-W34", "done"), { done: true, skipped: false });
  assert.deepEqual(await toggle(BATH, "2026-W34", "done"), { done: false, skipped: false });
  assert.deepEqual(await toggle(BATH, "2026-W35", "done"), { done: true, skipped: false });
});

test("skip toggles independently of done on bowls", async () => {
  let s = await toggle(BOWLS, "2026-08-18", "skip");
  assert.deepEqual({ ...s }, { water: false, food: false, skipped: true });
  s = await toggle(BOWLS, "2026-08-18", "water");
  assert.deepEqual({ ...s }, { water: true, food: false, skipped: true });
  s = await toggle(BOWLS, "2026-08-18", "skip");
  assert.deepEqual({ ...s }, { water: true, food: false, skipped: false });
});

test("toggle falls back to the last item (food) for unknown items", async () => {
  const s = await toggle(BOWLS, "2026-08-18", "mystery");
  assert.deepEqual({ ...s }, { water: false, food: true, skipped: false });
});

test("skip toggles independently of done on baths", async () => {
  assert.deepEqual(await toggle(BATH, "2026-W34", "skip"), { done: false, skipped: true });
  assert.deepEqual(await toggle(BATH, "2026-W34", "done"), { done: true, skipped: true });
  assert.deepEqual(await toggle(BATH, "2026-W34", "skip"), { done: true, skipped: false });
  assert.deepEqual(await getState(BATH, "2026-W34"), { done: true, skipped: false });
});

test("getStats: null with no data, otherwise one session per day", async () => {
  assert.equal(await getStats("2026-08-18"), null);

  await toggle(BOWLS, "2026-08-21", "water");
  await toggle(BOWLS, "2026-08-21", "food"); // done
  await toggle(BOWLS, "2026-08-22", "water"); // half -> missed
  await getState(BOWLS, "2026-08-23"); // untouched -> missed
  await toggle(BATH, "2026-W35", "done");

  const s = await getStats("2026-08-23");
  assert.equal(s.start, "2026-08-21");
  assert.equal(s.chores.bowls.tracked, 3);
  assert.equal(s.chores.bowls.done, 1);
  assert.equal(s.chores.bowls.missed, 2);
  assert.equal(s.chores.bowls.donePct, 33);
  assert.equal(s.chores.bowls.missedPct, 67);
  // The first bath week is W35 (Sat 2026-08-22 ..): the bath counts from there, not
  // from the first bowl day in W34.
  assert.equal(s.chores.bath.tracked, 1);
  assert.equal(s.chores.bath.done, 1);
  assert.equal(s.chores.bath.missed, 0);
  assert.equal(s.chores.bath.donePct, 100);
});

test("getStats: bath in the same week as the first bowl does not add missed bowl days", async () => {
  await toggle(BOWLS, "2026-08-18", "water");
  await toggle(BOWLS, "2026-08-18", "food");
  await toggle(BATH, "2026-W34", "done"); // week of Sat 2026-08-15, before the first bowl day
  const s = await getStats("2026-08-18");
  assert.equal(s.start, "2026-08-15"); // the earliest chore start: the bath week's Saturday
  assert.equal(s.chores.bowls.tracked, 1);
  assert.equal(s.chores.bowls.done, 1);
  assert.equal(s.chores.bath.tracked, 1);
  assert.equal(s.chores.bath.done, 1);
});

test("getStats: bath weeks count from the first bath, bowl days from the first bowl", async () => {
  await toggle(BATH, "2026-W33", "done"); // week of Sat 2026-08-08
  await getState(BOWLS, "2026-08-18");
  const s = await getStats("2026-08-18");
  assert.equal(s.start, "2026-08-08");
  assert.equal(s.trackedDays, 11);
  assert.equal(s.chores.bowls.tracked, 1);
  assert.equal(s.chores.bath.tracked, 2); // W33, W34
  assert.equal(s.chores.bath.done, 1);
  assert.equal(s.chores.bath.missed, 1);
});

test("getStats: baths alone are enough; baths outside 30 days ignored", async () => {
  await toggle(BATH, "2026-W33", "done"); // week of Sat 2026-08-08
  await toggle(BATH, "2026-W20", "done"); // long ago -> outside 30-day window
  const s = await getStats("2026-08-18");
  assert.equal(s.start, "2026-07-20"); // clamped to the 30-day window
  assert.equal(s.chores.bowls, null);
  assert.equal(s.chores.bath.tracked, 5); // W30..W34
  assert.equal(s.chores.bath.done, 1);
  assert.equal(s.chores.bath.missed, 4);
});

test("getStats: a skipped day counts as done and is reported separately", async () => {
  await toggle(BOWLS, "2026-08-21", "water");
  await toggle(BOWLS, "2026-08-21", "food"); // done
  await toggle(BOWLS, "2026-08-22", "skip"); // skipped -> counts as done
  await getState(BOWLS, "2026-08-23"); // untouched -> missed
  const s = await getStats("2026-08-23");
  assert.equal(s.chores.bowls.tracked, 3);
  assert.equal(s.chores.bowls.done, 2);
  assert.equal(s.chores.bowls.missed, 1);
  assert.equal(s.chores.bowls.donePct, 67);
  assert.equal(s.chores.bowls.skipped, 1);
  assert.equal(s.chores.bowls.skippedPct, 33);
});

test("getStats: a day both ticked and skipped counts once", async () => {
  await toggle(BOWLS, "2026-08-21", "water");
  await toggle(BOWLS, "2026-08-21", "food");
  await toggle(BOWLS, "2026-08-21", "skip");
  const s = await getStats("2026-08-21");
  assert.equal(s.chores.bowls.tracked, 1);
  assert.equal(s.chores.bowls.done, 1);
  assert.equal(s.chores.bowls.missed, 0);
  assert.equal(s.chores.bowls.skipped, 1);
});

test("getStats: a skipped week counts as a bath done", async () => {
  await toggle(BATH, "2026-W35", "skip"); // week of Sat 2026-08-22
  const s = await getStats("2026-08-23");
  assert.equal(s.chores.bath.tracked, 1);
  assert.equal(s.chores.bath.done, 1);
  assert.equal(s.chores.bath.missed, 0);
  assert.equal(s.chores.bath.skipped, 1);
  assert.equal(s.chores.bath.skippedPct, 100);
});

test("getStats window is capped at 30 days", async () => {
  await toggle(BOWLS, "2026-01-01", "water");
  const s = await getStats("2026-08-18");
  assert.equal(s.chores.bowls.tracked, 30);
  assert.equal(s.start, "2026-07-20");
});

test("getStats: a bible checklist alone is enough; chores with no rows are null", async () => {
  await toggle(BIBLE, "2026-08-20", "done"); // done
  await getState(BIBLE, "2026-08-21"); // untouched -> missed
  const s = await getStats("2026-08-21");
  assert.equal(s.start, "2026-08-20");
  assert.equal(s.trackedDays, 2);
  assert.equal(s.chores.bible.tracked, 2);
  assert.equal(s.chores.bible.done, 1);
  assert.equal(s.chores.bowls, null);
  assert.equal(s.chores.leetcode, null);
  assert.equal(s.chores.bath, null);
});

test("getStats leaves out off chores", async () => {
  await toggle(QUANT, "2026-08-20", "done");
  assert.equal(await getStats("2026-08-21"), null);
  await toggle(BIBLE, "2026-08-21", "done");
  const s = await getStats("2026-08-21");
  assert.equal(s.start, "2026-08-21");
  assert.equal("quant" in s.chores, false);
});

test("each chore gets its own table, created from the chore list", async () => {
  await getState(BOWLS, "2026-08-20");
  const tables = (await db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map(
    (r) => r.name,
  );
  for (const c of CHORES) assert.ok(tables.includes(c.table), `missing table ${c.table}`);
  assert.deepEqual(await getState(QUANT, "2026-08-20"), { done: false, skipped: false });
});
