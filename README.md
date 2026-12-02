# Telegram Duties Tracker

A Telegram bot that tracks daily chores. It runs on the Vercel free tier and is
for my own use.

Each chore has its own reminder, checklist, command, and `/status` section. The
bot sends each reminder as a checklist message. You tick the items with the
buttons on the message.

## Chores

All reminder times are Singapore time (UTC+8).

| Chore             | Reminder       | Checklist buttons                          | Command     |
|-------------------|----------------|--------------------------------------------|-------------|
| 🥣 Wash the bowls | Daily, 9 AM    | Water bowl, Food bowl, Skip today          | `/bowls`    |
| 💻 LeetCode       | Daily, 9 AM    | Do a LeetCode question, Skip today         | `/leetcode` |
| 📖 Read the bible | Daily, 9 AM    | Read the bible, Skip today                 | `/bible`    |
| 🛁 Bath the dog   | Saturday, 9 AM | Bath the dog, Skip this week               | `/bath`     |
| 📈 Quant textbook | Off            | Read Quant textbook (30 min), Skip today   | None        |

A chore is done when you tick all of its items. The bowls chore has two items:
the water bowl and the food bowl. When a chore is done, the message gets 🎉.

The bath is a weekly chore. A bath week runs from Saturday to Friday. Thus a
weekend bath counts for the week that follows.

Each checklist has a **Skip** button for a day or a week when you cannot do the
chore. `/status` counts a skipped day or week as done. It also shows the count
on a separate `Skipped:` line. A skipped message gets ⏭️.

The Quant textbook chore is off. Commit `50a8135` removed its cron job, its
`/quant` command, and its `/status` section. Its table, its data,
`api/cron/quant.js`, and its button handler stay. To turn it on again, run
`git revert 50a8135`.

## Commands

| Command                | What it does                                                     |
|------------------------|------------------------------------------------------------------|
| `/status`              | Done, missed, and skipped counts for each chore, last 30 days    |
| `/bowls`               | Send today's bowl checklist                                      |
| `/bowls YYYY-MM-DD`    | Send the bowl checklist for that day                             |
| `/leetcode`            | Send today's LeetCode checklist                                  |
| `/leetcode YYYY-MM-DD` | Send the LeetCode checklist for that day                         |
| `/bible`               | Send today's bible checklist                                     |
| `/bible YYYY-MM-DD`    | Send the bible checklist for that day                            |
| `/bath`                | Send this week's bath checklist                                  |
| `/bath YYYY-MM-DD`     | Send the bath checklist for the Saturday-to-Friday week of that day |
| `/help`                | List all commands                                                |
| `/id`                  | Show your chat id (setup only)                                   |

A dated checklist's buttons write to that date/week, so you can tick or skip
past days without touching today. A malformed or impossible date replies with a
usage hint.

`/status` example:

```
📊 Last 30 day(s) (since 2026-11-04)

🥣 Bowls done: 25/30 days
████████░░ 83% done
Missed: 5 days (17%)
Skipped: 2 days (7%)

📖 Bible done: 24/30 days
████████░░ 80% done
Missed: 6 days (20%)
Skipped: 0 days (0%)

💻 LeetCode done: 11/30 days
████░░░░░░ 37% done
Missed: 19 days (63%)
Skipped: 1 days (3%)

🛁 Baths done: 4/5 weeks
████████░░ 80% done
Missed: 1 weeks (20%)
Skipped: 1 weeks (20%)
```

The count for each daily chore starts on the first day that chore has a checklist.
Days before that day do not count as missed.

## Setup

### 1. Create the bot (Telegram)
1. Open **@BotFather** > `/newbot` > pick a display name and a username ending in `bot`.
2. Copy the token it gives you (`1234567890:AAF...`): this is `TELEGRAM_BOT_TOKEN`.
3. Optional: `/setcommands` > pick your bot > paste:
   ```
   status - Completion stats for each chore
   bowls - Bowl checklist for today, or a given YYYY-MM-DD
   leetcode - LeetCode checklist for today, or a given YYYY-MM-DD
   bible - Bible checklist for today, or a given YYYY-MM-DD
   bath - Bath checklist for this week, or the week of a given YYYY-MM-DD
   help - List all commands
   id - Show chat id
   ```

