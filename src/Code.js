/*******************************************************
 * Daily Progress → Google Chat (incoming webhook)
 * Slack code remains, but SLACK_ENABLED is false.
 * -----------------------------------------------------------
 * Team: Name | Slack | Email | Chat | Spaces
 * Reminder Matrix: Member | one checkbox column per Chat space
 * Chat Spaces: Space | Space id | Webhook property | Configured
 * Per-member tabs: Date | Summary | Hours | Blockers | Tomorrow Plan | Space | GitHub Issues
 * Weekly Rollup: Week Start | Week End | Space | Member | Weekly Summary
 * Weekly Space Summaries: Week Start | Week End | Space | LLM Summary
 * Schedules: Reminder | Daily post | Weekly roll-up | Space access
 * GitHub Issues is optional. An hourly trigger formats today's cells.
 * The daily post formats today again. Monday's roll-up formats the previous week.
 *
 * Chat column: <users/USER_ID> to ping that person. Blank shows *Name*.
 * Spaces column: multi-select chip dropdown from Chat Spaces!A2:A.
 * Menu "Apply Team spaces to reminder matrix" applies column E to the matrix.
 * Monday weekly posts may send an OpenRouter summary per configured
 * webhook space when OPENROUTER_API_KEY is set. Each member with updates
 * gets short bullets in chronological order. A long week is split across
 * calls so the reply is not cut off. A stored summary that was cut off,
 * or that repeats each log as "On <date>, <name>", is generated again.
 * A member still missing is summarized from that member's rows.
 * If every model fails, or the stored text is still the daily lines,
 * each member becomes a name line plus one bullet per logged item.
 * The daily lines are not posted. A rejected reply tries the next model.
 * Default models:
 * google/gemma-4-31b-it:free then google/gemma-4-26b-a4b-it:free, then openrouter/free.
 * The script never calls the Google Chat API and stays on the default GCP project.
 * Webhook URLs and API keys are Script Properties, not source.
 *******************************************************/

const TZ = 'Asia/Kolkata';
const SLACK_ENABLED = false;
const SHEETS = {
  TEAM: 'Team',
  WEEKLY: 'Weekly Rollup',
  WEEKLY_AI: 'Weekly Space Summaries',
  SPACES: 'Chat Spaces',
  MATRIX: 'Reminder Matrix',
  SCHEDULES: 'Schedules'
};
const PROP_KEYS = {
  WEBHOOK: 'SLACK_WEBHOOK_URL',
  CHAT_WEBHOOK: 'GOOGLE_CHAT_WEBHOOK_URL',
  OPENROUTER_KEY: 'OPENROUTER_API_KEY',
  OPENROUTER_MODEL: 'OPENROUTER_MODEL',
  OPENROUTER_ENABLED: 'OPENROUTER_ENABLED'
};
const DEFAULT_OPENROUTER_MODELS =
  'google/gemma-4-31b-it:free,google/gemma-4-26b-a4b-it:free';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const TEAM_HEADERS = ['Name', 'Slack', 'Email', 'Chat'];
const SCHEDULE_HEADERS = ['Job', 'Enabled', 'Days', 'Hour', 'Minute'];
const SCHEDULE_DEFAULTS = [
  ['Reminder', true, 'Mon,Tue,Wed,Thu,Fri', 18, 0],
  ['Daily post', true, 'Mon,Tue,Wed,Thu,Fri,Sat,Sun', 19, 0],
  ['Weekly roll-up', true, 'Mon', 9, 0],
  ['Space access', true, 'Mon,Tue,Wed,Thu,Fri', 8, 0]
];
const SCHEDULE_HANDLERS = {
  'Reminder': 'sendReminder_trigger',
  'Daily post': 'postDailyUpdatesToChat_trigger',
  'Weekly roll-up': 'weeklyRollup_trigger',
  'Space access': 'refreshSpaceAccess_trigger'
};

const MEMBER_HEADERS = ['Date', 'Summary', 'Hours', 'Blockers', 'Tomorrow Plan', 'Space', 'GitHub Issues'];
const SPACE_HEADERS = ['Space', 'Space id', 'Webhook property', 'Configured'];
const WEEKLY_HEADERS = ['Week Start', 'Week End', 'Space', 'Member', 'Weekly Summary'];
const WEEKLY_AI_HEADERS = ['Week Start', 'Week End', 'Space', 'LLM Summary'];

const HEADER_NOTES = {
  'Date':
    'Ideal: yyyy-mm-dd (IST). Double-click to open date picker.\n' +
    'Common formats are also parsed.',
  'Summary':
    'One task per row. 400 characters maximum, including line breaks.\n' +
    'Sub-points are allowed. Put a separate task on its own row.\n' +
    'Links and PR numbers are fine.',
  'Hours':
    'Accepted formats (case-insensitive):\n' +
    '• Decimal: 2, 1.5\n' +
    '• H:MM: 1:30, 0:45\n' +
    '• Hours: 8h, 8 hr, 8hrs, 8 hour, 8 hours, 8H\n' +
    '• Minutes: 15m, 15 min, 15 mins, 15 minute, 15 minutes, 15M\n' +
    '• Mixed: 1h 30m, 1 hr 30 mins, 1HR 30MIN, 1h30, 30min 1hr, 1 hr, 05\n' +
    'Tip: Spaces and commas are fine (e.g., "1 hr, 30 mins").',
  'Blockers':
    'Short phrases. 160 characters maximum. @mention people or add links if needed.',
  'Tomorrow Plan':
    'Planned focus next day. 160 characters maximum.',
  'Space':
    'Project space that should receive this row. Pick from the list. ' +
    'A blank Space is not posted to any Google Chat space.',
  'GitHub Issues':
    'Optional. Leave blank when this row has no GitHub issue.\n' +
    'Paste full GitHub issue URLs:\n' +
    '• Issue page: https://github.com/owner/repo/issues/123\n' +
    '• Project board: a github.com link that contains issue=owner|repo|123\n' +
    '  (the | may be written as %7C).\n' +
    'Separate multiple URLs with a comma, a space, a new line, a semicolon, or a pipe.\n' +
    'Example: https://github.com/ArcaAI/project-hope/issues/8, https://github.com/ArcaAI/project-hope/issues/9\n' +
    'Recognized URLs are rewritten to the issue numbers, each linked to the issue.\n' +
    'A project link that only has itemId is left as typed.'
};

/* -------------------- Menus -------------------- */

function onOpen() {
  const menu = SpreadsheetApp.getUi().createMenu('Daily Progress')
    .addItem('Add or update member', 'addOrUpdateMember')
    .addItem('Sync member sheets', 'syncMemberSheets')
    .addItem('Bootstrap roster, spaces & sheets', 'provisionRosterFromMenu')
    .addSeparator()
    .addItem('Set Chat webhook…', 'setGoogleChatWebhookForSpace')
    .addItem('Test Chat webhooks', 'testAllGoogleChatWebhooks')
    .addItem('Post today’s updates now', 'postDailyUpdatesToChat')
    .addItem('Format today’s GitHub issues', 'formatTodaysGithubIssues')
    .addItem('Send reminders now', 'sendReminderNow')
    .addItem('Run weekly roll-up now', 'runWeeklyRollupNow')
    .addSeparator()
    .addItem('Sync reminder matrix', 'syncReminderMatrixFromMenu')
    .addItem('Apply Team spaces to reminder matrix', 'refreshSpaceAccess')
    .addSeparator()
    .addItem('Apply schedules from sheet', 'applySchedulesFromMenu')
    .addItem('Set OpenRouter API key', 'setOpenRouterApiKey');
  if (SLACK_ENABLED) {
    menu.addSeparator()
      .addItem('Set Slack webhook URL', 'setSlackWebhookUrl')
      .addItem('Test Slack webhook', 'testSlackWebhook')
      .addItem('Install daily 8:30 PM IST Slack post', 'installDailyTrigger_2030IST')
      .addItem('Post today’s Slack summary now', 'postTodaysSummary')
      .addItem('Remove daily Slack post trigger', 'removeDailyTriggers');
  }
  menu.addToUi();
}

/* -------------------- Setup -------------------- */

/** Ensures Team / Schedules / Reminder Matrix exist. Prefer Bootstrap from the menu. */
function setupBaseSheets() {
  const team = ensureTeamSheet_();
  const existing = readTeamRows_(team);
  if (!existing.length) {
    team.getRange(2, 1, 1, TEAM_HEADERS.length).setValues([[
      'Jane Doe',
      '<@U123ABCDEF>',
      'jane@example.com',
      '<users/123456789>'
    ]]);
  }
  autoResize_(team);
  ensureSchedulesSheet_();
  syncReminderMatrix_();
  SpreadsheetApp.getUi().alert(existing.length
    ? 'Team headers, Schedules, and Reminder Matrix are in place. Existing members were kept.'
    : 'Base sheets created with one example Team row. Use Add or update member, or Bootstrap roster, spaces & sheets.');
}

function addOrUpdateMember() {
  const ui = SpreadsheetApp.getUi();
  const nameResp = ui.prompt('Member name', 'Full name. This becomes the personal sheet tab. Matching names are updated.', ui.ButtonSet.OK_CANCEL);
  if (nameResp.getSelectedButton() !== ui.Button.OK) return;
  const name = (nameResp.getResponseText() || '').trim();
  if (!name) { ui.alert('Name is required.'); return; }

  const emailResp = ui.prompt(
    'Email',
    'Optional. @arcaai.com address. Used to fill the Chat mention when that address is in the roster map. Cancel aborts.',
    ui.ButtonSet.OK_CANCEL
  );
  if (emailResp.getSelectedButton() !== ui.Button.OK) return;

  const emailInput = (emailResp.getResponseText() || '').trim();
  const team = ensureTeamSheet_();
  const existing = readTeamRows_(team).find(m => m.name.toLowerCase() === name.toLowerCase());
  const email = emailInput || (existing ? existing.email : '');
  const resolved = Logic.resolveChatMention(email, CHAT_USER_IDS, existing ? existing.chat : '');
  if (existing) {
    renameMatrixMember_(existing.name, name);
    team.getRange(existing.row, 1).setValue(name);
    team.getRange(existing.row, 3).setValue(email);
    team.getRange(existing.row, 4).setValue(resolved.mention);
  } else {
    team.appendRow([name, '', email, resolved.mention]);
  }
  applyTeamSpacesDropdown_(team);
  syncReminderMatrix_();
  syncOneMember_(name);
  autoResize_(team);
  const chatNote = resolved.source === 'map'
    ? ' Chat mention filled from the email map.'
    : resolved.source === 'kept'
      ? ' Chat user id is not in the email map. The existing mention was kept.'
      : ' Chat user id is not in the email map. Team column D was left blank.';
  ui.alert((existing
    ? `Updated ${name}. Slack id was left unchanged.`
    : `Added ${name} and created their sheet.`) + chatNote);
}

function syncMemberSheets() {
  const team = ensureTeamSheet_();
  const names = readTeamRows_(team).map(m => m.name);

  names.forEach(name => syncOneMember_(name));
  SpreadsheetApp.getUi().alert(`Synced ${names.length} member sheet(s). (No data cleared)`);
}

