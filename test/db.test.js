import assert from "node:assert/strict";
import { test } from "node:test";
import {
  db,
  getBath,
  getBible,
  getBowl,
  getStats,
  toggleBath,
  toggleBible,
  toggleBowl,
} from "../api/lib/db.js";

test.beforeEach(async () => {
  const tables = ["bowls", "baths", "bible", "leetcode", "quant"];
  await db
    .batch(
      tables.map((t) => `DELETE FROM ${t}`),
      "write",
    )
    .catch(() => {});
});

test("getBowl creates a blank row; toggleBowl flips items independently", async () => {
  assert.deepEqual({ ...(await getBowl("2026-08-18")) }, { water: 0, food: 0, skipped: 0 });
  let s = await toggleBowl("2026-08-18", "water");
  assert.equal(s.water, 1);
  assert.equal(s.food, 0);
  s = await toggleBowl("2026-08-18", "food");
  assert.equal(s.water, 1);
  assert.equal(s.food, 1);
  s = await toggleBowl("2026-08-18", "water");
  assert.equal(s.water, 0);
  assert.equal(s.food, 1);
});

test("toggleBath flips per week", async () => {
  assert.deepEqual(await toggleBath("2026-W34"), { done: true, skipped: false });
  assert.deepEqual(await toggleBath("2026-W34"), { done: false, skipped: false });
  assert.deepEqual(await toggleBath("2026-W35"), { done: true, skipped: false });
});

test("skip toggles independently of done on bowls", async () => {
  let s = await toggleBowl("2026-08-18", "skip");
  assert.deepEqual({ ...s }, { water: 0, food: 0, skipped: 1 });
  s = await toggleBowl("2026-08-18", "water");
  assert.deepEqual({ ...s }, { water: 1, food: 0, skipped: 1 });
  s = await toggleBowl("2026-08-18", "skip");
  assert.deepEqual({ ...s }, { water: 1, food: 0, skipped: 0 });
});

test("toggleBowl falls back to food for unknown items", async () => {
  const s = await toggleBowl("2026-08-18", "mystery");
  assert.deepEqual({ ...s }, { water: 0, food: 1, skipped: 0 });
});

test("skip toggles independently of done on baths", async () => {
  assert.deepEqual(await toggleBath("2026-W34", "skip"), { done: false, skipped: true });
  assert.deepEqual(await toggleBath("2026-W34"), { done: true, skipped: true });
  assert.deepEqual(await toggleBath("2026-W34", "skip"), { done: true, skipped: false });
  assert.deepEqual(await getBath("2026-W34"), { done: true, skipped: false });
});

test("getStats: null with no data, otherwise one session per day", async () => {
  assert.equal(await getStats("2026-08-18"), null);

  await toggleBowl("2026-08-21", "water");
  await toggleBowl("2026-08-21", "food"); // done
  await toggleBowl("2026-08-22", "water"); // half -> missed
  await getBowl("2026-08-23"); // untouched -> missed
  await toggleBath("2026-W35");

  const s = await getStats("2026-08-23");
  assert.equal(s.start, "2026-08-21");
  assert.equal(s.bowls.trackedDays, 3);
  assert.equal(s.bowls.doneDays, 1);
  assert.equal(s.bowls.missedDays, 2);
  assert.equal(s.bowls.donePct, 33);
  assert.equal(s.bowls.missedPct, 67);
  // The first bath week is W35 (Sat 2026-08-22 ..): the bath counts from there, not
  // from the first bowl day in W34.
  assert.equal(s.bath.trackedWeeks, 1);
  assert.equal(s.bath.bathsDone, 1);
  assert.equal(s.bath.bathsMissed, 0);
  assert.equal(s.bath.bathDonePct, 100);
});

