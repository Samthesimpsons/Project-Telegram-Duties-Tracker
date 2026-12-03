import { bathWeek, weekStartOf } from "./util.js";

/**
 * Every chore the bot tracks, in /help and /status order. To add a chore, add
 * an entry here and deploy: its table is created on first use.
 *
 * id      the command (/id), and also the callback prefix and table name
 * name    the label in /status ("Bowls done: ...")
 * task    the checklist header, after the date ("Tue 18 Aug - Wash the bowls: 🥣")
 * emoji   shown in the header, /help and /status
 * period  "day": one checklist a day, sent every morning.
 *         "week": one checklist a Sat..Fri week, sent on the Saturday.
 * items   the boxes to tick. The chore is done when all of them are ticked.
 *         `col` is the table column; `doneLabel`, if set, replaces `label` once ticked.
 * off     true: no reminder, command, /help or /status. Old buttons still work.
 * cb, table  only for older chores, whose buttons and rows use other names.
 */
export const CHORES = [
  {
    id: "bowls",
    cb: "bowl",
    name: "Bowls",
    task: "Wash the bowls",
    emoji: "🥣",
    period: "day",
    items: [
      { col: "water", label: "Water bowl" },
      { col: "food", label: "Food bowl" },
    ],
  },
  {
    id: "bible",
    name: "Bible",
    task: "Read the bible",
    emoji: "📖",
    period: "day",
    items: [{ col: "done", label: "Read the bible", doneLabel: "Bible read!" }],
  },
  {
    id: "leetcode",
    name: "LeetCode",
    task: "LeetCode",
    emoji: "💻",
    period: "day",
    items: [{ col: "done", label: "Do a LeetCode question", doneLabel: "LeetCode done!" }],
  },
  {
    id: "quant",
    name: "Quant",
    task: "Read a Quant textbook for 30 minutes",
    emoji: "📈",
    period: "day",
    off: true,
    items: [
      { col: "done", label: "Read Quant textbook (30 min)", doneLabel: "Quant textbook read!" },
    ],
  },
  {
    id: "bath",
    table: "baths",
    name: "Baths",
    task: "Bath the dog",
    emoji: "🛁",
    period: "week",
    items: [{ col: "done", label: "Bath the dog", doneLabel: "Bathed!" }],
  },
].map((c) => ({ cb: c.id, table: c.id, ...c }));

/** The chores that are not off. */
export const ACTIVE = CHORES.filter((c) => !c.off);

/** The row key that `date` ("YYYY-MM-DD") falls in: the date itself, or its Sat..Fri week. */
export const keyFor = (chore, date) => (chore.period === "week" ? bathWeek(date) : date);

/** True when every item of `chore` is ticked in `state`. */
export const isDone = (chore, state) => chore.items.every((i) => state[i.col]);

/**
 * [chore, key] for each checklist the morning reminder sends on `today`: every
 * daily chore, and each weekly chore on the Saturday that starts its week.
 */
export function checklistsDue(today) {
  return ACTIVE.map((c) => [c, keyFor(c, today)]).filter(
    ([c, key]) => c.period === "day" || weekStartOf(key) === today,
  );
}