function syncOneMember_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tab = sanitizeSheetName_(name);
  let sh = ss.getSheetByName(tab);
  if (!sh) {
    sh = ss.insertSheet(tab);
    sh.getRange(1, 1, 1, MEMBER_HEADERS.length).setValues([MEMBER_HEADERS]).setFontWeight('bold');
  } else {
    const want = MEMBER_HEADERS;
    const have = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), want.length)).getValues()[0];
    want.forEach((h, i) => {
      if ((have[i] || '').toString().trim() !== h) {
        sh.getRange(1, i + 1).setValue(h).setFontWeight('bold');
      }
    });
  }

  sh.setFrozenRows(1);
  setDatePickerValidation_(sh, 'A2:A');
  applyTableLook_(sh, MEMBER_HEADERS.length);
  safeSetNumberFormat_(sh, 'A2:A', 'yyyy-mm-dd');
  sh.getRange('B2:B').setWrap(true);
  const issueCol = MEMBER_HEADERS.indexOf('GitHub Issues') + 1;
  const issueBody = sh.getRange(2, issueCol, Math.max(sh.getMaxRows() - 1, 1), 1);
  issueBody.setWrap(true);
  setPlainText_(issueBody);
  MEMBER_HEADERS.forEach((h, i) => sh.getRange(1, i + 1).setNote(HEADER_NOTES[h] || ''));
  applyDailyTextLimits_(sh);
  applySpaceDropdown_(sh);
  autoResize_(sh);
}

function ensureMemberIssueColumn_(sh) {
  const header = 'GitHub Issues';
  const col = MEMBER_HEADERS.indexOf(header) + 1;
  const current = String(sh.getRange(1, col).getValue() || '').trim();
  const missingHeader = current !== header;
  if (missingHeader) sh.getRange(1, col).setValue(header).setFontWeight('bold');
  sh.getRange(1, col).setNote(HEADER_NOTES[header] || '');
  const issueBody = sh.getRange(2, col, Math.max(sh.getMaxRows() - 1, 1), 1);
  issueBody.setWrap(true);
  setPlainText_(issueBody);
  if (missingHeader) applyTableLook_(sh, MEMBER_HEADERS.length);
}

function setPlainText_(range) {
  try {
    range.setNumberFormat('@');
  } catch (e) {
    const msg = (e && e.message) ? e.message : String(e);
    if (msg.indexOf('typed column') === -1) throw e;
  }
}

function writeGithubIssueCell_(range, plan) {
  // Sheets reads "9, 10" as 10 Sep and drops every link. Plain text keeps each number linked.
  setPlainText_(range);
  const builder = SpreadsheetApp.newRichTextValue().setText(plan.display);
  Logic.githubIssueLinkSpans(plan.issues).forEach(span => {
    builder.setLinkUrl(span.start, span.end, span.url);
  });
  range.setRichTextValue(builder.build());
}

function ensureGithubIssuesTrigger_() {
  try {
    const handler = 'formatGithubIssues_trigger';
    const existing = ScriptApp.getProjectTriggers().filter(trigger => trigger.getHandlerFunction() === handler);
    if (existing.length === 1) return;
    existing.forEach(trigger => ScriptApp.deleteTrigger(trigger));
    ScriptApp.newTrigger(handler).timeBased().everyHours(1).create();
  } catch (e) {
    console.error('GitHub issues trigger was not installed: ' + errorMessage_(e));
  }
}

function formatGithubIssuesOnSheet_(sh, ymdSet) {
  if (!sh) return;
  try {
    ensureMemberIssueColumn_(sh);
  } catch (e) {
    console.error(sh.getName() + ' GitHub issues header skipped: ' + errorMessage_(e));
    return;
  }
  if (sh.getLastRow() < 2) return;
  const col = MEMBER_HEADERS.indexOf('GitHub Issues') + 1;
  const height = sh.getLastRow() - 1;
  let dates;
  let rich;
  let formulas;
  try {
    dates = sh.getRange(2, 1, height, 1).getValues();
    rich = sh.getRange(2, col, height, 1).getRichTextValues();
    formulas = sh.getRange(2, col, height, 1).getFormulas();
  } catch (e) {
    console.error(sh.getName() + ' GitHub issues skipped: ' + errorMessage_(e));
    return;
  }
  for (let i = 0; i < dates.length; i++) {
    const rowNumber = i + 2;
    if (formulas[i][0]) continue;
    const ymd = normalizeDateOnly_(dates[i][0]);
    if (!ymd || !ymdSet[ymd]) continue;
    try {
      const cell = rich[i][0];
      const links = [];
      cell.getRuns().forEach(run => {
        const url = run.getLinkUrl();
        if (url) links.push(url);
      });
      const plan = Logic.planGithubIssueCell(cell.getText(), links);
      if (!plan.rewrite) continue;
      writeGithubIssueCell_(sh.getRange(rowNumber, col), plan);
    } catch (e) {
      console.error(sh.getName() + ' row ' + rowNumber + ' GitHub issues skipped: ' + errorMessage_(e));
    }
  }
}

function formatGithubIssuesForYmds_(ymds) {
  const ss = SpreadsheetApp.getActive();
  const team = ss.getSheetByName(SHEETS.TEAM);
  if (!team) return { members: 0, missingTeam: true };
  const ymdSet = {};
  (ymds || []).forEach(ymd => { if (ymd) ymdSet[ymd] = true; });
  const members = readTeamRows_(team);
  members.forEach(member => {
    try {
      formatGithubIssuesOnSheet_(ss.getSheetByName(sanitizeSheetName_(member.name)), ymdSet);
    } catch (e) {
      console.error('GitHub issues skipped ' + member.name + ': ' + errorMessage_(e));
    }
  });
  return { members: members.length, missingTeam: false };
}

function formatGithubIssuesForToday_() {
  return formatGithubIssuesForYmds_([Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd')]);
}

function formatTodaysGithubIssues() {
  ensureGithubIssuesTrigger_();
  const result = formatGithubIssuesForToday_();
  const ui = SpreadsheetApp.getUi();
  if (result.missingTeam) {
    ui.alert('Team sheet is missing.');
    return;
  }
  ui.alert('Formatted today\'s GitHub issue cells on ' + result.members + ' member sheet(s).');
}

function formatGithubIssues_trigger() {
  formatGithubIssuesForToday_();
}

function readMemberIssuePlans_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = sheet.getLastRow() - 1;
  const col = MEMBER_HEADERS.indexOf('GitHub Issues') + 1;
  try {
    return sheet.getRange(2, col, rows, 1).getRichTextValues().map(row => {
      const cell = row[0];
      const links = [];
      cell.getRuns().forEach(run => {
        const url = run.getLinkUrl();
        if (url) links.push(url);
      });
      return Logic.planGithubIssueCell(cell.getText(), links);
    });
  } catch (e) {
    console.error(sheet.getName() + ' GitHub issue read skipped: ' + errorMessage_(e));
    return [];
  }
}

const ROSTER = [
  ['Dr. Jayaram Nambiar', 'dr.jayaram@arcaai.com'],
  ['Sumankumar Singh', 'sumankumar@arcaai.com'],
  ['Tushar Asthana', 'tushar@arcaai.com'],
  ['Ananthakrishna B', 'anantha@arcaai.com'],
  ['Indumati Vastrad', 'indumati@arcaai.com'],
  ['Josekutty George', 'josekutty@arcaai.com'],
  ['Karan Mohan', 'karan@arcaai.com'],
  ['Karthik Iyer', 'karthik@arcaai.com'],
  ['Neena A Panicker', 'neena@arcaai.com'],
  ['Nitik Dias', 'nitik@arcaai.com'],
  ['Ramya Satish Kumar', 'ramya@arcaai.com'],
  ['Rijna Shameen', 'rijna@arcaai.com'],
  ['Rohit Rajan', 'rohit@arcaai.com'],
  ['Shibu Ignatious', 'dr.shibu@arcaai.com'],
  ['Surya Prakash', 'surya@arcaai.com'],
  ['Tap Do Huy Huynh', 'tap@arcaai.com'],
  ['Vidit Khairkar', 'vidit@arcaai.com'],
  ['Konduka Sanjali', 'sanjali@arcaai.com']
];

const SPACE_ROWS = [
  ['HAK_HEALTH_A_THON', 'AAQALEBwG_c', 'GOOGLE_CHAT_WEBHOOK_HAK_HEALTH_A_THON', false],
  ['PRJ_VOX', 'AAQA-0Z41U4', 'GOOGLE_CHAT_WEBHOOK_URL', true],
  ['LAB_STATUS_NOTICE', 'AAQAautJJpw', 'GOOGLE_CHAT_WEBHOOK_LAB_STATUS_NOTICE', false],
  ['LEARNING_ARCA', 'AAQAZB4dIEU', 'GOOGLE_CHAT_WEBHOOK_LEARNING_ARCA', false],
  ['PRJ_AURA', 'AAQAoanHnMA', 'GOOGLE_CHAT_WEBHOOK_PRJ_AURA', false],
  ['PRJ_TRUECLAIM', 'AAQAjn_vK0E', 'GOOGLE_CHAT_WEBHOOK_PRJ_TRUECLAIM', false],
  ['CORE_ENGINEERING', 'AAQAKebVtzU', 'GOOGLE_CHAT_WEBHOOK_CORE_ENGINEERING', false],
  ['Leaders & Managers', 'AAQAdLsaqpE', 'GOOGLE_CHAT_WEBHOOK_LEADERS_MANAGERS', false],
  ['PRJ_PATHREADY_INT', 'AAQAsNpLVh4', 'GOOGLE_CHAT_WEBHOOK_PRJ_PATHREADY_INT', false]
];

function provisionRosterFromMenu() {
  provisionRosterSpacesAndSheets();
  const n = readTeamRows_(ensureTeamSheet_()).length;
  const spaces = SpreadsheetApp.getActive().getSheetByName(SHEETS.SPACES);
  const spaceCount = spaces ? Math.max(0, spaces.getLastRow() - 1) : 0;
  SpreadsheetApp.getUi().alert(
    'Bootstrap finished: ' + n + ' Team member(s), ' + spaceCount + ' Chat space(s). ' +
    'Existing rows were kept. Fill Team column E, then run Apply Team spaces to reminder matrix.'
  );
}

function provisionRosterSpacesAndSheets() {
  const ss = SpreadsheetApp.getActive();
  const team = ensureTeamSheet_();
  const byEmail = {};
  readTeamRows_(team).forEach(m => {
    if (m.email) byEmail[m.email.toLowerCase()] = m;
  });

  ROSTER.forEach(pair => {
    const name = pair[0];
    const email = pair[1].toLowerCase();
    const existing = byEmail[email];
    if (!existing) {
      team.appendRow([name, '', email, '']);
      return;
    }
    const oldTab = sanitizeSheetName_(existing.name);
    const newTab = sanitizeSheetName_(name);
    if (oldTab !== newTab) {
      const oldSheet = ss.getSheetByName(oldTab);
      const newSheet = ss.getSheetByName(newTab);
      if (oldSheet && !newSheet) oldSheet.setName(newTab);
    }
    renameMatrixMember_(existing.name, name);
    team.getRange(existing.row, 1).setValue(name);
    team.getRange(existing.row, 3).setValue(email);
  });

  ensureChatSpacesSheet_(SPACE_ROWS);
  fillChatMentions_();
  syncReminderMatrix_();
  ensureSchedulesSheet_();
  readTeamRows_(team).forEach(m => syncOneMember_(m.name));
}

// Numeric ids from the signed-in Chat session (user/human/<id>). Not secrets.
const CHAT_USER_IDS = {
  'dr.jayaram@arcaai.com': '105136892834486514658',
  'sumankumar@arcaai.com': '110367492583288019964',
  'tushar@arcaai.com': '109313311788049396884',
  'anantha@arcaai.com': '109473194711852956541',
  'indumati@arcaai.com': '100542642015747516815',
  'josekutty@arcaai.com': '112217037113835338884',
  'karan@arcaai.com': '105560557556056333545',
  'karthik@arcaai.com': '116148811746914162896',
  'neena@arcaai.com': '112238864895487291779',
  'nitik@arcaai.com': '105624718225903316093',
  'ramya@arcaai.com': '107878147491660645515',
  'rijna@arcaai.com': '104338317742127926068',
  'rohit@arcaai.com': '117885350726889887078',
  'dr.shibu@arcaai.com': '106177154370554184641',
  'surya@arcaai.com': '114773095626200612235',
  'tap@arcaai.com': '114622970193957514150',
  'vidit@arcaai.com': '116156027267557744097',
  'sanjali@arcaai.com': '102782063229755317329'
};

function fillChatMentions_() {
  const team = ensureTeamSheet_();
  readTeamRows_(team).forEach(m => {
    const id = CHAT_USER_IDS[(m.email || '').toLowerCase()];
    if (!id) return;
    if (/^<users\/\d+>$/i.test(normalizeChatMention_(m.chat))) return;
    team.getRange(m.row, 4).setValue(`<users/${id}>`);
  });
}

function ensureChatSpacesSheet_(rows) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(SHEETS.SPACES);
  if (!sh) sh = ss.insertSheet(SHEETS.SPACES);
  SPACE_HEADERS.forEach((h, i) => {
    sh.getRange(1, i + 1).setValue(h).setFontWeight('bold');
  });
  sh.setFrozenRows(1);
  sh.getRange(1, 3).setNote('Script Property name that holds this space webhook. The URL is not stored on this sheet.');
  const known = {};
  const last = sh.getLastRow();
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 1).getValues().forEach((r, i) => {
      const name = (r[0] || '').toString().trim();
      if (name) known[name] = i + 2;
    });
  }
  rows.forEach(row => {
    const at = known[row[0]];
    if (at) {
      if (!sh.getRange(at, 2).getValue() && row[1]) sh.getRange(at, 2).setValue(row[1]);
      if (!sh.getRange(at, 3).getValue()) sh.getRange(at, 3).setValue(row[2]);
      return;
    }
    sh.appendRow(row);
  });
  const bodyRows = Math.max(sh.getLastRow() - 1, 1);
  sh.getRange(2, 4, bodyRows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireCheckbox().build()
  );
  autoResize_(sh);
  return sh;
}

