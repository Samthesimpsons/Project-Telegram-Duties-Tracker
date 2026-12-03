import { sendChecklist } from "../lib/checklist.js";
import { checklistsDue } from "../lib/chores.js";
import { CHAT_ID, todayKey } from "../lib/util.js";

/** Runs every morning: sends the checklist of each chore that is due today. */
export default async function handler(req, res) {
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).end();
  }
  for (const [chore, key] of checklistsDue(todayKey())) {
    await sendChecklist(CHAT_ID, chore, key);
  }
  return res.status(200).json({ ok: true });
}