test("getStats: bath in the same week as the first bowl does not add missed bowl days", async () => {
  await toggleBowl("2026-08-18", "water");
  await toggleBowl("2026-08-18", "food");
  await toggleBath("2026-W34"); // week of Sat 2026-08-15, before the first bowl day
  const s = await getStats("2026-08-18");
  assert.equal(s.start, "2026-08-15"); // the earliest chore start: the bath week's Saturday
  assert.equal(s.bowls.trackedDays, 1);
  assert.equal(s.bowls.doneDays, 1);
  assert.equal(s.bath.trackedWeeks, 1);
  assert.equal(s.bath.bathsDone, 1);
});

test("getStats: bath weeks count from the first bath, bowl days from the first bowl", async () => {
  await toggleBath("2026-W33"); // week of Sat 2026-08-08
  await getBowl("2026-08-18");
  const s = await getStats("2026-08-18");
  assert.equal(s.start, "2026-08-08");
  assert.equal(s.trackedDays, 11);
  assert.equal(s.bowls.trackedDays, 1);
  assert.equal(s.bath.trackedWeeks, 2); // W33, W34
  assert.equal(s.bath.bathsDone, 1);
  assert.equal(s.bath.bathsMissed, 1);
});

test("getStats: baths alone are enough; baths outside 30 days ignored", async () => {
  await toggleBath("2026-W33"); // week of Sat 2026-08-08
  await toggleBath("2026-W20"); // long ago -> outside 30-day window
  const s = await getStats("2026-08-18");
  assert.equal(s.start, "2026-07-20"); // clamped to the 30-day window
  assert.equal(s.bowls, null);
  assert.equal(s.bath.trackedWeeks, 5); // W30..W34
  assert.equal(s.bath.bathsDone, 1);
  assert.equal(s.bath.bathsMissed, 4);
});

test("getStats: a skipped day counts as done and is reported separately", async () => {
  await toggleBowl("2026-08-21", "water");
  await toggleBowl("2026-08-21", "food"); // done
  await toggleBowl("2026-08-22", "skip"); // skipped -> counts as done
  await getBowl("2026-08-23"); // untouched -> missed
  const s = await getStats("2026-08-23");
  assert.equal(s.bowls.trackedDays, 3);
  assert.equal(s.bowls.doneDays, 2);
  assert.equal(s.bowls.missedDays, 1);
  assert.equal(s.bowls.donePct, 67);
  assert.equal(s.bowls.skippedDays, 1);
  assert.equal(s.bowls.skippedPct, 33);
});

test("getStats: a day both ticked and skipped counts once", async () => {
  await toggleBowl("2026-08-21", "water");
  await toggleBowl("2026-08-21", "food");
  await toggleBowl("2026-08-21", "skip");
  const s = await getStats("2026-08-21");
  assert.equal(s.bowls.trackedDays, 1);
  assert.equal(s.bowls.doneDays, 1);
  assert.equal(s.bowls.missedDays, 0);
  assert.equal(s.bowls.skippedDays, 1);
});

test("getStats: a skipped week counts as a bath done", async () => {
  await toggleBath("2026-W35", "skip"); // week of Sat 2026-08-22
  const s = await getStats("2026-08-23");
  assert.equal(s.bath.trackedWeeks, 1);
  assert.equal(s.bath.bathsDone, 1);
  assert.equal(s.bath.bathsMissed, 0);
  assert.equal(s.bath.bathsSkipped, 1);
  assert.equal(s.bath.bathSkippedPct, 100);
});

test("getStats window is capped at 30 days", async () => {
  await toggleBowl("2026-01-01", "water");
  const s = await getStats("2026-08-18");
  assert.equal(s.bowls.trackedDays, 30);
  assert.equal(s.start, "2026-07-20");
});

test("getStats: a bible checklist alone is enough; chores with no rows are null", async () => {
  await toggleBible("2026-08-20"); // done
  await getBible("2026-08-21"); // untouched -> missed
  const s = await getStats("2026-08-21");
  assert.equal(s.start, "2026-08-20");
  assert.equal(s.trackedDays, 2);
  assert.equal(s.bible.trackedDays, 2);
  assert.equal(s.bible.doneDays, 1);
  assert.equal(s.bowls, null);
  assert.equal(s.leetcode, null);
  assert.equal(s.bath, null);
});