function syncReminderMatrixFromMenu() {
  const result = syncReminderMatrix_();
  SpreadsheetApp.getUi().alert(`Reminder matrix has ${result.members} member(s) and ${result.spaces} space(s). Existing checks were kept.`);
}

function renameMatrixMember_(oldName, newName) {
  if (!oldName || oldName === newName) return;
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEETS.MATRIX);
  if (!sh || sh.getLastRow() < 2) return;
  const names = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  names.forEach((row, i) => {
    if (String(row[0] || '').trim() === oldName) sh.getRange(i + 2, 1).setValue(newName);
  });
}

function syncReminderMatrix_() {
  const ss = SpreadsheetApp.getActive();
  const team = ensureTeamSheet_();
  const legacy = legacyRemindByName_(team);
  ensureChatSpacesSheet_(SPACE_ROWS);
  const spaces = ss.getSheetByName(SHEETS.SPACES);
  const spaceNames = spaces && spaces.getLastRow() >= 2
    ? spaces.getRange(2, 1, spaces.getLastRow() - 1, 1).getValues().map(r => String(r[0] || '').trim()).filter(Boolean)
    : [];
  const members = readTeamRows_(team).map(m => m.name);
  let sh = ss.getSheetByName(SHEETS.MATRIX);
  if (!sh) sh = ss.insertSheet(SHEETS.MATRIX);
  const existing = {};
  if (sh.getLastRow() >= 1 && sh.getLastColumn() >= 1) {
    const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h || '').trim());
    if (sh.getLastRow() >= 2) {
      sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues().forEach(row => {
        const name = String(row[0] || '').trim();
        if (!name) return;
        existing[name] = {};
        headers.slice(1).forEach((space, i) => {
          if (space) existing[name][space] = row[i + 1] === true;
        });
      });
    }
  }
  const seeded = Logic.applyMembership(
    Logic.seedMatrix(members, spaceNames, existing, legacy).grid,
    spaceNames,
    readMemberSpaceLists_(team),
    spaceAccessSynced_()
  );
  sh.clear();
  sh.getRange(1, 1, 1, spaceNames.length + 1).setValues([['Member'].concat(spaceNames)]).setFontWeight('bold');
  if (seeded.length) sh.getRange(2, 1, seeded.length, spaceNames.length + 1).setValues(seeded);
  sh.setFrozenRows(1);
  sh.setFrozenColumns(1);
  if (seeded.length && spaceNames.length) {
    const checkbox = SpreadsheetApp.newDataValidation().requireCheckbox().build();
    const rules = seeded.map(row => spaceNames.map((_, index) => row[index + 1] === '' ? null : checkbox));
    sh.getRange(2, 2, seeded.length, spaceNames.length).setDataValidations(rules);
  }
  sh.getRange(1, 1).setNote('A checkbox is shown only when this member belongs to that space. Checked: remind them there if they have no summary for that space today.');
  autoResize_(sh);
  if (legacy) {
    const headers = team.getRange(1, 1, 1, team.getLastColumn()).getValues()[0];
    const col = headers.findIndex(h => String(h || '').trim() === 'Remind');
    if (col >= 0) team.deleteColumn(col + 1);
  }
  return { members: members.length, spaces: spaceNames.length };
}

function legacyRemindByName_(team) {
  const width = team.getLastColumn();
  if (width < 1) return null;
  const headers = team.getRange(1, 1, 1, width).getValues()[0];
  const col = headers.findIndex(h => String(h || '').trim() === 'Remind');
  if (col < 0 || team.getLastRow() < 2) return col < 0 ? null : {};
  const map = {};
  team.getRange(2, 1, team.getLastRow() - 1, col + 1).getValues().forEach(row => {
    const name = String(row[0] || '').trim();
    if (name) map[name] = row[col] === true;
  });
  return map;
}

function readReminderMatrix_(ss) {
  const sh = ss.getSheetByName(SHEETS.MATRIX);
  const out = {};
  if (!sh || sh.getLastRow() < 2 || sh.getLastColumn() < 2) return out;
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h || '').trim());
  sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues().forEach(row => {
    const name = String(row[0] || '').trim();
    if (!name) return;
    out[name] = {};
    headers.slice(1).forEach((space, i) => {
      if (space) out[name][space] = row[i + 1] === true;
    });
  });
  return out;
}

function ensureSchedulesSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(SHEETS.SCHEDULES);
  if (!sh) sh = ss.insertSheet(SHEETS.SCHEDULES);
  SCHEDULE_HEADERS.forEach((h, i) => sh.getRange(1, i + 1).setValue(h).setFontWeight('bold'));
  sh.setFrozenRows(1);
  const known = {};
  if (sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach((row, i) => {
      const job = String(row[0] || '').trim();
      if (job) known[job] = i + 2;
    });
  }
  SCHEDULE_DEFAULTS.forEach(row => {
    if (!known[row[0]]) sh.appendRow(row);
  });
  const dailyRow = known['Daily post'];
  if (dailyRow) {
    const currentDays = String(sh.getRange(dailyRow, 3).getValue() || '').trim();
    const nextDays = Logic.dailyPostDays(currentDays);
    if (nextDays && nextDays !== currentDays) sh.getRange(dailyRow, 3).setValue(nextDays);
  }
  const body = Math.max(sh.getLastRow() - 1, 1);
  sh.getRange(2, 2, body, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  sh.getRange(1, 3).setNote('Comma-separated: Mon,Tue,Wed,Thu,Fri,Sat,Sun');
  sh.getRange(1, 5).setNote('Apps Script only accepts 0, 15, 30, or 45. The trigger can run up to about 15 minutes from that minute.');
  autoResize_(sh);
  return sh;
}

function readSchedules_(ss) {
  const sh = ss.getSheetByName(SHEETS.SCHEDULES) || ensureSchedulesSheet_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().map(row => ({
    job: String(row[0] || '').trim(),
    enabled: row[1] === true,
    days: String(row[2] || '').trim(),
    hour: Number(row[3]),
    minute: Number(row[4])
  })).filter(row => SCHEDULE_HANDLERS[row.job]);
}

function scheduleAllows_(jobName) {
  const row = readSchedules_(SpreadsheetApp.getActive()).find(item => item.job === jobName);
  if (!row || !row.enabled) return false;
  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  return Logic.isScheduledDay(row.days, ymdToDate_(today).getDay());
}

