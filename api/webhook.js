import { keyboard, sendChecklist } from "./lib/checklist.js";
import { ACTIVE, CHORES, isDone, keyFor } from "./lib/chores.js";
import { getStats, toggle } from "./lib/db.js";
import { CHAT_ID, parseDateArg, tg, todayKey } from "./lib/util.js";

async function handleCallback(cb) {
  try {
    const msg = cb.message;
    if (!msg) return;
    if (CHAT_ID && String(msg.chat.id) !== String(CHAT_ID)) return;

    const [kind, item, key] = (cb.data ?? "").split(":");
    // Search every chore, off ones too, so buttons on older messages keep working.
    const chore = CHORES.find((c) => c.cb === kind);
    if (!chore) return;
    // Buttons from before keys were embedded fall back to today / this week.
    const rowKey = key || keyFor(chore, todayKey());
    const state = await toggle(chore, rowKey, item);
    const base = (msg.text ?? "").replace(/ (?:🎉|⏭️)$/u, "");
    // Skip wins over 🎉 when both apply - it's the more informative signal.
    const marker = state.skipped ? " ⏭️" : isDone(chore, state) ? " 🎉" : "";
    await tg("editMessageText", {
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      text: base + marker,
      reply_markup: keyboard(chore, state, rowKey),
    });
  } finally {
    await tg("answerCallbackQuery", { callback_query_id: cb.id });
  }
}

const HELP = [
  "📋 Commands",
  "",
  ...ACTIVE.flatMap((c) =>
    c.period === "week"
      ? [
          `/${c.id} - ${c.emoji} ${c.task}: this week's checklist`,
          `/${c.id} YYYY-MM-DD - checklist for the week (Sat-Fri) containing that day`,
        ]
      : [
          `/${c.id} - ${c.emoji} ${c.task}: today's checklist`,
          `/${c.id} YYYY-MM-DD - checklist for that day`,
        ],
  ),
  "/status - stats for the last 30 days",
  "/id - show your chat id",
  "/help - this list",
].join("\n");

async function handleStatus(chatId) {
  const stats = await getStats(todayKey());
  if (!stats) {
    await tg("sendMessage", {
      chat_id: chatId,
      text: "No data yet - tick your first checklist and check back!",
    });
    return;
  }
  const bar = (pct) => {
    const filled = Math.round(pct / 10);
    return "█".repeat(filled) + "░".repeat(10 - filled);
  };
  const section = (c, s) => [
    `${c.emoji} ${c.name} done: ${s.done}/${s.tracked} ${c.period}s`,
    `${bar(s.donePct)} ${s.donePct}% done`,
    `Missed: ${s.missed} ${c.period}s (${s.missedPct}%)`,
    `Skipped: ${s.skipped} ${c.period}s (${s.skippedPct}%)`,
  ];
  const text = [
    `📊 Last ${stats.trackedDays} day(s) (since ${stats.start})`,
    ...ACTIVE.flatMap((c) => {
      const s = stats.chores[c.id];
      return ["", ...(s ? section(c, s) : [`${c.emoji} ${c.name}: no data yet`])];
    }),
  ].join("\n");
  await tg("sendMessage", { chat_id: chatId, text });
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  if (req.headers["x-telegram-bot-api-secret-token"] !== process.env.TELEGRAM_WEBHOOK_SECRET) {
    return res.status(401).end();
  }

  const update = req.body;

  try {
    if (update.callback_query) {
      await handleCallback(update.callback_query);
    } else if (update.message?.text) {
      const chatId = update.message.chat.id;

      if (CHAT_ID && String(chatId) !== String(CHAT_ID)) {
        return res.status(200).json({ ok: true });
      }

      // "/bowls 2026-08-18" -> cmd "/bowls", arg "2026-08-18"; bare "/bowls" -> arg undefined
      const [cmd, arg] = update.message.text.trim().split(/\s+/);
      const date = arg === undefined ? todayKey() : parseDateArg(arg);
      const chore = ACTIVE.find((c) => cmd === `/${c.id}`);

      if (cmd === "/status" || cmd === "/stats") {
        await handleStatus(chatId);
      } else if (chore) {
        if (!date) {
          await tg("sendMessage", { chat_id: chatId, text: `Usage: /${chore.id} [YYYY-MM-DD]` });
        } else {
          await sendChecklist(chatId, chore, keyFor(chore, date));
        }
      } else if (cmd === "/help") {
        await tg("sendMessage", { chat_id: chatId, text: HELP });
      } else if (cmd === "/id") {
        await tg("sendMessage", { chat_id: chatId, text: `Your chat id: ${chatId}` });
      }
    }
  } catch (err) {
    console.error(err);
  }

  return res.status(200).json({ ok: true });
}