### 2. Deploy to Vercel
1. Push this repo to GitHub, then [vercel.com/new](https://vercel.com/new) > import it.
2. Framework preset **Other**; leave Build / Output / Install commands empty.
3. Add environment variables (Production is enough), then **Deploy**:

| Key                       | Value                                                        |
|---------------------------|--------------------------------------------------------------|
| `TELEGRAM_BOT_TOKEN`      | from BotFather                                               |
| `TELEGRAM_WEBHOOK_SECRET` | any random string: `openssl rand -hex 16`                   |
| `TELEGRAM_CHAT_ID`        | leave empty for now (step 5)                                 |
| `TZ_OFFSET_HOURS`         | `8` for Singapore (`-4` NY summer, etc.)                     |
| `LEFTHOOK`                | `0`: skips git-hook install during Vercel's `npm install`   |
| `CRON_SECRET`             | any random string: `openssl rand -hex 16`                   |

`CRON_SECRET` is **not** created by Vercel: you must add it yourself. Vercel then sends it as `Authorization: Bearer <CRON_SECRET>` on every cron call; without it the cron endpoints answer 401 and no reminder is sent.

### 3. Database (Turso, free)
Vercel project > **Storage** > Browse Marketplace > **Turso Cloud** > create DB.
- Region: match your Vercel function region (Hobby default is US East / `iad1`).
- Connect to project: environment **Production**, no DB branches, **prefix `TURSO`** (the code reads `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`).
- Redeploy: **Deployments > ⋯ > Redeploy** so the new vars are picked up.

Tables are created automatically on first use. On a database that predates the
Skip button, the `skipped` columns are added in place on first use, keeping
existing history.

### 4. Register the webhook
```bash
curl "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook?url=https://<PROJECT>.vercel.app/api/webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>"
```
Expect `{"ok":true, ... "Webhook was set"}`.

### 5. Lock the bot to you
1. Open your bot in Telegram, press Start, send `/id` > it replies with a number.
2. Vercel > **Settings > Environment Variables** > edit `TELEGRAM_CHAT_ID` > paste it.
3. Redeploy again.

### 6. Verify
- `/bowls` > the checklist appears. Each tap toggles ✅. The message gets 🎉 when all items are done, or ⏭️ when you skip the day. `/leetcode`, `/bible`, and `/bath` work the same way.
- `/bowls 2026-08-18` > that day's checklist, headed with its date.
- `/status` > stats; `/help` > command list.
- Vercel > **Settings > Cron Jobs** lists `/api/cron/bowls`, `/api/cron/leetcode`, `/api/cron/bible`, and `/api/cron/bath`; use *Run* there to fire one manually.
- Problems? Check **Logs** for `/api/webhook`: a 401 means the webhook secret doesn't match; no logs at all means the webhook URL is wrong.

## Lost or leaked secrets? Rotate them

**Bot token**: BotFather > `/mybots` > pick the bot > **API Token** > **Revoke current token**. The old token stops working immediately; copy the new one into Vercel (`TELEGRAM_BOT_TOKEN`), redeploy, then re-run the `setWebhook` curl from step 4 with the new token (revoking clears the webhook).

**Webhook secret**: it's just a string you invented, so make a new one (`openssl rand -hex 16`), update `TELEGRAM_WEBHOOK_SECRET` in Vercel, redeploy, then re-run the `setWebhook` curl with the new `secret_token`. Until both sides match, the bot returns 401 and ignores messages.

**Chat id**: not secret; just send `/id` again. Note it only answers your locked chat, so from another account you'd first clear `TELEGRAM_CHAT_ID`.

**Turso token**: Vercel > Storage > the DB > regenerate / reconnect; it rewrites `TURSO_AUTH_TOKEN` for you. Redeploy.

## Reminder times (`vercel.json`, UTC only)
Set for Singapore (UTC+8): `0 1 * * *` = 9 AM daily (bowls, leetcode, bible), `0 1 * * 6` = Sat 9 AM (bath). Free-plan crons fire within the hour.

## Add a daily chore

A new daily chore uses the same pattern as the bible chore. Commit `ce32ae3`
adds the Quant chore with this pattern. To add a chore, change these files:

1. `api/lib/db.js`: in `ensureSchema`, add a table with `date`, `done`, and `skipped` columns. Export a getter and a toggle that call `getDaily` and `toggleDaily`.
2. `api/lib/db.js`: in `getStats`, add a first-date query and a `columnStats` call. Return the result.
3. `api/lib/keyboard.js`: add a keyboard with a done button and a skip button.
4. `api/cron/<chore>.js`: copy `api/cron/bible.js`. Change the getter, the keyboard, and the message text.
5. `vercel.json`: add the cron path and its UTC schedule.
6. `api/webhook.js`: add a branch in `handleCallback`, a `/<chore>` command, two lines in `HELP`, and a section in `handleStatus`.
7. `test/webhook.test.js`: add the new commands to the `/help lists every command` test.
8. BotFather: send `/setcommands` again with the new command.

## Development

```bash
npm install        # also installs the git pre-commit hook (lefthook)
npm test           # unit tests (Node built-in runner, in-memory DB, mocked Telegram)
npm run lint       # Biome lint + format check
npm run fix        # Biome auto-fix
npm run check      # lint + test: same as the pre-commit hook
```

Tooling: [Biome](https://biomejs.dev) for lint/format (`biome.json`) and [lefthook](https://lefthook.dev) for git hooks (`lefthook.yml`). The pre-commit hook formats staged files and runs the tests; bypass once with `git commit -n`.