function installSchedulesFromSheet_() {
  const ss = SpreadsheetApp.getActive();
  ensureSchedulesSheet_();
  const handlers = Object.values(SCHEDULE_HANDLERS).concat([
    'postTodaysSummary_trigger',
    'formatGithubIssues_trigger'
  ]);
  ScriptApp.getProjectTriggers().forEach(trigger => {
    if (handlers.indexOf(trigger.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(trigger);
  });
  const weekdays = {
    Sun: ScriptApp.WeekDay.SUNDAY,
    Mon: ScriptApp.WeekDay.MONDAY,
    Tue: ScriptApp.WeekDay.TUESDAY,
    Wed: ScriptApp.WeekDay.WEDNESDAY,
    Thu: ScriptApp.WeekDay.THURSDAY,
    Fri: ScriptApp.WeekDay.FRIDAY,
    Sat: ScriptApp.WeekDay.SATURDAY
  };
  readSchedules_(ss).forEach(row => {
    const check = Logic.validateSchedule(row.days, row.hour, row.minute);
    if (!row.enabled || !check.ok) return;
    const handler = SCHEDULE_HANDLERS[row.job];
    if (row.job === 'Weekly roll-up') {
      check.days.forEach(day => {
        ScriptApp.newTrigger(handler).timeBased().onWeekDay(weekdays[day]).atHour(check.hour).nearMinute(check.minute).create();
      });
      return;
    }
    ScriptApp.newTrigger(handler).timeBased().atHour(check.hour).nearMinute(check.minute).everyDays(1).create();
  });
  ensureGithubIssuesTrigger_();
}

function installOperationalTriggers_() {
  installSchedulesFromSheet_();
}

function applySchedulesFromMenu() {
  installSchedulesFromSheet_();
  const lines = readSchedules_(SpreadsheetApp.getActive()).map(row => {
    if (!row.enabled) return row.job + ': disabled (edit the Schedules sheet to enable)';
    const check = Logic.validateSchedule(row.days, row.hour, row.minute);
    if (!check.ok) return row.job + ': not installed. ' + check.error;
    return row.job + ': ' + row.days + ' at ' +
      Logic.formatClockTime(row.hour, row.minute) + ' IST';
  });
  lines.push('GitHub issues: every hour, today\'s rows only');
  SpreadsheetApp.getUi().alert(
    'Triggers reinstalled from the Schedules sheet.\n' +
    'Edit that sheet (days / hour / minute / Enabled), then run this again.\n\n' +
    lines.join('\n')
  );
}

function promptSchedule_(jobName) {
  const ui = SpreadsheetApp.getUi();
  const daysResp = ui.prompt(jobName + ' days', 'Comma-separated days, such as Mon,Tue,Wed,Thu,Fri,Sat,Sun. Cancel aborts.', ui.ButtonSet.OK_CANCEL);
  if (daysResp.getSelectedButton() !== ui.Button.OK) return;
  const hourResp = ui.prompt(jobName + ' hour', 'Whole hour from 0 to 23, Asia/Kolkata. Cancel aborts.', ui.ButtonSet.OK_CANCEL);
  if (hourResp.getSelectedButton() !== ui.Button.OK) return;
  const minuteResp = ui.prompt(jobName + ' minute', 'Use 0, 15, 30, or 45. Cancel aborts.', ui.ButtonSet.OK_CANCEL);
  if (minuteResp.getSelectedButton() !== ui.Button.OK) return;
  const check = Logic.validateSchedule(daysResp.getResponseText(), Number(hourResp.getResponseText()), Number(minuteResp.getResponseText()));
  if (!check.ok) { ui.alert(check.error); return; }
  const sh = ensureSchedulesSheet_();
  const values = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues() : [];
  let at = values.findIndex(row => String(row[0] || '').trim() === jobName);
  const stored = [jobName, true, check.days.join(','), check.hour, check.minute];
  if (at < 0) sh.appendRow(stored);
  else sh.getRange(at + 2, 1, 1, 5).setValues([stored]);
  installSchedulesFromSheet_();
  ui.alert(jobName + ' will run on ' + check.days.join(',') + ' at ' + check.hour + ':' + String(check.minute).padStart(2, '0') + ' IST. Apps Script may start it up to about 15 minutes from that minute.');
}

function setReminderSchedule() { promptSchedule_('Reminder'); }
function setDailyPostSchedule() { promptSchedule_('Daily post'); }
function setWeeklyRollupSchedule() { promptSchedule_('Weekly roll-up'); }
function setSpaceAccessSchedule() { promptSchedule_('Space access'); }

function refreshSpaceAccess() {
  const result = refreshSpaceAccess_();
  const ui = SpreadsheetApp.getUi();
  if (result.empty) {
    ui.alert('The Spaces column is empty. Pick Chat spaces from the multi-select dropdown on Team column E (sourced from Chat Spaces), then run this again.');
    return;
  }
  ui.alert('Reminder matrix updated from the Spaces column for ' + result.members + ' member(s).');
}

function refreshSpaceAccess_trigger() {
  if (!scheduleAllows_('Space access')) return;
  refreshSpaceAccess_();
}

function refreshSpaceAccess_() {
  const team = ensureTeamSheet_();
  const lists = readMemberSpaceLists_(team);
  const filled = Object.keys(lists).some(name => lists[name].length);
  if (!filled) return { members: 0, empty: true };
  PropertiesService.getScriptProperties().setProperty('SPACE_ACCESS_SYNCED', '1');
  const matrix = syncReminderMatrix_();
  return { members: matrix.members, empty: false };
}

function writeMemberSpaceColumn_(spaceMembers) {
  const team = ensureTeamSheet_();
  const members = readTeamRows_(team);
  if (!members.length) return;
  members.forEach(member => {
    team.getRange(member.row, 5).setValue(
      Logic.formatSpaceList(Logic.spacesForMember(Logic.chatUserKey(member.chat), spaceMembers))
    );
  });
}

function spaceAccessSynced_() {
  return PropertiesService.getScriptProperties().getProperty('SPACE_ACCESS_SYNCED') === '1';
}

function readMemberSpaceLists_(team) {
  const width = team.getLastColumn();
  const headers = width >= 1 ? team.getRange(1, 1, 1, width).getValues()[0] : [];
  const col = headers.findIndex(header => String(header || '').trim() === 'Spaces');
  const map = {};
  if (col < 0 || team.getLastRow() < 2) return map;
  team.getRange(2, 1, team.getLastRow() - 1, col + 1).getValues().forEach(row => {
    const name = String(row[0] || '').trim();
    if (name) map[name] = Logic.parseSpaceList(row[col]);
  });
  return map;
}

function onEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getLastColumn() < MEMBER_HEADERS.length) return;
  const headers = sheet.getRange(1, 1, 1, MEMBER_HEADERS.length).getValues()[0]
    .map(cell => String(cell || '').trim());
  if (MEMBER_HEADERS.some((header, i) => headers[i] !== header)) return;

  const spaceCol = MEMBER_HEADERS.indexOf('Space');
  const startRow = e.range.getRow();
  const numRows = e.range.getNumRows();
  const startCol = e.range.getColumn() - 1;
  const editedCols = [];
  for (let c = 0; c < e.range.getNumColumns(); c++) editedCols.push(startCol + c);

  const firstData = Math.max(startRow, 2);
  const lastData = startRow + numRows - 1;
  if (lastData < 2) return;

  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const spacesSheet = e.source.getSheetByName(SHEETS.SPACES);
  const valid = spacesSheet && spacesSheet.getLastRow() >= 2
    ? spacesSheet.getRange(2, 1, spacesSheet.getLastRow() - 1, 1).getValues()
      .map(row => String(row[0] || '').trim()).filter(Boolean)
    : [];
  const values = sheet.getRange(firstData, 1, lastData - firstData + 1, MEMBER_HEADERS.length).getValues();
  const prompt = values.some(row => Logic.needsSpacePrompt(
    editedCols, spaceCol, normalizeDateOnly_(row[0]), today, row[spaceCol], valid
  ));
  if (!prompt) return;
  e.source.toast(
    'Space chooses which Google Chat space receives this row in the daily post. Pick a name from the dropdown. A blank or invalid Space is not posted.',
    'Choose a Space for today',
    8
  );
}

function applySpaceDropdown_(sheet) {
  const spaces = sheet.getParent().getSheetByName(SHEETS.SPACES);
  if (!spaces) return;
  const col = MEMBER_HEADERS.indexOf('Space') + 1;
  const height = Math.max(sheet.getMaxRows() - 1, 1);
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(spaces.getRange('A2:A'), true)
    .setAllowInvalid(false)
    .build();
  sheet.getRange(2, col, height, 1).setDataValidation(rule);
}

/**
 * Copy the Team Spaces multi-select chip rule down column E.
 * Apps Script and the Sheets API cannot create "Allow multiple selections".
 * That flag is set once in the sheet UI (Dropdown from Chat Spaces!A2:A).
 * Calling setDataValidation here would replace chips with a single-select
 * arrow list, so this only PASTE_DATA_VALIDATION from E2.
 */
function applyTeamSpacesDropdown_(team) {
  if (!team || team.getMaxRows() < 2) return;
  const template = team.getRange(2, 5);
  if (!template.getDataValidation()) return;
  const height = Math.max(team.getMaxRows() - 1, 1);
  template.copyTo(
    team.getRange(2, 5, height, 1),
    SpreadsheetApp.CopyPasteType.PASTE_DATA_VALIDATION,
    false
  );
}

function postDailyUpdatesToChat() {
  postDailyUpdatesToChat_({ silent: false });
}

function postDailyUpdatesToChat_trigger() {
  ensureSchedulesSheet_();
  if (!scheduleAllows_('Daily post')) return;
  postDailyUpdatesToChat_({ silent: true });
}

function postDailyUpdatesToChat_(opts) {
  const silent = !!(opts && opts.silent);
  const ss = SpreadsheetApp.getActive();
  const spaces = ss.getSheetByName(SHEETS.SPACES);
  const team = ss.getSheetByName(SHEETS.TEAM);
  if (!spaces || !team) {
    if (!silent) SpreadsheetApp.getUi().alert('Team or Chat Spaces sheet is missing.');
    return;
  }
  ensureGithubIssuesTrigger_();
  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  try {
    formatGithubIssuesForYmds_([today]);
  } catch (e) {
    console.error('GitHub issue format before daily post failed: ' + errorMessage_(e));
  }
  const members = readTeamRows_(team);
  const configured = readConfiguredSpaces_(ss);
  if (!configured.length) {
    if (!silent) SpreadsheetApp.getUi().alert('No Chat space has both Configured checked and a webhook property set.');
    return;
  }
  const groupsBySpace = {};
  // One read per member. Reading the sheet again for every space makes
  // SpreadsheetApp fail with "a server error occurred" and posts nothing.
  members.forEach(m => {
    try {
      const sh = ss.getSheetByName(sanitizeSheetName_(m.name));
      const rows = readMemberBody_(sh);
      const issuePlans = readMemberIssuePlans_(sh);
      if (!rows.length) return;
      const label = chatLabel_(m);
      const parsed = Logic.collectSafe(rows, (row, index) => {
        const item = parsedMemberRow_(row);
        if (!item) return null;
        const plan = issuePlans[index];
        item.issueUrls = plan && plan.issues ? plan.issues.map(issue => issue.url) : [];
        return item;
      });
      if (parsed.skipped) console.error('Daily post skipped ' + parsed.skipped + ' row(s) for ' + m.name);
      parsed.values.forEach(item => {
        if (item.date !== today || !item.summary || !item.space) return;
        const summary = Logic.dailyCellText(item.summary, Logic.DAILY_SUMMARY_CHARS);
        const blockers = Logic.dailyCellText(item.blockers, Logic.DAILY_NOTE_CHARS);
        const plan = Logic.dailyCellText(item.plan, Logic.DAILY_NOTE_CHARS);
        if (!groupsBySpace[item.space]) groupsBySpace[item.space] = [];
        const list = groupsBySpace[item.space];
        let group = list.find(entry => entry.label === label);
        if (!group) {
          group = { label: label, lines: [] };
          list.push(group);
        }
        const hoursText = item.hours ? String(round1_(item.hours)) : '';
        group.lines.push(Logic.formatDailyUpdateLine(summary, hoursText, blockers, item.issueUrls, plan));
      });
    } catch (e) {
      console.error('Daily post skipped ' + m.name + ': ' + errorMessage_(e));
    }
  });

  let posted = 0;
  const failures = [];
  configured.forEach(space => {
    const groups = groupsBySpace[space.name];
    if (!groups || !groups.length) return;
    const text = Logic.buildDailySpaceMessage(space.name, today, groups, Logic.CHAT_MESSAGE_CHARS);
    try {
      sendToChat_(space.webhook, text);
      posted++;
    } catch (e) {
      const message = (e && e.message) ? e.message : String(e);
      failures.push({ name: space.name, error: message });
      console.error('Daily post failed for ' + space.name + ': ' + message);
      if (!silent) throw e;
    }
  });
  noteWebhookFailures_('Daily post', failures);

  if (!silent) {
    SpreadsheetApp.getUi().alert(posted
      ? `Posted today's updates to ${posted} configured space(s).`
      : 'No configured space had a matching update for today. Nothing was posted.');
  }
}

/* -------------------- Slack config & send -------------------- */

function setSlackWebhookUrl() {
  const ui = SpreadsheetApp.getUi();
  if (!SLACK_ENABLED) { ui.alert('Slack is disabled. Use Set Google Chat webhook URL.'); return; }
  const resp = ui.prompt('Slack Incoming Webhook URL', 'Paste the https://hooks.slack.com/services/... URL:', ui.ButtonSet.OK_CANCEL);
  if (resp.getSelectedButton() !== ui.Button.OK) return;
  const url = (resp.getResponseText() || '').trim();
  if (!/^https:\/\/hooks\.slack\.com\/services\//i.test(url)) {
    ui.alert('That does not look like a valid Incoming Webhook URL.');
    return;
  }
  PropertiesService.getScriptProperties().setProperty(PROP_KEYS.WEBHOOK, url);
  ui.alert('Saved in Script Properties as SLACK_WEBHOOK_URL.');
}

