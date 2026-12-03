# Runbook: Daily Progress Logger

Operator guide for **DailyProgressTracker** — setup, configuration, daily use, and maintenance. Written for a beginner who has not touched this project before.

| | |
|---|---|
| Spreadsheet | [DailyProgressTracker](https://docs.google.com/spreadsheets/d/1NHSu_IvUWXnNJqyEbqnAydQ4joftWk6DP68RPQRgMX4/edit) |
| Spreadsheet ID | `1NHSu_IvUWXnNJqyEbqnAydQ4joftWk6DP68RPQRgMX4` |
| Apps Script ID | `1SbZPWZVEXklZ7xlFhsGMI6AelcAkfkllyLuZ-pBh2sjFlZZ6NMmpEB_g` |
| Default GCP project | `984576077062` (do not switch away) |
| Timezone | `Asia/Kolkata` |
| Chrome / Chat account | `dr.jayaram@arcaai.com` |
| Local code | this repo → `src/` |

Agents and developers should also read [AGENTS.md](../../AGENTS.md) and [ADR-001](../decisions/0001-keep-default-gcp-project.md).

---

## Contents

1. [What this system does](#1-what-this-system-does)
2. [Hard rules (read once)](#2-hard-rules-read-once)
3. [Prerequisites](#3-prerequisites)
4. [Setup from scratch](#4-setup-from-scratch)
5. [Configure Google Chat webhooks](#5-configure-google-chat-webhooks)
6. [Configure Team, membership, and reminders](#6-configure-team-membership-and-reminders)
7. [Configure schedules and triggers](#7-configure-schedules-and-triggers)
8. [Configure OpenRouter weekly summaries](#8-configure-openrouter-weekly-summaries)
9. [Day-to-day use](#9-day-to-day-use)
10. [Manual Chat lookups](#10-manual-chat-lookups)
11. [Menu reference](#11-menu-reference)
12. [Sheet contracts](#12-sheet-contracts)
13. [How posts decide what to send](#13-how-posts-decide-what-to-send)
14. [Weekly roll-up and LLM behavior](#14-weekly-roll-up-and-llm-behavior)
15. [Maintenance checklist](#15-maintenance-checklist)
16. [Failure modes](#16-failure-modes)
17. [Out of scope](#17-out-of-scope)
18. [Appendix — current space ids and Chat user ids](#18-appendix--current-space-ids-and-chat-user-ids)

---

## 1. What this system does

Each team member has a personal tab in the spreadsheet. They log a daily row (date, summary, hours, blockers, tomorrow’s plan, and an optional GitHub issue cell) and pick a **Space** from a dropdown.

On a schedule (Asia/Kolkata):

| When (default) | What happens |
|---|---|
| Weekdays ~18:00 | Reminder in each Chat space for people who are checked on the Reminder Matrix and have not logged today for that space. No reminder email is sent. |
| Every day ~19:00 | Today’s rows are posted to Google Chat, split by the Space column (only spaces with a webhook). Saturday, Sunday, and a holiday are included when that date is today. Recognized GitHub issue URLs are included on the summary line. |
| Every hour | Today’s **GitHub Issues** cells are rewritten to linked issue numbers. This does not post to Chat. The 19:00 post and the Monday roll-up format again before they read the sheet. |
| Monday ~09:00 | The script writes the previous Monday–Sunday week to **Weekly Rollup**. Each space with a webhook gets one summary of short bullets. A long week is split so the reply is not cut off. A stored summary that was cut off, that repeats each log as On <date>, <name>, or that is still the daily lines, is generated again. A member still missing is added as bullets from that member's rows. If every model fails, that space gets one bullet per logged item, not the daily lines. Last week’s GitHub issue cells are formatted first. Those URLs are not part of the Monday message. |

The script never calls the Google Chat API. It posts only through **incoming webhooks** stored as Script Properties. Slack code exists but does not send (`SLACK_ENABLED = false`).

---

## 2. Hard rules (read once)

1. Stay on the **default** Apps Script Cloud project. Do not use **Project Settings → Google Cloud Platform project → Change project**.
2. `.clasp.json` may contain only `scriptId` and `rootDir`. Never add `projectId`.
3. Do not run `clasp run-function`, `clasp setup-logs`, `clasp enable-api`, `clasp open-api-console`, or `clasp open-credentials-setup`.
4. Do not enable the Google Chat API on this script or any other Cloud project as a workaround.
5. Never paste webhook URLs, OpenRouter keys, or other Script Property **values** into the repo, sheet cells, docs, or Chat.
6. Do Chat / sheet work in Chrome as `dr.jayaram@arcaai.com` (not `jayaramhnambiar@gmail.com`).
7. Do not spam live Chat with test messages. A PRJ_VOX test already landed on 2026-09-25. Prefer dry verification when possible.
8. Do not call `setDataValidation` on Team column **E (Spaces)** — that destroys the multi-select chip dropdown. Only copy the existing rule with `applyTeamSpacesDropdown_`.

---

## 3. Prerequisites

| Need | Notes |
|---|---|
| Node.js | LTS is fine. Used for `npm install`, `npm test`, and clasp. |
| This repo | Local clone of Daily Progress Logger. |
| clasp login | `npx clasp --auth .clasprc.json --user arca login` as `dr.jayaram@arcaai.com`. Credentials land in `.clasprc.json` in this folder (gitignored). `npm run pull` and `npm run push` use that same file. |
| Spreadsheet access | Edit rights on DailyProgressTracker. |
| Google Chat | Membership in the project spaces you will configure. |
| OpenRouter (optional) | Free-tier account + API key if you want LLM weekly summaries. |

---

## 4. Setup from scratch

The Apps Script project and spreadsheet already exist. This checkout does **not** create a second script. “From scratch” means a new machine or a new operator bringing the local workspace online and confirming the live sheet is healthy.

### 4.1 Install local tools

In PowerShell, from the repo root:

```powershell
cd "C:\Users\jayar\Documents\Daily Progress Logger"
npm install
npx clasp --auth .clasprc.json --user arca login
```

Sign in as `dr.jayaram@arcaai.com`. Then:

```powershell
# Confirm .clasp.json has only scriptId and rootDir — no projectId
Get-Content .clasp.json

npm run pull
npm test
```

Check: `npm test` prints a pass. `.clasp.json` still has no `projectId`.

### 4.2 Confirm the live script and Cloud project

1. Open the [spreadsheet](https://docs.google.com/spreadsheets/d/1NHSu_IvUWXnNJqyEbqnAydQ4joftWk6DP68RPQRgMX4/edit) as `dr.jayaram@arcaai.com`.
2. **Extensions → Apps Script**. The URL must contain script id `1SbZPWZVEXklZ7xlFhsGMI6AelcAkfkllyLuZ-pBh2sjFlZZ6NMmpEB_g`.
3. Click the gear (**Project Settings**). Under **Google Cloud Platform (GCP) Project**, it must still be the **default** Apps Script project (number `984576077062`). If you see a standard project you chose yourself, **stop** — do not click Change project. See [ADR-001](../decisions/0001-keep-default-gcp-project.md).

Check: editor files include `Code.gs` / `logic` content with `SLACK_ENABLED = false`, and the manifest lists spreadsheet, mail, external_request, and scriptapp scopes only (no Chat API scopes).

### 4.3 Push code after local edits

Whenever you change `src/`:

```powershell
npm test
node --check src/Code.js
node --check src/logic.js
npm run push
```

If clasp prints `Skipping push` after an `oauthScopes` change in a non-TTY session:

```powershell
npx clasp --auth .clasprc.json --user arca push --force
```

That is clasp force, not git force. Push/pull do **not** change Script Properties, triggers, or sheet cells. After a push, reload the spreadsheet and run **Format today’s GitHub issues** once, or **Apply schedules from sheet**. Either installs `formatGithubIssues_trigger` every hour. The push itself does not create it. The daily post and the Monday roll-up install that hourly trigger when it is missing.

### 4.4 Reload the spreadsheet menu

Reload the spreadsheet tab. The **Daily Progress** menu should appear. If Google asks for authorization, approve as `dr.jayaram@arcaai.com`.

Continue with sections 5–8 as needed. On a healthy production sheet, webhooks and roster are already filled; you mainly verify and optionally set OpenRouter.

### 4.5 First-time sheet bootstrap (only if sheets are empty)

If Team / Chat Spaces / member tabs are missing or empty (unusual for this production sheet):

1. **Daily Progress → Bootstrap roster, spaces & sheets** (or run `provisionRosterSpacesAndSheets` from the Apps Script editor — preferred for the first headless run because it does not call `getUi()`).
2. **Sync member sheets**.
3. **Sync reminder matrix**.
4. Fill Team column **E Spaces** (see [§6](#6-configure-team-membership-and-reminders)).
5. **Apply Team spaces to reminder matrix**.
6. Set webhooks ([§5](#5-configure-google-chat-webhooks)).
7. **Apply schedules from sheet** ([§7](#7-configure-schedules-and-triggers)).
8. Optionally configure OpenRouter ([§8](#8-configure-openrouter-weekly-summaries)).

---

## 5. Configure Google Chat webhooks

Webhook URLs are **secrets**. They live only in Script Properties. The sheet stores the **property name** (Chat Spaces column C), never the URL.

### 5.1 Create a webhook in Chat

1. In Chrome, sign in as `dr.jayaram@arcaai.com` and open [Google Chat](https://chat.google.com/).
2. Open the project space (header name must match Chat Spaces column A exactly).
3. Open management: `https://chat.google.com/app/management/<SPACE_ID>` (see [§10.1](#101-read-a-space-id)).
4. Left menu → **Apps & integrations** → **Incoming webhooks** → **Add**.
5. Name: `Daily Progress`. Save. Copy the URL (looks like `https://chat.googleapis.com/v1/spaces/SPACE_ID/messages?key=...&token=...`).
6. Confirm the `SPACE_ID` inside the URL matches Chat Spaces column B for that row. If not, delete the webhook and recreate it in the correct space.

Do **not** create a second Daily Progress webhook in a space that already has one.

### 5.2 Store the URL

| Space | Chat Spaces column C | How to save |
|---|---|---|
| PRJ_VOX | `GOOGLE_CHAT_WEBHOOK_URL` | Spreadsheet → **Daily Progress → Set Chat webhook…**. Paste URL → OK. |
| Any other space | e.g. `GOOGLE_CHAT_WEBHOOK_LAB_STATUS_NOTICE` | **Extensions → Apps Script → Project Settings (gear) → Script properties → Add script property**. Property = column C exactly. Value = full URL. Save. |

After the property exists, run **Post today's updates now** (with a today row tagged to that space) or wait for `readConfiguredSpaces_` on the next post — it checks column D (**Configured**) when the property has a value.

### 5.3 Test carefully

- PRJ_VOX: **Test Chat webhooks** (one message). Prefer not to repeat if a recent test already landed.
- Other spaces: put a today row on a member tab with Space = that name, then **Post today's updates now**, and read that Chat space.

All nine project spaces already have webhooks as of 2026-09-25. Add another only when a new space is added to Chat Spaces.

---

## 6. Configure Team, membership, and reminders

### 6.1 Team columns

| Column | Header | Purpose |
|---|---|---|
| A | Name | Full name. Sanitized form = personal tab name. |
| B | Slack | Unused while Slack is off. Keep existing values. |
| C | Email | Identity key for the Chat mention. Reminder email is not sent. |
| D | Chat | `<users/NUMERIC_ID>` so Chat can ping them. Blank → bold name only. |
| E | Spaces | Multi-select chip dropdown of Chat Spaces names. Comma-separated under the hood. Source of truth for who belongs where. |

There is **no** Remind column on Team. Who is reminded lives on **Reminder Matrix**.

### 6.2 Add or update a member

1. **Add or update member** (name, then email), or edit Team by hand (match existing rows by **email**, not first name). The menu fills Chat (D) from `CHAT_USER_IDS` when the email is in that map. A blank email on update keeps the existing email. A valid `<users/DIGITS>` cell is kept when the email is not in the map. The menu does not ask you to paste a user id.
2. **Sync member sheets** if you edited Team by hand, so their personal tab exists with headers and Space dropdown. **Add or update member** already syncs that tab.
3. If the alert says column D was left blank, add the id to `CHAT_USER_IDS` — see [§10.3](#103-read-a-persons-chat-user-id) — then run **Add or update member** again or **Bootstrap roster, spaces & sheets**.
4. Set Spaces (E) with the chip dropdown.
5. **Sync reminder matrix**, then check the boxes for spaces they should be reminded in.
6. **Apply Team spaces to reminder matrix** so non-member cells go blank.

### 6.3 Update who belongs in which space

1. On **Team**, click a Spaces cell and add/remove chips (options come from `Chat Spaces!A2:A`).
2. For a bulk audit from Chat: open each `https://chat.google.com/app/management/<SPACE_ID>` as `dr.jayaram@arcaai.com` → **Copy member emails** → keep only `@arcaai.com` addresses that are on Team → align column E.
3. Run **Apply Team spaces to reminder matrix**. That sets Script Property `SPACE_ACCESS_SYNCED=1` and blanks matrix cells for spaces the person is not in. Existing checks stay where they remain a member.
4. Spot-check **Reminder Matrix**.

Apps Script cannot turn on “Allow multiple selections”. That flag was set in the Sheets UI. Never recreate column E validation with `setDataValidation`.

### 6.4 Reminder Matrix

- Column A = member name; later columns = one checkbox per Chat space.
- Checked = remind this person in that space when they have no today summary for that space.
- **Sync reminder matrix** adds people/spaces unchecked, keeps existing checks, drops people who left Team.
- After **Apply Team spaces to reminder matrix**, non-member cells are blank (no checkbox).

---

## 7. Configure schedules and triggers

### 7.1 Schedules sheet

| Job | Default Days | Hour | Minute | Handler |
|---|---|---|---|---|
| Reminder | Mon–Fri | 18 | 0 | `sendReminder_trigger` |
| Daily post | Every day | 19 | 0 | `postDailyUpdatesToChat_trigger` |
| Weekly roll-up | Mon | 9 | 0 | `weeklyRollup_trigger` |
| Space access | Mon–Fri | 8 | 0 | `refreshSpaceAccess_trigger` |

Apps Script only accepts minutes **0, 15, 30, 45**, and may start up to ~15 minutes from that minute. The job also checks the Days cell at run time.

**Space access** only reapplies Team column E to the Reminder Matrix. It cannot read Google Chat membership. Leave it **uninstalled** (Enabled = FALSE, then Apply) unless you intentionally want a weekday 08:00 reapply of column E.

### 7.2 Install or change triggers

| Goal | Action |
|---|---|
| Change one job | Edit the **Schedules** sheet (days / hour / minute / Enabled). |
| Apply the whole sheet | **Apply schedules from sheet** |
| Disable one job | Uncheck Enabled on that row → **Apply schedules from sheet** |
| Remove old Slack 20:30 trigger | Slack-only cleanup (Apply schedules from sheet also deletes the old Slack trigger) |

**Apply schedules from sheet** installs `formatGithubIssues_trigger` to run every hour. That job is not a row on the Schedules sheet. Apply deletes the previous copy of that same trigger before it creates a new one. **Format today’s GitHub issues**, the daily post, and the Monday roll-up install the same hourly trigger when it is missing, and they leave the other clock triggers alone.

Check: **Extensions → Apps Script → Triggers** (clock icon) lists the expected handlers in Asia/Kolkata. The hourly GitHub issue trigger is in that list after you apply schedules.

### 7.3 Run jobs immediately (ignore day list)

- **Post today's updates now**
- **Format today’s GitHub issues**
- **Send reminders now**
- **Run weekly roll-up now**
- **Apply Team spaces to reminder matrix**

---

## 8. Configure OpenRouter weekly summaries

Optional. Without a key, Monday posts still work: each configured space receives the **member week text** (collated posts for that space).

### 8.1 What you get

When configured and enabled:

1. For each Chat space that has a webhook **and** at least one previous-week member update tagged to that space…
2. The script calls OpenRouter (`UrlFetchApp` only — stays on default GCP).
3. Primary free model, then fallback free model.
4. Chat receives one summary of short bullets. A cut-off reply is summarized again in smaller groups. The script appends a member only when that name is still missing.
5. Summaries are stored on sheet **Weekly Space Summaries**. A complete summary is reused on re-runs. A cell that contains `…[truncated]` or misses a member is generated again.
6. If every free model fails (or returns empty), Chat gets that space’s member week text **unchanged**.

Spaces with **no** previous-week member content for that space are skipped entirely: no LLM call (saves free-tier tokens), no Chat post, no Weekly Space Summaries row. The LLM input uses the member’s name and tags each post with `[YYYY-MM-DD]` (sorted ascending). It keeps one member in one model call. Outcomes stay in date order. Saturday, Sunday, and holidays in the source are included.

### 8.2 Get a free-tier API key

1. Open [https://openrouter.ai/](https://openrouter.ai/) and create / sign in to an account on the **free** plan.
2. Create an API key in the OpenRouter dashboard.
3. Do not paste the key into git, docs, sheet cells, or Chat.

### 8.3 Save the key in Apps Script (recommended)

1. Open the spreadsheet as `dr.jayaram@arcaai.com`.
2. **Daily Progress → Set OpenRouter API key**.
3. Paste the key → OK.
4. Leave the prompt blank and OK if you want to **clear** the key (LLM summaries stop; member-text fallback remains).

**Set OpenRouter API key** also writes Script Property `OPENROUTER_MODEL` to the free defaults and sets `OPENROUTER_ENABLED` to `1` if it was missing.

### 8.4 Script Properties reference

| Property | Required? | Meaning |
|---|---|---|
| `OPENROUTER_API_KEY` | Yes, for LLM | Secret. Set via **Set OpenRouter API key**. |
| `OPENROUTER_MODEL` | No | Comma-separated free model ids. **`:free` ids and `openrouter/free` are used.** Default: `google/gemma-4-31b-it:free,google/gemma-4-26b-a4b-it:free`, then the `openrouter/free` router. Paid ids are ignored. Retired ids `meta-llama/llama-3.3-70b-instruct:free`, `deepseek/deepseek-v4-flash:free`, and `qwen/qwen3.8-27b:free` are skipped even when this property still lists them. |
| `OPENROUTER_ENABLED` | No | Default on when key exists. Set to `0`, `false`, `off`, or `no` to disable LLM without deleting the key. |

To edit properties by hand: **Extensions → Apps Script → Project Settings → Script properties**.

Example free model list (safe to store; not a secret):

```text
google/gemma-4-31b-it:free,google/gemma-4-26b-a4b-it:free
```

### 8.5 Disable LLM without deleting the key

Add or edit Script Property:

| Property | Value |
|---|---|
| `OPENROUTER_ENABLED` | `0` |

Weekly posts continue with member-text fallback only.

### 8.6 Verify without spamming every space

1. Confirm `OPENROUTER_API_KEY` is set (**Set OpenRouter API key**).
2. Prefer waiting for Monday ~09:00, **or** run **Run weekly roll-up now** once when you intentionally want live posts.
3. Check **Weekly Space Summaries** for new LLM Summary rows.
4. Read one Chat space that had previous-week content. Expect one member section, with outcomes in date order, when the model succeeded. Saturday and Sunday stay with that member. A member is not split across two Chat messages. Expect that member's week text only when the name is still missing after the summary calls. Do not expect `…[truncated]` followed by raw notes.
5. Apps Script → **Executions**: look for OpenRouter HTTP errors if a space fell back to one sentence per logged outcome.

Re-running weekly roll-up reuses a stored summary that names every member and does not contain `…[truncated]`. A cut-off or incomplete cell is generated again. Clearing the matching **Weekly Space Summaries** row also forces a fresh LLM call on the next run (when enabled). A re-run posts again to every space that had rows that week.

### 8.7 Free-tier model policy

| Order | Model id | Role |
|---|---|---|
| 1 | `google/gemma-4-31b-it:free` | Primary summarizer |
| 2 | `google/gemma-4-26b-a4b-it:free` | Fallback if primary fails or returns empty content |
| 3 | `openrouter/free` | Router over whatever OpenRouter currently offers for free |
| 4 | _(none)_ | Post that space’s collated member updates as-is |

Requests send `reasoning.effort: none`. A stored `OPENROUTER_MODEL` that still names the retired Llama 3.3, DeepSeek V4 Flash, or `qwen/qwen3.8-27b:free` ids does not call those ids. **Set OpenRouter API key** rewrites the property to the current defaults. The **Daily post** reads each member sheet once, then posts. It does not call OpenRouter. It runs on Saturday, Sunday, and a holiday when that date is today.

If you change `OPENROUTER_MODEL`, keep only `:free` ids. After changing models by hand, you can re-run **Set OpenRouter API key** (paste the same key) to reset the list to code defaults.

---

## 9. Day-to-day use

### For each member

Log the row before 19:00 Asia/Kolkata on that calendar day. Saturday, Sunday, and a holiday count.

1. Open your personal tab.
2. The tab name must match your name on Team.
3. Add one row for today.
4. Set Date to today.
5. Write a Summary.
6. Hours, Blockers, Tomorrow Plan, and GitHub Issues are optional.
7. To attach GitHub issues, paste one or more issue URLs into **GitHub Issues**. Separate them with a comma, a space, a new line, a semicolon, or a pipe. Leave the cell blank when the work has no GitHub issue.
8. Use an issue-page URL such as `https://github.com/owner/repo/issues/123`, or a project-board URL that contains `issue=owner|repo|123` (the `|` may be written as `%7C`). A project link that only has `itemId` is left as pasted.
9. Recognized URLs become the issue numbers, each linked to the issue. Hover the **GitHub Issues** header for the same instructions.
10. Set Space from the dropdown.
11. Use the exact Chat space name.
12. Leave the row saved before 19:00.

The 19:00 job reads Team. Then it reads each personal tab.
It keeps a row only when all three are true.

- Date is today in Asia/Kolkata.
- Summary is not empty.
- Space equals the Chat space name.

A blank **GitHub Issues** cell still posts. When the cell has recognized issue URLs, the daily Chat line adds `Issues:` and those full URLs after blockers. The Monday roll-up formats last week’s issue cells and does not put those URLs in the Monday Chat message.

A blank Space posts to no space.
A row saved after 19:00 waits for the next scheduled Daily post day. The default is the next calendar day, including Saturday and Sunday.
A past date is not in that 19:00 post.
Monday 09:00 reads the previous Monday through Sunday.
A row added after that Monday job is not in that week post.
**Run weekly roll-up now** posts that week to Chat again.
Run it only when you want a second Chat post.

A blank or invalid Space on a today row shows a toast.
That row does not post.
That row does not clear a reminder.

### For an operator

| Task | Action |
|---|---|
| Someone joined a Chat space | Update Team column E. Then run **Apply Team spaces to reminder matrix**. |
| New project space | Add a Chat Spaces row. Create the webhook. Save it with **Set Chat webhook…**. Fill Team column E. Run **Sync reminder matrix**. |
| Change a clock time | Edit the Schedules sheet. Then run **Apply schedules from sheet**. |
| Code was pushed | Reload the sheet. Run **Apply schedules from sheet** so the hourly GitHub issue trigger exists. A clasp push does not install triggers. |
| Disable LLM summaries | Set `OPENROUTER_ENABLED` to `0`. Or clear the key with **Set OpenRouter API key**. |
| A space got no post | Check Configured, the webhook property, the Space cell, and Executions. |

---

## 10. Manual Chat lookups

Do this in Chrome as `dr.jayaram@arcaai.com`. Another profile (`jayaramhnambiar@gmail.com`) is a different Chat account — ids will not match.

Before every lookup:

1. Open https://chat.google.com/
2. Check the avatar → account must be `dr.jayaram@arcaai.com`

| What you hold | Looks like | Where it goes |
|---|---|---|
| Space id | `AAQA-0Z41U4` | Chat Spaces column B |
| Person id | `user/human/1055…` | Digits only, as `<users/1055…>` in Team column D |
| Webhook URL | `https://chat.googleapis.com/v1/spaces/…?key=…&token=…` | Script Property only |

Ignore DMs and meeting conversations (e.g. `Daily Catchup (HOPE) - Sep 24`).

### 10.1 Read a Space id

1. Open the space from the left **Spaces** list. Trust the **header** name (tab title can be stale).
2. Address bar examples:
   - `https://chat.google.com/room/AAQA-0Z41U4/...` or
   - `https://chat.google.com/app/chat/AAQA-0Z41U4`
   - `https://chat.google.com/app/management/AAQA-0Z41U4`
3. Space id = last path segment starting with `AAQA…`. No `?key=` / `token=`.
4. Paste into Chat Spaces column B for the row whose column A matches the header exactly.

### 10.2 Create and store a webhook

See [§5](#5-configure-google-chat-webhooks).

### 10.3 Read a person’s Chat user id

Chat hides the id in an HTML attribute. Prefer the members table (includes email).

Example attributes:

```text
data-member-id="user/human/105560557556056333545"
data-name="Karan Mohan"
data-hovercard-id="karan@arcaai.com"
```

Team column D stores:

```text
<users/105560557556056333545>
```

Steps:

1. Open `https://chat.google.com/app/management/<SPACE_ID>`. The **Members** table lists **Name**, **Email**, and **Role**. It does not show a user id.
2. Scroll until the person’s name and email are visible.
3. `Ctrl+Shift+I` → `Ctrl+Shift+C` → click the **row** (name, email, or role). If the selected node is only the name text, select its parent `div`.
4. On that row, read `data-member-id="user/human/DIGITS"` and `data-hovercard-id` (the email). These are HTML attributes, not cells in the table.
5. Match `data-hovercard-id` to Team column C.
6. Copy the digits after `user/human/` into Team D as `<users/DIGITS>`.

Do not put `user/human/...` or the email in column D. A bare number is accepted by `normalizeChatMention_` and rewritten to `<users/...>`.

`fillChatMentions_` fills blank cells from the `CHAT_USER_IDS` map in `src/Code.js` and does not overwrite an existing `<users/…>` cell. **Add or update member** uses the same map for the email you enter, and keeps an existing `<users/DIGITS>` value when the email is not in the map.

Ids already collected are in the [appendix](#182-chat-user-ids-already-collected).

---

## 11. Menu reference

The custom menu name is **Daily Progress**.
`onOpen` builds it when you open the workbook.
Reload the workbook after `npm run push`.
The reload loads the new menu.

Open the workbook in Chrome as `dr.jayaram@arcaai.com`.
Click **Daily Progress**.
Each item below names the Apps Script function.
Cancel on any prompt stops that item.
A prompt does not change the sheet until you click OK.

The menu does not call the Google Chat API.
Posts use incoming webhooks only.

### 11.1 Add or update member

Function: `addOrUpdateMember`.

Use this item to add one member.
Use it again to change that member's name or email.

1. Click **Add or update member**.
2. Type the full name.
3. Click OK.
4. Type the `@arcaai.com` email.
5. Click OK.

A blank name stops the item.
The script matches the name on Team.
A match updates that row.
A new name adds a row.
The script fills Chat from `CHAT_USER_IDS` when the email is in that map.
The script keeps an existing `<users/DIGITS>` value when the email is not in the map.
A blank Chat cell stays blank when the email is not in the map.
The script creates the personal tab when it is missing.
The script adds the Space dropdown on that tab.
The script syncs the Reminder Matrix.
An update does not change the Slack cell.
The item does not ask you to paste a Chat user id.
Set Spaces in column E after this item.
Then run **Apply Team spaces to reminder matrix**.

### 11.2 Sync member sheets

Function: `syncMemberSheets`.

Use this item after you edit Team by hand.

1. Click **Sync member sheets**.
2. Read the alert.
3. The alert states how many tabs the script synced.

The script reads each name on Team.
It creates a missing personal tab.
It writes a header cell only when that cell is wrong.
It writes **GitHub Issues** in column G, with the header note and wrap, when that header is missing.
It does not delete tabs.
It does not clear body rows.
It sets the date format on column A.
It sets the Space dropdown on column F.
**Add or update member** already syncs that one tab.

Use this item to add the GitHub Issues column on every existing member tab after a code push:

1. Reload the spreadsheet as `dr.jayaram@arcaai.com`.
2. Click **Sync member sheets**.
3. Read the alert. It counts member sheets and says no data was cleared.
4. Open a member tab. Column G is **GitHub Issues**. Hover that header for the paste instructions.
5. Run **Apply schedules from sheet** once so the hourly formatter exists.

### 11.3 Bootstrap roster, spaces and sheets

Function: `provisionRosterFromMenu`.
The function calls `provisionRosterSpacesAndSheets`.

Use this item on an empty workbook.
Use it again when the built-in roster must exist.

1. Click **Bootstrap roster, spaces & sheets**.
2. Wait for the alert.

The script adds each `ROSTER` email that is missing.
It does not delete extra Team rows.
It writes the roster name onto a matching email row.
It creates Chat Spaces rows for the nine project spaces.
It fills a blank Chat cell from `CHAT_USER_IDS`.
It does not replace an existing `<users/DIGITS>` cell.
It syncs the Reminder Matrix.
It creates personal tabs.
It writes default rows on Schedules when that sheet is empty.
It does not install the Space access trigger unless that Schedules row is enabled.

`ROSTER` includes Konduka Sanjali (`sanjali@arcaai.com`).

### 11.4 Set Chat webhook…

Function: `setGoogleChatWebhookForSpace`.

Use this item when a space needs a webhook.
Do not paste the URL into the sheet or into git.

1. Open the Chat space.
2. Open Apps & integrations.
3. Open Incoming webhooks.
4. Copy the webhook URL.
5. Click **Set Chat webhook…**.
6. Type the exact name from Chat Spaces column A.
7. Click OK.
8. Paste the URL.
9. Click OK.

The script stores the URL as that row's Script Property.
It rejects a URL whose space id differs from column B.
It refreshes the Configured column.
The alert names the property.
The property value stays out of the sheet.

### 11.5 Test Chat webhooks

Function: `testAllGoogleChatWebhooks`.

This item posts one test message to each configured space.
Use it only when you intend those live posts.
A test already landed in PRJ_VOX on 2026-09-25.

1. Click **Test Chat webhooks**.
2. Read the alert.
3. The alert lists OK or Failed for each space.
4. Open a Failed space in Chat only if you need the error text.

A space with no webhook property is not in the test.
A Failed line means that webhook did not accept the post.

### 11.6 Post today’s updates now

Function: `postDailyUpdatesToChat`.

This item runs the 19:00 job at once.
It posts to live Chat spaces.
Use it when you want today's post before 19:00.
Do not use it to replay a past day.

1. Check that each wanted row has today's date.
2. Check that Summary is not empty.
3. Check that Space matches the Chat space name.
4. Click **Post today’s updates now**.
5. Read the alert.
6. Open the Chat space and read the post.

The script reads each Team member's tab once.
It groups lines by the Space cell.
It posts only to spaces whose webhook is set.
A space with no matching rows gets no message.
The job does not use the Reminder Matrix.
The job does not call OpenRouter.

The keep test in `postDailyUpdatesToChat_` is:

```javascript
if (item.date !== today || !item.summary || !item.space) return;
```

`today` is the script date in Asia/Kolkata.
`item.summary` is the trimmed Summary cell.
`item.space` is the trimmed Space cell.
A blank GitHub Issues value does not remove the row.

The daily summary line can also end with ` • Issues: ` and the canonical GitHub URLs. A blank issue cell leaves the line unchanged.

### 11.6a Format today’s GitHub issues

Function: `formatTodaysGithubIssues`.

This item rewrites today’s **GitHub Issues** cells on every member tab.
It does not post to Chat.

1. Open the member tab.
2. Paste GitHub issue URLs into **GitHub Issues**, or leave the cell blank.
3. Click **Format today’s GitHub issues**.
4. Read the alert. It counts member sheets, not issue links.

Recognized cells show the issue numbers, separated by commas, and each number is a link.
A blank cell stays blank.
Text that is not a GitHub issue URL stays as typed.
The same rewrite runs every hour, again at the start of **Post today’s updates now**, and for the previous Monday–Sunday week at the start of **Run weekly roll-up now**. Those three runs install the hourly trigger when it is missing. Column G is plain text so `9, 10` stays two links. Sheets would otherwise store that text as 10 September and drop both links.

An issue page looks like `https://github.com/ArcaAI/project-hope/issues/8`.
A project-board link also counts when its query contains `issue=ArcaAI|project-hope|8` or the `%7C` encoding of those pipes.
Both become `https://github.com/arcaai/project-hope/issues/8`.
Separate several URLs with a comma, a space, a new line, a semicolon, or a pipe.
A project link that only contains `itemId` stays as pasted, because it does not include the repository or the issue number.
The same instructions sit in the note on the **GitHub Issues** header. Hover that header in the sheet.

### 11.7 Send reminders now

Function: `sendReminderNow`.
The function calls `sendReminder_`.

This item posts reminders to live Chat.
It does not send email.

1. Click **Send reminders now**.
2. Read the alert.
3. Open the Chat space if you need the reminder text.

A person is in a space reminder only when both are true.

- The Reminder Matrix cell for that space is checked.
- That person has no today row for that space.

A today row needs a non-empty Summary and a matching Space.
The Chat text and the email name the Daily post time from Schedules.
The default time is 19:00 IST.

### 11.8 Run weekly roll-up now

Function: `runWeeklyRollupNow`.
The function calls `weeklyCollatePreviousWeek_`.

This item writes Weekly Rollup.
It posts the previous week to each configured Chat space.
A second run posts that week again.
Run it only when you want that live post.

1. Click **Run weekly roll-up now**.
2. Read the alert.
3. Open Weekly Rollup.
4. Open Weekly Space Summaries when OpenRouter is on.
5. Open one Chat space and read the post.

The week is the previous Monday through Sunday in Asia/Kolkata.
The script keeps a row with the same three rules as the daily post.
The date must fall inside that week.
The script does not read rows that were absent at run time.
A later edit of an old week is not in Chat until you run this item again.

When OpenRouter returns text, Chat gets that summary of short bullets.
A cut-off reply is summarized again in smaller groups.
The script appends a member only when that full name is still missing.
When every model fails, Chat gets one bullet per logged item. The daily lines are not posted.
A space with no week rows gets no Chat post.

### 11.9 Sync reminder matrix

Function: `syncReminderMatrixFromMenu`.
The function calls `syncReminderMatrix_`.

1. Click **Sync reminder matrix**.
2. Open Reminder Matrix.
3. Check the boxes for spaces that should remind that member.

The script adds members who are on Team.
The script adds columns for Chat Spaces names.
It keeps an existing check.
It drops a row when that name is no longer on Team.
A rename on Team keeps the checks with that person.
This item does not blank cells for spaces the member is not in.
Use **Apply Team spaces to reminder matrix** for that blank.

### 11.10 Apply Team spaces to reminder matrix

Function: `refreshSpaceAccess`.

Team column E is the membership source.
The cell is a multi-select list from Chat Spaces.
The stored value is a comma-separated list.

1. Set column E with the chip dropdown.
2. Click **Apply Team spaces to reminder matrix**.
3. Read the alert.
4. Open Reminder Matrix.
5. A cell is blank when that member is not in that space.
6. An existing check stays when the member remains in that space.

The script sets Script Property `SPACE_ACCESS_SYNCED` to `1`.
The script does not read live Chat membership.
An empty Spaces column stops the item.
Do not call `setDataValidation` on column E.
That call drops the multi-select chips.

### 11.11 Apply schedules from sheet

Function: `applySchedulesFromMenu`.

Edit Schedules first.
Then run this item.
The item deletes the old clock triggers.
It creates one trigger for each enabled row.

1. Open the Schedules sheet.
2. Set Days, Hour, Minute, and Enabled.
3. Click **Apply schedules from sheet**.
4. Open Extensions, then Apps Script, then Triggers.
5. Check the handler names and the Asia/Kolkata times.

Default rows:

| Job | Days | Time | Handler |
|---|---|---|---|
| Reminder | Weekdays | 18:00 | `sendReminder_trigger` |
| Daily post | Every day | 19:00 | `postDailyUpdatesToChat_trigger` |
| Weekly roll-up | Monday | 09:00 | `weeklyRollup_trigger` |
| Space access | Weekdays | 08:00 | `refreshSpaceAccess_trigger` |

Leave Space access disabled until you want the 08:00 reapply.
That job only reapplies column E.
It cannot refresh Chat membership.
The same click installs `formatGithubIssues_trigger` every hour.
The alert ends with `GitHub issues: every hour, today's rows only`.
That hourly job is not a row on the Schedules sheet.
Apps Script may start a clock job up to about 15 minutes after the set minute.

### 11.12 Set OpenRouter API key

Function: `setOpenRouterApiKey`.

The key is a Script Property.
Do not put the key in git, the sheet, or Chat.

1. Click **Set OpenRouter API key**.
2. Paste the key from openrouter.ai.
3. Click OK.
4. Leave the box empty and click OK when you want to clear the key.

A saved key also writes `OPENROUTER_MODEL` to the free defaults.
It sets `OPENROUTER_ENABLED` to `1` when that property is missing.
A cleared key stops LLM summaries.
Weekly posts then use one bullet per logged item for each member.

### 11.13 Items that are not on the menu

These functions remain in `src/Code.js`.
The menu does not show them while Slack is off.
`SLACK_ENABLED` is false.

| Former item | Current path |
|---|---|
| Ensure Team headers | **Bootstrap roster, spaces & sheets** or **Sync member sheets** |
| One webhook item for PRJ_VOX only | **Set Chat webhook…** and **Test Chat webhooks** |
| Separate prompts for each clock job | Edit Schedules. Then run **Apply schedules from sheet**. |
| Remove daily Slack post trigger | Hidden while Slack is off. **Apply schedules from sheet** also deletes that old trigger. |

Slack items appear only when `SLACK_ENABLED` is true.
The items are:

- Set Slack webhook URL
- Test Slack webhook
- Install daily 8:30 PM IST Slack post
- Post today’s Slack summary now
- Remove daily Slack post trigger

---

## 12. Sheet contracts

### Team

See [§6.1](#61-team-columns). Header frozen. Do not `clear()` the sheet.

### Chat Spaces

| Column | Header | Rule |
|---|---|---|
| A | Space | Exact Chat space name (dropdown source) |
| B | Space id | From Chat URL. Not a secret |
| C | Webhook property | Script Property **name** only |
| D | Configured | Rewritten from whether that property has a value |

### Personal member tabs

| Column | Header | Rule |
|---|---|---|
| A | Date | Date picker / `yyyy-mm-dd` |
| B | Summary | Required for posting and for “updated” |
| C | Hours | Parsed by `parseHoursToNumber_` |
| D | Blockers | Included in daily / weekly member text |
| E | Tomorrow Plan | Daily Chat only. The weekly roll-up omits this column. |
| F | Space | Dropdown from Chat Spaces. Blank → nowhere |
| G | GitHub Issues | Optional. Paste GitHub issue URLs. Separate several URLs with a comma, space, new line, semicolon, or pipe. The formatter stores linked issue numbers. Blank is a normal row. Hover the header for the accepted URL shapes. |

Do not insert a column before Space or before GitHub Issues. Space stays column F. GitHub Issues stays column G.
`syncOneMember_` reads columns by position. **Add or update member**, **Sync member sheets**, and **Bootstrap roster, spaces & sheets** all call it, so a new personal tab is created with this column and its header note.

### Reminder Matrix / Schedules / Weekly Rollup / Weekly Space Summaries

Documented in [context/workbook.md](../../context/workbook.md). Weekly Space Summaries holds reused LLM text (Week Start, Week End, Space, LLM Summary) — not secrets.

---

## 13. How posts decide what to send

### Daily post (per configured space)

Keep a member row only when:

1. Date is **today** (Asia/Kolkata `yyyy-MM-dd`)
2. Summary is non-empty
3. Space equals that Chat Spaces name. The match is case-sensitive. Use the dropdown.

Summary is one task. Line breaks and sub-point bullets stay in the cell and in the Chat post. The sheet rejects a Summary over 400 characters, and Blockers or Tomorrow Plan over 160. Those counts include line breaks. Add or update member, Sync member sheets, and Bootstrap apply the same rules to every personal tab. A longer existing Summary stays in the cell until someone shortens it. The post keeps every member who logged and stays within 3500 characters.

GitHub issues are optional. They do not decide whether the row posts.
When the cell has recognized issues, the summary line gains ` • Issues: ` and the canonical `https://github.com/<owner>/<repo>/issues/<number>` URLs after blockers.
A blank issue cell leaves that line unchanged.

If nobody matches, that space gets **no** message (no “no updates” spam).

### Reminder (per space)

Matrix cell checked **and** no qualifying today row for that space → include in that space’s Chat reminder. The message names the Schedules **Daily post** clock time (Asia/Kolkata), e.g. `around 19:00 IST`. No reminder email is sent.

### Weekly roll-up

The week is the previous Monday through Sunday in Asia/Kolkata.
Before it collates, the roll-up formats **GitHub Issues** for every row dated in that week.
Those URLs are not added to the weekly Chat message or the OpenRouter prompt.
The script uses the same Summary and Space rules as the daily post.
The date must fall in that week.
The script writes **Weekly Rollup**.
When the model returns text, Chat gets that summary of short bullets.
A cut-off reply is summarized again in smaller groups.
The script appends a member only when that full name is still missing.
When every model fails, Chat gets one bullet per logged item. The daily lines are not posted.
A space with no webhook is not posted.
The sheet rows for that space are still saved.

---

## 14. Weekly roll-up and LLM behavior

1. Format last week’s **GitHub Issues** cells, then collate the previous week per member per space. Member text uses a readable date and does not include issue URLs. The model input uses an ISO date and also does not include issue URLs.
2. Upsert **Weekly Rollup** (`weekStart|space|member`).
3. For each space with a webhook:
   - If OpenRouter is enabled and the stored summary is missing, cut off, a line-by-line diary, or missing a member → call free models in order with the dated prompt. A diary reply tries the next model before the call is split. At most 6 members per call. A longer source is split between members. One member stays in one call. If that reply stops early, those members are summarized again in smaller groups.
   - Write success to **Weekly Space Summaries**.
   - Build the Chat message from the summary. A member whose full name is still absent is added as bullets from that member's rows. A stored summary that is still the daily lines, or that restates each log as On <date>, <name>, is not posted. If the summary is empty, use one bullet per logged item.
   - `sendToChat_` via that space’s webhook.

Prompt rules in `src/logic.js`:

- Use only the provided text.
- Do not invent work, people, dates, hours, or blockers.
- The heading is the member name.
- Each source line keeps its `[YYYY-MM-DD]` tag.
- Include Saturday, Sunday, and holidays when the source has them.
- Write two to five bullets per member. Summarize the week in chronological order and combine related points. The earliest work comes first. Do not mention calendar dates. Do not restate each log as On <date>, <name>.
- Use the simple past and the active voice. Write the member name only in the bullet.
- Leave out links and attachments. Do not use a semicolon.
- Do not copy the source line by line.
- Write one • line for each member, then two to five "- " bullets under the name.
- Do not omit a member.
- Never write a `<users/…>` token.

A member section looks like this:

```text
• Ada
- Shipped the login, then fixed the export and checked the logs.
- Blocker: staging is down.
```

The first line names the member. The following lines are short bullets summarizing the week. Events run from earliest to latest, without calendar dates. Saturday and Sunday stay in those bullets. Links are left out.

`chunkChatByMember` packs those sections into Chat messages:

```javascript
Logic.chunkChatByMember(message, 3500);
```

3500 characters is under the Google Chat text limit of 4096. If the next member does not fit, that whole member starts the next message. The function does not put the first outcomes in one message and the rest in the next message. One member is also one model call. A long week is split between members, not inside one member.

`buildWeeklyChatMessage` still checks the summary.
It appends a member when that full name is absent.
A block with no member name is not appended.
The source limit is 12000 characters per call. Further members go in the next call. One member's notes are not cut to fit that limit.
The summary safety rail is 5500 characters. A longer reply is treated as incomplete and split between members. It is not posted with `…[truncated]`.
`max_tokens` is 100 plus 120 per member in that call, and at most 6 members (820 tokens).

---

## 15. Maintenance checklist

| Cadence | Task |
|---|---|
| When someone joins/leaves a space | Edit Team E → **Apply Team spaces to reminder matrix** |
| When a new project space appears | Chat Spaces row + webhook property + Team E + matrix sync |
| After pulling code changes | `npm test` → `npm run push` → reload the sheet → **Apply schedules from sheet** |
| If Monday summary looks wrong | Check Weekly Space Summaries, Executions, OpenRouter free model availability |
| Quarterly | Check Chat Spaces Configured against Script Properties. Check that the Cloud project is still the default. |
| Never | Do not commit Script Property values. Do not switch the Cloud project. Do not enable the Chat API. |

---

## 16. Failure modes

| What you see | Why | What to do |
|---|---|---|
| Two tabs for one person | A rename created a second tab | Copy rows to the tab that has history. Delete the empty duplicate. |
| Hours or Blockers look swapped | Space was inserted before column F | Move Space to column F. Restore headers A through E. |
| Everyone posted into PRJ_VOX | Blank Space was treated as every space, or Space is the wrong column | A blank Space must stay out of every post. Space is column F. GitHub Issues is column G. |
| Wrong space gets rows | Shared webhook or skipped Space compare | One webhook per space; Space must equal destination name |
| Reminder includes an unchecked person | The matrix is stale, or the cell is not a real checkbox | Run **Sync reminder matrix**. A reminder requires the cell to be exactly true. |
| Matrix still shows non-member checkboxes | Column E empty or **Apply Team spaces to reminder matrix** not run | Fill E → **Apply Team spaces to reminder matrix** |
| **Apply Team spaces to reminder matrix** says Spaces empty | E1 is not `Spaces`, or every Spaces cell is blank | Set the header to `Spaces`. Set at least one Spaces list. |
| Chat API 403 / enable API dialog | Something called `chat.googleapis.com` | Cancel. Stay on default GCP. Membership is column E only |
| Slack message appears | Flag true or old 20:30 trigger | `SLACK_ENABLED=false`, push, **Apply schedules from sheet** |
| Ping shows `user/human/...` | Wrong Chat column format | Use `<users/digits>` |
| Posts land in wrong space | Webhook URL space id ≠ column B | Delete webhook; recreate in correct space |
| Weekly Chat is raw member dumps | An older script posted the daily lines when the model returned nothing | Current code posts one bullet per logged item instead of those lines. A stored cell that is still the daily lines, or a line-by-line diary, is generated again. |
| A Saturday, Sunday, or holiday log never reaches Chat | The Schedules **Daily post** days cell is a custom list that omits that day | The old default `Mon,Tue,Wed,Thu,Fri` is widened to all seven days on the next daily run. A custom list is not changed. Set the days to `Mon,Tue,Wed,Thu,Fri,Sat,Sun` and run **Apply schedules from sheet**. The 19:00 job posts a row only when its date is today. |
| A member's weekly summary is split across two Chat messages | Each daily line started with `• `, so the packer treated every day as a new section | A summary section starts with `• Name`. The dated sentences that follow stay in that section. The next member starts the next message. |
| A member has rows, but the 19:00 post skips them | The person was not on Team yet, the tab name differs, Date is not today, Summary is empty, or Space is blank or different | Add the person on Team before 19:00. Match the tab name to column A. Set today's date, a Summary, and Space from the dropdown. |
| Monday Chat shows `…[truncated]` and then raw day-by-day notes | The summary was cut at the old 4000-character cap, and names past the cut were appended raw | Push the current script and run **Run weekly roll-up now** only if you want every space from that week posted again. A stored cell that contains `…[truncated]` or misses a member is generated again. |
| Monday Chat omits a member who is on Weekly Rollup | The summary calls left that name out | The post adds bullets from that member's rows. The next run generates the stored cell again when the name is missing. |
| OpenRouter HTTP 404 on llama-3.3, deepseek-v4-flash, or qwen3.8-27b `:free` | Those free ids were removed from the catalog | Current code skips them and calls `openrouter/free` last. **Set OpenRouter API key** stores the new defaults |
| OpenRouter HTTP 402 / paid model | Non-free id in property | **Set OpenRouter API key** to reset the free list. Paid ids are ignored |
| One bad cell stops a member, or stops the daily or weekly Chat post | A formula error such as `#REF!` made the whole sheet read throw | The job reads columns A through G. A bad data cell skips that row. A bad GitHub Issues cell skips that cell and logs the sheet name and row number. Other rows, other members, the roll-up, and the other Chat posts continue |
| GitHub Issues still shows a long URL | The URL is not a recognized issue link, the date is not in the format pass, or Apply schedules has not installed the hourly trigger | Use an issue-page URL or a project URL that contains `issue=owner|repo|number`. Separate several URLs with a comma, space, new line, semicolon, or pipe. Run **Format today’s GitHub issues** for today. Run **Apply schedules from sheet** once so the hourly trigger exists. Monday’s roll-up formats the previous week. |
| Two issue numbers became one date, and the links disappeared | Sheets read a display such as `9, 10` as 10 Sep of the current year | Paste the URLs again. Run **Format today’s GitHub issues** after the plain-text formatter is on Google. That run also installs the hourly trigger if it is missing. |
| Only PRJ_VOX gets Chat posts. Other spaces stay silent. Executions still show Completed. | The stored webhook used `&amp;` in place of `&`. Chat then returned HTTP 403. The script logged the failure and continued. | Store a normal `&` between `key` and `token`. The script also decodes `&amp;` on read. Run **Test Chat webhooks** and check that every space returns OK. |
| Consent loop every week | Script moved to standard GCP Testing | Stop. See ADR-001 |
| `getUi()` error in Executions | Headless run called alert / `onOpen` | Run `provisionRosterSpacesAndSheets` or `*_` trigger helpers |

---

## 17. Out of scope

- Second Daily Progress webhook in a space that already has one
- Deleting the unused `Najmunneesa MC` tab
- Turning Slack on (`SLACK_ENABLED` stays false)
- Storing webhook URLs or API keys in git or on the spreadsheet
- Google Chat API / leaving the default Cloud project (needs a new ADR)

---

## 18. Appendix — current space ids and Chat user ids

Verified during 2026-09-25 work. Re-check if a cell is blank or a new person joins.

### 18.1 Project spaces

| Space | Space id |
|---|---|
| HAK_HEALTH_A_THON | `AAQALEBwG_c` |
| PRJ_VOX | `AAQA-0Z41U4` |
| LAB_STATUS_NOTICE | `AAQAautJJpw` |
| LEARNING_ARCA | `AAQAZB4dIEU` |
| PRJ_AURA | `AAQAoanHnMA` |
| PRJ_TRUECLAIM | `AAQAjn_vK0E` |
| CORE_ENGINEERING | `AAQAKebVtzU` |
| Leaders & Managers | `AAQAdLsaqpE` |
| PRJ_PATHREADY_INT | `AAQAsNpLVh4` |

Meeting conversations are excluded. All nine have Script Property webhooks; Configured is driven by those properties.

### 18.2 Chat user ids already collected

| Email | Team column D |
|---|---|
| dr.jayaram@arcaai.com | `<users/105136892834486514658>` |
| sumankumar@arcaai.com | `<users/110367492583288019964>` |
| tushar@arcaai.com | `<users/109313311788049396884>` |
| anantha@arcaai.com | `<users/109473194711852956541>` |
| indumati@arcaai.com | `<users/100542642015747516815>` |
| josekutty@arcaai.com | `<users/112217037113835338884>` |
| karan@arcaai.com | `<users/105560557556056333545>` |
| karthik@arcaai.com | `<users/116148811746914162896>` |
| neena@arcaai.com | `<users/112238864895487291779>` |
| nitik@arcaai.com | `<users/105624718225903316093>` |
| ramya@arcaai.com | `<users/107878147491660645515>` |
| rijna@arcaai.com | `<users/104338317742127926068>` |
| rohit@arcaai.com | `<users/117885350726889887078>` |
| dr.shibu@arcaai.com | `<users/106177154370554184641>` |
| surya@arcaai.com | `<users/114773095626200612235>` |
| tap@arcaai.com | `<users/114622970193957514150>` |
| vidit@arcaai.com | `<users/116156027267557744097>` |
| sanjali@arcaai.com | `<users/102782063229755317329>` |

### 18.3 Historical roster note

Production Team has 18 roster emails.
Konduka Sanjali (`sanjali@arcaai.com`) is on Team.
Her personal tab name is `Konduka Sanjali`.
Her Space value for current rows is `PRJ_VOX`.
The unused tab `Najmunneesa MC` may remain.
Do not delete that tab unless asked.
Early short names were renamed to full names.
Those names are Rijna, Tap, Josekutty, and Jayaram.
History stayed on the same tab.
