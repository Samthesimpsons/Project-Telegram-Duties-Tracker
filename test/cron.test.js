import assert from "node:assert/strict";
import { test } from "node:test";
import reminders from "../api/cron/reminders.js";
import { CHORES } from "../api/lib/chores.js";
import { toggle } from "../api/lib/db.js";
import { calls, mockRes } from "./helpers.js";

const chore = (id) => CHORES.find((c) => c.id === id);
const AUTH = { headers: { authorization: "Bearer cron-secret" } };
const THU = "2026-08-20T01:00:00Z"; // 09:00 Thu 20 Aug in Singapore
const SAT = "2026-08-22T01:00:00Z"; // 09:00 Sat 22 Aug in Singapore: bath week 2026-W35 starts
const run = async (t, at) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(at) });
  const res = mockRes();
  await reminders(AUTH, res);
  return res;
};
const sent = () => calls.filter((c) => c.method === "sendMessage").map((c) => c.payload);
const buttons = (p) => p.reply_markup.inline_keyboard.flat().map((b) => [b.text, b.callback_data]);

test.beforeEach(() => (calls.length = 0));

test("the reminder cron rejects a missing or wrong CRON_SECRET", async () => {
  for (const headers of [{}, { authorization: "Bearer nope" }]) {
    const res = mockRes();
    await reminders({ headers }, res);
    assert.equal(res.statusCode, 401);
  }
  assert.equal(calls.length, 0);
});

test("on a weekday it sends each daily checklist to CHAT_ID, and no bath or off chore", async (t) => {
  const res = await run(t, THU);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    sent().map((p) => [p.chat_id, p.text]),
    [
      ["12345", "Thu 20 Aug - Wash the bowls: 🥣"],
      ["12345", "Thu 20 Aug - Read the bible: 📖"],
      ["12345", "Thu 20 Aug - LeetCode: 💻"],
    ],
  );
  assert.deepEqual(buttons(sent()[0]), [
    ["⬜ Water bowl", "bowl:water:2026-08-20"],
    ["⬜ Food bowl", "bowl:food:2026-08-20"],
    ["⬜ Skip today", "bowl:skip:2026-08-20"],
  ]);
  assert.deepEqual(buttons(sent()[2]), [
    ["⬜ Do a LeetCode question", "leetcode:done:2026-08-20"],
    ["⬜ Skip today", "leetcode:skip:2026-08-20"],
  ]);
});

test("on a Saturday it also sends the bath checklist for the week that starts", async (t) => {
  await run(t, SAT);
  assert.equal(sent().length, 4);
  const bath = sent()[3];
  assert.equal(bath.text, "Week of Sat 22 Aug - Bath the dog: 🛁");
  assert.deepEqual(buttons(bath), [
    ["⬜ Bath the dog", "bath:done:2026-W35"],
    ["⬜ Skip this week", "bath:skip:2026-W35"],
  ]);
});

test("it shows items already ticked or skipped earlier that day or week", async (t) => {
  await toggle(chore("bowls"), "2026-08-22", "water");
  await toggle(chore("bowls"), "2026-08-22", "skip");
  await toggle(chore("bath"), "2026-W35", "done");
  await run(t, SAT);
  assert.deepEqual(
    buttons(sent()[0]).map(([text]) => text),
    ["✅ Water bowl", "⬜ Food bowl", "✅ Skip today"],
  );
  assert.equal(buttons(sent()[3])[0][0], "✅ Bathed!");
});