function testSlackWebhook() {
  if (!SLACK_ENABLED) { SpreadsheetApp.getUi().alert('Slack is disabled.'); return; }
  const webhook = PropertiesService.getScriptProperties().getProperty(PROP_KEYS.WEBHOOK);
  if (!webhook) { SpreadsheetApp.getUi().alert('Set Slack webhook URL first.'); return; }
  const now = new Date();
  const text = [
    '*Test from Google Sheets*',
    `Time: ${Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm z')}`,
    'This should render *bold*, _italics_, and mentions like <@U123ABC>.'
  ].join('\n');
  sendToSlack_(webhook, text);
  SpreadsheetApp.getUi().alert('Test sent. Check Slack.');
}

function sendToSlack_(webhook, text) {
  if (!SLACK_ENABLED || !webhook) return;
  const payload = {
    text, // fallback
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }]
  };
  UrlFetchApp.fetch(webhook, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}

/* -------------------- Google Chat webhook -------------------- */

/** @deprecated Use setGoogleChatWebhookForSpace from the menu. Kept for older triggers/docs. */
function setGoogleChatWebhookUrl() {
  setGoogleChatWebhookForSpace();
}

function setGoogleChatWebhookForSpace() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActive();
  ensureChatSpacesSheet_(SPACE_ROWS);
  const spaces = ss.getSheetByName(SHEETS.SPACES);
  if (!spaces || spaces.getLastRow() < 2) {
    ui.alert('Chat Spaces sheet is missing.');
    return;
  }
  const rows = spaces.getRange(2, 1, spaces.getLastRow() - 1, 3).getValues()
    .map(r => ({
      name: String(r[0] || '').trim(),
      spaceId: String(r[1] || '').trim(),
      prop: String(r[2] || '').trim()
    }))
    .filter(r => r.name && r.prop);
  if (!rows.length) {
    ui.alert('No Chat Spaces rows with a webhook property name.');
    return;
  }
  const nameResp = ui.prompt(
    'Chat space name',
    'Exact name from Chat Spaces column A. Examples: ' + rows.slice(0, 3).map(r => r.name).join(', '),
    ui.ButtonSet.OK_CANCEL
  );
  if (nameResp.getSelectedButton() !== ui.Button.OK) return;
  const spaceName = String(nameResp.getResponseText() || '').trim();
  const row = rows.find(r => r.name === spaceName);
  if (!row) {
    ui.alert('No Chat Spaces row named "' + spaceName + '". Use the exact column A value.');
    return;
  }
  const urlResp = ui.prompt(
    'Webhook URL for ' + spaceName,
    'Open that space → Apps & integrations → Incoming webhooks → copy the URL for property ' + row.prop + '.',
    ui.ButtonSet.OK_CANCEL
  );
  if (urlResp.getSelectedButton() !== ui.Button.OK) return;
  const url = normalizeChatWebhookUrl_(urlResp.getResponseText());
  if (!isChatWebhookUrl_(url)) {
    ui.alert('That is not a Google Chat incoming webhook URL.');
    return;
  }
  const match = url.match(/\/spaces\/([^/]+)\/messages/i);
  if (row.spaceId && match && match[1] !== row.spaceId) {
    ui.alert(
      'That webhook is for space id ' + match[1] + ', but Chat Spaces lists ' + row.spaceId +
      ' for ' + spaceName + '. Recreate the webhook in the correct space.'
    );
    return;
  }
  PropertiesService.getScriptProperties().setProperty(row.prop, url);
  readConfiguredSpaces_(ss);
  ui.alert('Saved webhook for ' + spaceName + ' as Script Property ' + row.prop + '.');
}

/** @deprecated Use testAllGoogleChatWebhooks from the menu. */
function testGoogleChatWebhook() {
  testAllGoogleChatWebhooks();
}

function testAllGoogleChatWebhooks() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActive();
  ensureChatSpacesSheet_(SPACE_ROWS);
  const spaces = ss.getSheetByName(SHEETS.SPACES);
  if (!spaces || spaces.getLastRow() < 2) {
    ui.alert('Chat Spaces sheet is missing.');
    return;
  }
  const props = PropertiesService.getScriptProperties();
  const rows = spaces.getRange(2, 1, spaces.getLastRow() - 1, 3).getValues();
  const now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm z');
  const ok = [];
  const bad = [];
  rows.forEach(r => {
    const name = String(r[0] || '').trim();
    const prop = String(r[2] || '').trim();
    if (!name || !prop) return;
    const webhook = props.getProperty(prop);
    if (!webhook) {
      bad.push(name + ' (missing property ' + prop + ')');
      return;
    }
    try {
      sendToChat_(webhook, '*Daily Progress webhook test*\nSpace: ' + name + '\nTime: ' + now);
      ok.push(name);
    } catch (e) {
      const message = (e && e.message) ? e.message : String(e);
      bad.push(name + ' — ' + message);
      console.error('Webhook test failed for ' + name + ': ' + message);
    }
  });
  readConfiguredSpaces_(ss);
  ui.alert(
    (ok.length ? ('OK (' + ok.length + '): ' + ok.join(', ') + '\n\n') : '') +
    (bad.length ? ('Failed (' + bad.length + '): ' + bad.join('\n')) : 'All listed webhooks responded.')
  );
}

function sendToChat_(webhook, text) {
  const url = normalizeChatWebhookUrl_(webhook);
  if (!url) throw new Error('Google Chat webhook URL is not set.');
  if (!isChatWebhookUrl_(url)) {
    throw new Error(
      'Google Chat webhook URL is invalid (missing key/token, or HTML-escaped &amp;). ' +
      'Re-save the Script Property with a normal & between query params.'
    );
  }
  const chunks = chunkChatText_(text, 3500);
  chunks.forEach(part => {
    const res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      payload: JSON.stringify({ text: part }),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code < 200 || code >= 300) {
      const body = String(res.getContentText() || '').slice(0, 180);
      throw new Error(
        'Google Chat webhook failed (HTTP ' + code + '). ' +
        'Re-copy the incoming webhook URL into the Script Property for this space. ' +
        body
      );
    }
  });
}

function dailyPostTimeLabel_() {
  const row = readSchedules_(SpreadsheetApp.getActive()).find(item => item.job === 'Daily post');
  if (!row || !row.enabled) return '';
  const clock = Logic.formatClockTime(row.hour, row.minute);
  return clock ? (clock + ' IST') : '';
}

function noteWebhookFailures_(jobLabel, failures) {
  if (!failures || !failures.length) return;
  const detail = failures.map(f => f.name + ': ' + f.error).join(' | ');
  console.error(jobLabel + ' webhook failures: ' + detail);
}

function isChatWebhookUrl_(url) {
  return /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[^/]+\/messages\?(?:[^#]*&)?key=[^&]+&token=[^&\s]+/i.test(url)
    || /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[^/]+\/messages\?(?:[^#]*&)?token=[^&]+&key=[^&\s]+/i.test(url);
}

function chunkChatText_(text, maxLen) {
  return Logic.chunkChatByMember(text, maxLen);
}

/* -------------------- Daily POST (19:00 IST, every day) -------------------- */

function installDailyTrigger_2030IST() {
  const fn = 'postTodaysSummary_trigger';
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === fn).forEach(ScriptApp.deleteTrigger);
  ScriptApp.newTrigger(fn).timeBased().atHour(20).nearMinute(30).everyDays(1).create();
  SpreadsheetApp.getUi().alert('Installed daily post ~8:30 PM IST. A logged row is posted on that calendar day, including Saturday, Sunday, and a holiday.');
}

function removeDailyTriggers() {
  const fn = 'postTodaysSummary_trigger';
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === fn) { ScriptApp.deleteTrigger(t); n++; } });
  SpreadsheetApp.getUi().alert(`Removed ${n} daily post trigger(s).`);
}

function postTodaysSummary() { return postTodaysSummary_({ silent: false }); }
function postTodaysSummary_trigger() { return postTodaysSummary_({ silent: true }); }

function postTodaysSummary_(opts) {
  const silent = !!opts?.silent;
  if (!SLACK_ENABLED) {
    if (!silent) SpreadsheetApp.getUi().alert('Slack posting is disabled. The 6:00 PM reminder and the Monday roll-up go to Google Chat.');
    return;
  }

  const webhook = PropertiesService.getScriptProperties().getProperty(PROP_KEYS.WEBHOOK);
  if (!webhook) { if (!silent) SpreadsheetApp.getUi().alert('Slack webhook URL not set.'); return; }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const team = ss.getSheetByName(SHEETS.TEAM);
  if (!team) { if (!silent) SpreadsheetApp.getUi().alert('Team sheet not found.'); return; }

  const members = readTeamRows_(team);

  const mentionByName = {};
  members.forEach(m => mentionByName[m.name] = (m.slack || '').trim());

  const todayStr = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const summaryByName = {};
  const hoursByName = {};
  const plansByName = {};

  members.forEach(m => {
    const sh = ss.getSheetByName(sanitizeSheetName_(m.name));
    if (!sh) return;
    const numRows = Math.max(0, sh.getLastRow() - 1);
    if (numRows <= 0) return;

    const rng = sh.getRange(2, 1, numRows, Math.max(sh.getLastColumn(), MEMBER_HEADERS.length)).getValues();
    const entries = [];
    const plans = [];

    rng.forEach(row => {
      const rowDate = normalizeDateOnly_(row[0]);
      const summary = (row[1] || '').toString().trim();
      const hoursVal = row[2];
      const blockers = (row[3] || '').toString().trim();
      const plan = (row[4] || '').toString().trim();
      if (rowDate !== todayStr) return;

      const hoursNum = parseHoursToNumber_(hoursVal);
      if (summary) entries.push({ summary, hoursNum, blockers });
      if (plan) plans.push(plan);
    });

    if (entries.length) {
      summaryByName[m.name] = entries;
      hoursByName[m.name] = entries.reduce((a, e) => a + (e.hoursNum || 0), 0);
    }
    if (plans.length) plansByName[m.name] = plans;
  });

  const names = Array.from(new Set(Object.keys(summaryByName).concat(Object.keys(plansByName))))
    .sort((a, b) => a.localeCompare(b));
  if (!names.length) { if (!silent) SpreadsheetApp.getUi().alert('No updates for today.'); return; }

  const now = new Date();
  const lines = [
    `*Daily Progress — ${Utilities.formatDate(now, TZ, 'EEE, MMM d, yyyy')}*`,
    ''
  ];

  names.forEach(name => {
    const totalH = hoursByName[name] || 0;
    const who = mentionByName[name] ? mentionByName[name] : `*${name}*`; // mention if present
    lines.push(`• ${who} ${totalH ? `(${round1_(totalH)}h total)` : ''}`);

    (summaryByName[name] || []).forEach(e => {
      const parts = ['– ' + e.summary];
      if (e.hoursNum) parts.push(`(${round1_(e.hoursNum)}h)`);
      if (e.blockers) parts.push(`• Blockers: ${e.blockers}`);
      lines.push('   ' + parts.join(' '));
    });

    (plansByName[name] || []).forEach(p => lines.push('   → Tomorrow: ' + p));
    lines.push('');
  });

  const text = lines.join('\n');
  sendToSlack_(webhook, text);
  if (!silent) SpreadsheetApp.getUi().alert('Posted today’s summary to Slack.');
}

