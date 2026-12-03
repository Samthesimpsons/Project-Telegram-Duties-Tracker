import { getState } from "./db.js";
import { prettyKey, tg, weekStartOf } from "./util.js";

const mark = (v) => (v ? "✅" : "⬜");

/** Inline keyboard: the items on one row, Skip on the next. Each button carries `key`. */
export function keyboard(chore, state, key) {
  return {
    inline_keyboard: [
      chore.items.map((i) => ({
        text:
          state[i.col] && i.doneLabel ? `✅ ${i.doneLabel}` : `${mark(state[i.col])} ${i.label}`,
        callback_data: `${chore.cb}:${i.col}:${key}`,
      })),
      [
        {
          text: `${mark(state.skipped)} Skip ${chore.period === "week" ? "this week" : "today"}`,
          callback_data: `${chore.cb}:skip:${key}`,
        },
      ],
    ],
  };
}

/** Send `chore`'s checklist for `key` (a date, or a week), with its saved state. */
export async function sendChecklist(chatId, chore, key) {
  const state = await getState(chore, key);
  const when = chore.period === "week" ? `Week of ${prettyKey(weekStartOf(key))}` : prettyKey(key);
  await tg("sendMessage", {
    chat_id: chatId,
    text: `${when} - ${chore.task}: ${chore.emoji}`,
    reply_markup: keyboard(chore, state, key),
  });
}