/* -------------------- Reminders -------------------- */

function sendReminderNow() { return sendReminder_({ silent: false }); }

function sendReminder_trigger() {
  if (!scheduleAllows_('Reminder')) return;
  return sendReminder_({ silent: true });
}

function errorMessage_(e) {
  return (e && e.message) ? e.message : String(e);
}

function readGrid_(sheet, numCols, label) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const numRows = sheet.getLastRow() - 1;
  const width = Math.max(1, numCols);
  const name = label || sheet.getName();
  const readRow = (rowNumber) => {
    try {
      return sheet.getRange(rowNumber, 1, 1, width).getValues()[0];
    } catch (valuesErr) {
      try {
        return sheet.getRange(rowNumber, 1, 1, width).getDisplayValues()[0];
      } catch (displayErr) {
        console.error(name + ' row ' + rowNumber + ' skipped: ' + errorMessage_(displayErr));
        return null;
      }
    }
  };
  try {
    return sheet.getRange(2, 1, numRows, width).getValues();
  } catch (rangeErr) {
    console.error(name + ' range read failed: ' + errorMessage_(rangeErr));
    const rows = [];
    for (let i = 0; i < numRows; i++) rows.push(readRow(i + 2));
    return rows;
  }
}

function readMemberBody_(sheet) {
  return readGrid_(sheet, MEMBER_HEADERS.length, sheet ? sheet.getName() : 'member');
}

function parsedMemberRow_(row) {
  if (!row) return null;
  const spaceCol = MEMBER_HEADERS.indexOf('Space');
  return {
    date: normalizeDateOnly_(Logic.cellText(row[0])),
    summary: Logic.cellText(row[1]),
    hours: parseHoursToNumber_(Logic.cellText(row[2])),
    blockers: Logic.cellText(row[3]),
    plan: Logic.cellText(row[4]),
    space: Logic.cellText(row[spaceCol])
  };
}

function memberUpdateRows_(sh, memberName) {
  const parsed = Logic.collectSafe(readMemberBody_(sh), row => parsedMemberRow_(row));
  if (parsed.skipped) console.error('Reminder skipped ' + parsed.skipped + ' row(s) for ' + (memberName || 'a member'));
  return parsed.values.map(item => ({
    date: item.date,
    summary: item.summary,
    space: item.space
  }));
}

function sendReminder_(opts) {
  const silent = !!(opts && opts.silent);
  const ss = SpreadsheetApp.getActive();
  const team = ss.getSheetByName(SHEETS.TEAM);
  if (!team) { if (!silent) SpreadsheetApp.getUi().alert('Team sheet not found.'); return; }
  const matrix = readReminderMatrix_(ss);
  if (!Object.keys(matrix).length) {
    if (!silent) SpreadsheetApp.getUi().alert('The reminder matrix is empty. Use Sync reminder matrix first.');
    return;
  }

  const todayStr = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const dateLabel = Utilities.formatDate(new Date(), TZ, 'EEE, MMM d, yyyy');
  const sheetUrl = ss.getUrl();
  const dailyPostTime = dailyPostTimeLabel_();
  const members = readTeamRows_(team);
  const spaces = readConfiguredSpaces_(ss);
  const missingBySpace = {};

  members.forEach(member => {
    const checks = matrix[member.name] || {};
    let rows = [];
    try {
      rows = memberUpdateRows_(ss.getSheetByName(sanitizeSheetName_(member.name)), member.name);
    } catch (e) {
      console.error('Reminder skipped ' + member.name + ': ' + errorMessage_(e));
    }
    spaces.forEach(space => {
      if (checks[space.name] !== true) return;
      if (Logic.hasUpdateForSpace(rows, todayStr, space.name)) return;
      if (!missingBySpace[space.name]) missingBySpace[space.name] = { webhook: space.webhook, labels: [] };
      missingBySpace[space.name].labels.push(chatLabel_(member));
    });
  });

  const posted = [];
  const failures = [];
  Object.keys(missingBySpace).forEach(spaceName => {
    const item = missingBySpace[spaceName];
    try {
      sendToChat_(item.webhook, Logic.reminderText(spaceName, dateLabel, item.labels, sheetUrl, dailyPostTime));
      posted.push(spaceName);
    } catch (err) {
      const message = (err && err.message) ? err.message : String(err);
      failures.push({ name: spaceName, error: message });
      if (!silent) SpreadsheetApp.getUi().alert(spaceName + ': ' + message);
      else console.error(spaceName, err);
    }
  });
  noteWebhookFailures_('Reminder', failures);

  if (!silent) {
    SpreadsheetApp.getUi().alert(posted.length
      ? 'Reminder posted to: ' + posted.join(', ')
      : 'No configured space had a missing member. Nothing was posted.');
  }
}

/* -------------------- Weekly roll-up -------------------- */

function runWeeklyRollupNow() {
  weeklyCollatePreviousWeek_({ silent: false });
}

function weeklyRollup_trigger() {
  if (!scheduleAllows_('Weekly roll-up')) return;
  weeklyCollatePreviousWeek_({ silent: true });
}

/**
 * Previous week (Mon–Sun) before the run, in Asia/Kolkata.
 * One Weekly Rollup row per space + member, and one Chat post per configured space.
 */
function weeklyCollatePreviousWeek_(opts) {
  const silent = !!opts?.silent;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const team = ss.getSheetByName(SHEETS.TEAM);
  if (!team) { if (!silent) SpreadsheetApp.getUi().alert('Team sheet not found.'); return; }

  ensureGithubIssuesTrigger_();
  const { weekStartYMD, weekEndYMD } = getPreviousWeekRangeIST_();
  try {
    formatGithubIssuesForYmds_(Logic.datesInRange(weekStartYMD, weekEndYMD));
  } catch (e) {
    console.error('GitHub issue format before weekly roll-up failed: ' + errorMessage_(e));
  }
  const members = readTeamRows_(team);
  const bySpace = {};

  members.forEach(member => {
    let data = [];
    try {
      data = readMemberBody_(ss.getSheetByName(sanitizeSheetName_(member.name)));
    } catch (e) {
      console.error('Weekly roll-up skipped ' + member.name + ': ' + errorMessage_(e));
      return;
    }
    const buckets = {};
    const parsed = Logic.collectSafe(data, row => parsedMemberRow_(row));
    if (parsed.skipped) console.error('Weekly roll-up skipped ' + parsed.skipped + ' row(s) for ' + member.name);
    parsed.values.forEach(item => {
      const rowYMD = item.date;
      if (!Logic.ymdInInclusiveRange(rowYMD, weekStartYMD, weekEndYMD)) return;
      if (!item.summary || !item.space) return;
      let prettyDate = rowYMD;
      try {
        prettyDate = Utilities.formatDate(ymdToDate_(rowYMD), TZ, 'EEE, MMM d');
      } catch (e) {
        prettyDate = rowYMD;
      }
      const hoursText = item.hours ? String(round1_(item.hours)) : '';
      const line = Logic.formatWeeklyEntryLine(prettyDate, item.summary, hoursText, item.blockers);
      if (!buckets[item.space]) buckets[item.space] = [];
      buckets[item.space].push({
        ymd: rowYMD,
        line: line,
        summary: item.summary,
        blockers: item.blockers
      });
    });
    Object.keys(buckets).forEach(spaceName => {
      const entries = buckets[spaceName].slice().sort((a, b) =>
        String(a.ymd || '').localeCompare(String(b.ymd || ''))
      );
      if (!bySpace[spaceName]) bySpace[spaceName] = [];
      bySpace[spaceName].push({
        member: member.name,
        label: chatLabel_(member),
        entries: entries,
        text: entries.map(e => e.line).join('\n')
      });
    });
  });

  const spaceNames = Object.keys(bySpace);
  if (!spaceNames.length) {
    console.log('WEEKLY none ' + weekStartYMD + ' -> ' + weekEndYMD);
    if (!silent) SpreadsheetApp.getUi().alert(`No space-tagged summaries for ${weekStartYMD} → ${weekEndYMD}.`);
    return;
  }

  const wk = ensureWeeklySheet_(ss);
  const existingMap = {};
  if (wk.getLastRow() > 1) {
    readGrid_(wk, 4, 'Weekly Rollup').forEach((r, i) => {
      if (!r) return;
      try {
        const startKey = normalizeDateOnly_(r[0]) || Logic.cellText(r[0]);
        const key = `${startKey}|${Logic.cellText(r[2])}|${Logic.cellText(r[3])}`;
        if (startKey) existingMap[key] = i + 2;
      } catch (e) {
        console.error('Weekly roll-up index row ' + (i + 2) + ' skipped: ' + errorMessage_(e));
      }
    });
  }

  spaceNames.forEach(spaceName => {
    bySpace[spaceName].forEach(col => {
      try {
        const key = `${weekStartYMD}|${spaceName}|${col.member}`;
        const rowNum = existingMap[key];
        if (rowNum) {
          wk.getRange(rowNum, 2).setValue(weekEndYMD);
          wk.getRange(rowNum, 5).setValue(col.text).setWrap(true);
        } else {
          wk.appendRow([weekStartYMD, weekEndYMD, spaceName, col.member, col.text]);
          wk.getRange(wk.getLastRow(), 5).setWrap(true);
        }
      } catch (e) {
        console.error('Weekly roll-up could not save ' + col.member + ' for ' + spaceName + ': ' + errorMessage_(e));
      }
    });
  });
  try {
    autoResize_(wk);
  } catch (e) {
    console.error('Weekly roll-up resize skipped: ' + errorMessage_(e));
  }

  const summariesSheet = ensureWeeklySpaceSummariesSheet_(ss);
  const summaryMap = readWeeklySpaceSummaries_(summariesSheet);
  const configured = {};
  readConfiguredSpaces_(ss).forEach(space => { configured[space.name] = space.webhook; });
  const dryRun = !!(opts && opts.dryRun);
  const forceSummary = !!(opts && opts.forceSummary);
  const llmReady = openRouterSummaryEnabled_();
  let posted = 0;
  let summarized = 0;
  const skipped = [];
  const failures = [];
  const rollupDeadline = Date.now() + 4 * 60 * 1000;
  spaceNames.forEach((spaceName, spaceIndex) => {
    try {
    const webhook = configured[spaceName];
    if (!webhook) { skipped.push(spaceName); return; }
    const blocks = bySpace[spaceName];
    // bySpace only includes spaces with at least one previous-week update; guard anyway.
    if (!Logic.hasWeeklyMemberContent(blocks)) return;
    const summaryKey = `${weekStartYMD}|${spaceName}`;
    let aiSummary = forceSummary ? '' : (summaryMap[summaryKey] || '');
    if (aiSummary && !Logic.weeklyStoredSummaryIsUsable(aiSummary, blocks)) {
      console.log('Weekly summary for ' + spaceName + ' was cut off or missed a member; generating again.');
      aiSummary = '';
    }
    if (!aiSummary && llmReady && !dryRun) {
      if (spaceIndex > 0) Utilities.sleep(1500);
      aiSummary = summarizeWeeklySpaceWithOpenRouter_(
        spaceName, weekStartYMD, weekEndYMD, blocks, rollupDeadline
      );
      if (aiSummary) {
        try {
          writeWeeklySpaceSummary_(summariesSheet, weekStartYMD, weekEndYMD, spaceName, aiSummary);
          summaryMap[summaryKey] = aiSummary;
          summarized++;
        } catch (e) {
          console.error('Weekly summary was not stored for ' + spaceName + ': ' + errorMessage_(e));
        }
      }
    }
    if (dryRun) {
      console.log('DRY ' + spaceName + ' members=' + blocks.length + ' llm=' + (aiSummary ? 'yes' : 'no'));
      posted++;
      return;
    }
    const message = Logic.buildWeeklyChatMessage(spaceName, weekStartYMD, weekEndYMD, aiSummary, blocks);
    try {
      sendToChat_(webhook, message);
      posted++;
    } catch (e) {
      const errMsg = (e && e.message) ? e.message : String(e);
      skipped.push(spaceName);
      failures.push({ name: spaceName, error: errMsg });
      console.error('Weekly post failed for ' + spaceName + ': ' + errMsg);
    }
    } catch (e) {
      const errMsg = errorMessage_(e);
      skipped.push(spaceName);
      failures.push({ name: spaceName, error: errMsg });
      console.error('Weekly roll-up skipped ' + spaceName + ': ' + errMsg);
    }
  });
  noteWebhookFailures_('Weekly roll-up', failures);

  if (!silent) {
    const skipNote = skipped.length ? ` Not posted (no webhook / failed): ${skipped.join(', ')}.` : '';
    const llmNote = llmReady ? ` LLM summaries written: ${summarized}.` : '';
    SpreadsheetApp.getUi().alert(
      `Weekly roll-up saved for ${weekStartYMD} → ${weekEndYMD}. Posted to ${posted} space(s).${llmNote}${skipNote}`
    );
  } else if (skipped.length) {
    console.log('Weekly roll-up skipped spaces without a webhook: ' + skipped.join(', '));
  }
}

function ensureWeeklySheet_(ss) {
  let wk = ss.getSheetByName(SHEETS.WEEKLY);
  if (!wk) wk = ss.insertSheet(SHEETS.WEEKLY);
  const headerC = (wk.getRange(1, 3).getValue() || '').toString().trim();
  if (headerC === 'Member') wk.insertColumnBefore(3);
  WEEKLY_HEADERS.forEach((h, i) => {
    if ((wk.getRange(1, i + 1).getValue() || '').toString().trim() !== h) {
      wk.getRange(1, i + 1).setValue(h).setFontWeight('bold');
    }
  });
  wk.setFrozenRows(1);
  wk.getRange('E:E').setWrap(true);
  return wk;
}

function ensureWeeklySpaceSummariesSheet_(ss) {
  let sh = ss.getSheetByName(SHEETS.WEEKLY_AI);
  if (!sh) sh = ss.insertSheet(SHEETS.WEEKLY_AI);
  WEEKLY_AI_HEADERS.forEach((h, i) => {
    if ((sh.getRange(1, i + 1).getValue() || '').toString().trim() !== h) {
      sh.getRange(1, i + 1).setValue(h).setFontWeight('bold');
    }
  });
  sh.getRange(1, 4).setNote(
    'OpenRouter summary for this space and week. Reused on re-runs unless forceSummary is set. Not a secret.'
  );
  sh.setFrozenRows(1);
  sh.getRange('D:D').setWrap(true);
  return sh;
}

function readWeeklySpaceSummaries_(sheet) {
  const map = {};
  Logic.collectSafe(readGrid_(sheet, 4, 'Weekly Space Summaries'), row => {
    const start = normalizeDateOnly_(row[0]) || Logic.cellText(row[0]);
    const space = Logic.cellText(row[2]);
    const summary = Logic.cellText(row[3]);
    if (start && space && summary) map[`${start}|${space}`] = summary;
    return true;
  });
  return map;
}

function writeWeeklySpaceSummary_(sheet, weekStartYMD, weekEndYMD, spaceName, summary) {
  const text = Logic.sanitizeWeeklySummary(summary);
  if (!sheet || !text) return;
  const key = `${weekStartYMD}|${spaceName}`;
  if (sheet.getLastRow() >= 2) {
    const values = readGrid_(sheet, 4, 'Weekly Space Summaries');
    for (let i = 0; i < values.length; i++) {
      if (!values[i]) continue;
      const start = normalizeDateOnly_(values[i][0]) || String(values[i][0] || '').trim();
      const space = String(values[i][2] || '').trim();
      if (`${start}|${space}` === key) {
        sheet.getRange(i + 2, 2).setValue(weekEndYMD);
        sheet.getRange(i + 2, 4).setValue(text).setWrap(true);
        return;
      }
    }
  }
  sheet.appendRow([weekStartYMD, weekEndYMD, spaceName, text]);
  sheet.getRange(sheet.getLastRow(), 4).setWrap(true);
}

function openRouterSummaryEnabled_() {
  const props = PropertiesService.getScriptProperties();
  const flag = String(props.getProperty(PROP_KEYS.OPENROUTER_ENABLED) || '1').trim().toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off' || flag === 'no') return false;
  return !!String(props.getProperty(PROP_KEYS.OPENROUTER_KEY) || '').trim();
}

function setOpenRouterApiKey() {
  const ui = SpreadsheetApp.getUi();
  const resp = ui.prompt(
    'OpenRouter API key',
    'Paste the key from openrouter.ai. Stored as OPENROUTER_API_KEY. Leave blank to clear. ' +
      'Optional Script Property OPENROUTER_MODEL: comma-separated model ids (default ' +
      DEFAULT_OPENROUTER_MODELS + '). Set OPENROUTER_ENABLED=0 to disable without deleting the key.',
    ui.ButtonSet.OK_CANCEL
  );
  if (resp.getSelectedButton() !== ui.Button.OK) return;
  const key = (resp.getResponseText() || '').trim();
  const props = PropertiesService.getScriptProperties();
  if (!key) {
    props.deleteProperty(PROP_KEYS.OPENROUTER_KEY);
    ui.alert('OPENROUTER_API_KEY cleared. Weekly posts will skip LLM summaries.');
    return;
  }
  props.setProperty(PROP_KEYS.OPENROUTER_KEY, key);
  props.setProperty(PROP_KEYS.OPENROUTER_MODEL, DEFAULT_OPENROUTER_MODELS);
  if (!props.getProperty(PROP_KEYS.OPENROUTER_ENABLED)) {
    props.setProperty(PROP_KEYS.OPENROUTER_ENABLED, '1');
  }
  ui.alert(
    'Saved OPENROUTER_API_KEY and free-tier models (' + DEFAULT_OPENROUTER_MODELS +
      '). Monday weekly posts send short bullets per member. A cut-off or line-by-line diary is generated again. A member still missing is summarized from that member\'s rows. If one model fails, the next model is tried. If every model fails, each member is a name line plus one bullet per logged item.'
  );
}

/**
 * Live free-tier ids. Retired :free ids in OPENROUTER_MODEL are dropped.
 * openrouter/free is always last so a stale property still reaches a live model.
 */
function openRouterModelList_() {
  const props = PropertiesService.getScriptProperties();
  return Logic.resolveOpenRouterModels(
    props.getProperty(PROP_KEYS.OPENROUTER_MODEL),
    DEFAULT_OPENROUTER_MODELS
  );
}

/**
 * Returns short bullets per member, or '' when every model fails
 * (the caller then posts one bullet per logged item).
 * Skips the API when the space has no previous-week member content.
 * A reply that stops early is not posted; that group is summarized again in smaller calls.
 */
function summarizeWeeklySpaceWithOpenRouter_(spaceName, weekStartYMD, weekEndYMD, memberBlocks, deadlineMs) {
  if (!Logic.hasWeeklyMemberContent(memberBlocks)) return '';
  const props = PropertiesService.getScriptProperties();
  const apiKey = String(props.getProperty(PROP_KEYS.OPENROUTER_KEY) || '').trim();
  if (!apiKey) return '';
  const models = openRouterModelList_();
  if (!models.length) return '';
  const headers = {
    Authorization: 'Bearer ' + apiKey,
    'HTTP-Referer': 'https://docs.google.com/spreadsheets/d/1NHSu_IvUWXnNJqyEbqnAydQ4joftWk6DP68RPQRgMX4',
    'X-Title': 'Daily Progress Logger weekly roll-up'
  };
  const deadline = deadlineMs || (Date.now() + 4 * 60 * 1000);
  const batches = Logic.planWeeklySummaryBatches(memberBlocks, spaceName, weekStartYMD, weekEndYMD);
  const parts = [];
  for (let b = 0; b < batches.length; b++) {
    const part = summarizeWeeklyBatch_(
      spaceName, weekStartYMD, weekEndYMD, batches[b], models, headers, deadline
    );
    if (part) parts.push(part);
  }
  return Logic.joinWeeklySummaryBullets(parts);
}

function summarizeWeeklyBatch_(spaceName, weekStartYMD, weekEndYMD, blocks, models, headers, deadlineMs) {
  if (!blocks || !blocks.length) return '';
  if (Date.now() > deadlineMs) {
    console.error('Weekly summary time budget used before ' + spaceName + ' (' + blocks.length + ' members).');
    return '';
  }
  const userPrompt = Logic.buildWeeklySummaryUserPrompt(spaceName, weekStartYMD, weekEndYMD, blocks);
  if (!String(userPrompt || '').trim()) return '';
  const maxTokens = Logic.weeklySummaryMaxTokens(blocks.length);
  for (let i = 0; i < models.length; i++) {
    const attempt = fetchOpenRouterWeekly_(models[i], userPrompt, maxTokens, headers, spaceName);
    if (!attempt || !String(attempt.text || '').trim()) {
      if (attempt) console.error('OpenRouter empty content model=' + models[i] + ' space=' + spaceName);
      continue;
    }
    const choice = Logic.selectWeeklyFallbackReply(
      [{ model: models[i], text: attempt.text, truncated: attempt.truncated }],
      blocks
    );
    if (choice.status === 'accepted') return choice.text;
    if (choice.status !== 'split') {
      console.error('Weekly summary rejected model=' + models[i] + ' space=' + spaceName);
      continue;
    }
    if (blocks.length <= 1) continue;
    console.log(
      'Weekly summary for ' + spaceName + ' was cut off at ' + blocks.length +
      ' members on ' + models[i] + '; splitting.'
    );
    if (Date.now() > deadlineMs) return '';
    const mid = Math.ceil(blocks.length / 2);
    Utilities.sleep(800);
    const left = summarizeWeeklyBatch_(
      spaceName, weekStartYMD, weekEndYMD, blocks.slice(0, mid), models, headers, deadlineMs
    );
    Utilities.sleep(800);
    const right = summarizeWeeklyBatch_(
      spaceName, weekStartYMD, weekEndYMD, blocks.slice(mid), models, headers, deadlineMs
    );
    return Logic.joinWeeklySummaryBullets([left, right]);
  }
  return '';
}

function fetchOpenRouterWeekly_(model, userPrompt, maxTokens, headers, spaceName) {
  const body = Logic.openRouterChatBody(model, Logic.WEEKLY_SUMMARY_SYSTEM, userPrompt, maxTokens);
  const options = {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    headers: headers,
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  };
  try {
    let res = UrlFetchApp.fetch(OPENROUTER_URL, options);
    let code = res.getResponseCode();
    if (code === 429 || code >= 500) {
      Utilities.sleep(2500);
      res = UrlFetchApp.fetch(OPENROUTER_URL, options);
      code = res.getResponseCode();
    }
    if (code < 200 || code >= 300) {
      console.error(
        'OpenRouter HTTP ' + code + ' model=' + model + ' space=' + spaceName + ': ' +
          String(res.getContentText() || '').slice(0, 300)
      );
      return null;
    }
    return Logic.readOpenRouterCompletion(JSON.parse(res.getContentText() || '{}'));
  } catch (e) {
    console.error(
      'OpenRouter failed model=' + model + ' space=' + spaceName + ': ' +
        ((e && e.message) ? e.message : e)
    );
    return null;
  }
}

function readConfiguredSpaces_(ss) {
  const sh = ss.getSheetByName(SHEETS.SPACES);
  if (!sh || sh.getLastRow() < 2) return [];
  const props = PropertiesService.getScriptProperties();
  const n = sh.getLastRow() - 1;
  const rows = sh.getRange(2, 1, n, 4).getValues();
  const flags = [];
  const out = [];
  rows.forEach(r => {
    const name = (r[0] || '').toString().trim();
    const prop = (r[2] || '').toString().trim();
    const webhook = prop ? normalizeChatWebhookUrl_(props.getProperty(prop)) : '';
    const on = !!(name && prop && webhook && isChatWebhookUrl_(webhook));
    flags.push([on]);
    if (on) out.push({ name, prop, webhook });
  });
  sh.getRange(2, 4, n, 1).setValues(flags);
  return out;
}

function normalizeChatWebhookUrl_(url) {
  return String(url || '').trim().replace(/&amp;/gi, '&');
}

/* -------------------- Weekly date helpers -------------------- */

function getPreviousWeekRangeIST_() {
  const todayYMD = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  return Logic.previousWeekRange(todayYMD);
}

function ymdToDate_(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0);
}

/* -------------------- Helpers -------------------- */

function ensureTeamSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let team = ss.getSheetByName(SHEETS.TEAM);
  if (!team) team = ss.insertSheet(SHEETS.TEAM);
  const width = Math.max(team.getLastColumn(), TEAM_HEADERS.length, 1);
  const have = team.getRange(1, 1, 1, width).getValues()[0];
  TEAM_HEADERS.forEach((h, i) => {
    if ((have[i] || '').toString().trim() !== h) team.getRange(1, i + 1).setValue(h).setFontWeight('bold');
  });
  team.getRange(1, 1).setNote('Member full name. Becomes the personal tab name.');
  team.getRange(1, 2).setNote('Slack id. Unused while Slack is disabled.');
  team.getRange(1, 3).setNote('Optional. @arcaai.com address used to fill the Chat mention. Reminders are not emailed.');
  team.getRange(1, 4).setNote('Google Chat mention: <users/USER_ID> or a numeric user id. Blank posts the name without a ping.');
  if (String(have[4] || '').trim() !== 'Spaces') team.getRange(1, 5).setValue('Spaces').setFontWeight('bold');
  team.getRange(1, 5).setNote(
    'Multi-select dropdown of Chat Spaces names (Chat Spaces!A2:A). ' +
    'Existing selections stay as chips. **Apply Team spaces to reminder matrix** applies this column to the reminder matrix. ' +
    'The script does not call the Chat API and must not recreate this rule with setDataValidation ' +
    '(that drops Allow multiple selections).'
  );
  applyTeamSpacesDropdown_(team);
  team.setFrozenRows(1);
  return team;
}

function readTeamRows_(team) {
  const last = team.getLastRow();
  if (last < 2) return [];
  return team.getRange(2, 1, last - 1, TEAM_HEADERS.length).getValues().reduce((out, r, i) => {
    const name = (r[0] || '').toString().trim();
    if (!name) return out;
    out.push({
      row: i + 2,
      name,
      slack: (r[1] || '').toString().trim(),
      email: (r[2] || '').toString().trim(),
      chat: (r[3] || '').toString().trim()
    });
    return out;
  }, []);
}

function normalizeChatMention_(raw) {
  const s = (raw || '').toString().trim();
  if (!s) return '';
  const wrapped = s.match(/^<users\/([^>]+)>$/i);
  if (wrapped) return `<users/${wrapped[1]}>`;
  if (/^users\/\d+$/i.test(s)) return `<${s}>`;
  if (/^\d+$/.test(s)) return `<users/${s}>`;
  return s;
}

function chatLabel_(member) {
  const c = normalizeChatMention_(member.chat);
  if (/^<users\/[^>]+>$/i.test(c)) return c;
  return `*${member.name}*`;
}

function sanitizeSheetName_(name) {
  // Remove forbidden chars : \ / ? * [ ] and trim
  const cleaned = name.replace(/[:\\\/\?\*\[\]]/g, ' ').trim();
  return cleaned.substring(0, 99) || 'Member';
}

function normalizeDateOnly_(val) {
  try {
    if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
      return Utilities.formatDate(val, TZ, 'yyyy-MM-dd');
    }
    const s = Logic.cellText(val);
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const ymd = s.slice(0, 10);
      const parts = ymd.split('-').map(Number);
      const check = new Date(parts[0], parts[1] - 1, parts[2]);
      if (check.getFullYear() !== parts[0] || check.getMonth() !== parts[1] - 1 || check.getDate() !== parts[2]) return '';
      return ymd;
    }
    const d = new Date(s);
    if (isNaN(d.getTime())) return '';
    return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  } catch (e) {
    return '';
  }
}

// Robust, case-insensitive duration parser
function parseHoursToNumber_(val) {
  if (val == null || val === '') return 0;
  if (typeof val === 'number') return val;

  const s = String(val).trim();
  if (!s) return 0;
  if (s.length > 48) return 0;

  // H:MM (e.g., 1:30)
  let m = s.match(/^\s*(\d+)\s*:\s*([0-5]?\d)\s*$/);
  if (m) {
    const h = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    return h + (mm / 60);
  }

  const HR = '(?:h|hr|hrs|hour|hours)';
  const MIN = '(?:m|min|mins|minute|minutes)';

  // Hours then optional minutes
  m = s.match(new RegExp(
    '^\\s*(\\d+(?:\\.\\d+)?)\\s*' + HR +
    '(?:\\s*(?:,|and)?\\s*(\\d+(?:\\.\\d+)?)\\s*' + MIN + ')?\\s*$',
    'i'
  ));
  if (m) {
    const h = parseFloat(m[1]);
    const mm = m[2] ? parseFloat(m[2]) : 0;
    return h + (mm / 60);
  }

  // Minutes then hours
  m = s.match(new RegExp(
    '^\\s*(\\d+(?:\\.\\d+)?)\\s*' + MIN +
    '\\s*(?:,|and)?\\s*(\\d+(?:\\.\\d+)?)\\s*' + HR + '\\s*$',
    'i'
  ));
  if (m) {
    const mm = parseFloat(m[1]);
    const h = parseFloat(m[2]);
    return h + (mm / 60);
  }

  // '1h30' or '1 hr 05'
  m = s.match(new RegExp(
    '^\\s*(\\d+(?:\\.\\d+)?)\\s*' + HR + '\\s*(\\d{1,2})\\s*$',
    'i'
  ));
  if (m) {
    const h = parseFloat(m[1]);
    const mm = parseInt(m[2], 10);
    return h + (mm / 60);
  }

  // Minutes only
  m = s.match(new RegExp('^\\s*(\\d+(?:\\.\\d+)?)\\s*' + MIN + '\\s*$', 'i'));
  if (m) return parseFloat(m[1]) / 60;

  // Hours only (with unit)
  m = s.match(new RegExp('^\\s*(\\d+(?:\\.\\d+)?)\\s*' + HR + '\\s*$', 'i'));
  if (m) return parseFloat(m[1]);

  // Fallback: plain number is hours (accept comma decimal)
  const f = parseFloat(s.replace(',', '.'));
  return isNaN(f) ? 0 : f;
}

function round1_(n) { return Math.round(n * 10) / 10; }

function autoResize_(sheet) {
  const lastCol = sheet.getLastColumn();
  for (let c = 1; c <= lastCol; c++) sheet.autoResizeColumn(c);
}

// Avoid typed-column error while formatting
function safeSetNumberFormat_(sheet, a1, pattern) {
  try {
    sheet.getRange(a1).setNumberFormat(pattern);
  } catch (e) {
    const msg = (e && e.message) ? e.message : String(e);
    if (msg.indexOf('typed column') === -1) throw e; // ignore only typed-column case
  }
}

// Date validation → native date picker; table look (banding + filter)
function applyDailyTextLimits_(sheet) {
  const summaryMax = Logic.DAILY_SUMMARY_CHARS;
  const noteMax = Logic.DAILY_NOTE_CHARS;
  const summaryHelp = 'One task per row. ' + summaryMax + ' characters maximum, including line breaks. Sub-points are allowed. Put a separate task on its own row.';
  const blockerHelp = 'Short phrases. ' + noteMax + ' characters maximum.';
  const planHelp = 'Planned focus next day. ' + noteMax + ' characters maximum.';
  const rows = Math.max(sheet.getMaxRows() - 1, 1);
  function limitRule(formula, help) {
    return SpreadsheetApp.newDataValidation()
      .requireFormulaSatisfied(formula)
      .setAllowInvalid(false)
      .setHelpText(help)
      .build();
  }
  sheet.getRange(2, 2, rows, 1).setDataValidation(limitRule(Logic.dailyColumnLimitFormula('B', summaryMax), summaryHelp));
  sheet.getRange(2, 4, rows, 1).setDataValidation(limitRule(Logic.dailyColumnLimitFormula('D', noteMax), blockerHelp));
  sheet.getRange(2, 5, rows, 1).setDataValidation(limitRule(Logic.dailyColumnLimitFormula('E', noteMax), planHelp));
  sheet.getRange(1, 2).setNote(summaryHelp + '\nLinks and PR numbers are fine.');
  sheet.getRange(1, 4).setNote(blockerHelp + ' @mention people or add links if needed.');
  sheet.getRange(1, 5).setNote(planHelp);
}

function setDatePickerValidation_(sheet, a1Range) {
  const dv = SpreadsheetApp.newDataValidation()
    .requireDate()
    .setAllowInvalid(false)
    .build();
  sheet.getRange(a1Range).setDataValidation(dv);
}

function applyTableLook_(sheet, numCols) {
  // Use the whole used range (header included)
  const lastRow = Math.max(sheet.getLastRow(), 2);
  const range = sheet.getRange(1, 1, lastRow, numCols);

  // Ensure there's a filter on that range
  const existing = sheet.getFilter();
  if (!existing) {
    range.createFilter();
  } else {
    // Recreate if it doesn't cover our target range
    const fr = existing.getRange();
    const covers =
      fr.getRow() === 1 &&
      fr.getColumn() === 1 &&
      fr.getNumRows() === lastRow &&
      fr.getNumColumns() === numCols;
    if (!covers) {
      existing.remove();
      range.createFilter();
    }
  }

  // Refresh alternating banding on the same range
  sheet.getBandings().forEach(b => b.remove());

  const band = range.applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY);

  // Set colors WITHOUT chaining (some runtimes return void)
  try { band.setHeaderRowColor('#eef2f7'); } catch (_) {}
  try { band.setFirstBandColor('#ffffff'); } catch (_) {}
  try { band.setSecondBandColor('#f7f9fc'); } catch (_) {}
}

