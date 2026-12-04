importScripts("proxy.js", "deadline.js", "llm.js", "db.js");

// The Groq key and the Google client secret live in the proxy Worker, so this
// worker never holds either. llm.js asks for a Google access token instead,
// and the proxy checks that token before it spends any Groq quota.
RemindInLlm.setTokenProvider({
  get: () => calendarToken(),
  invalidate: () => clearAccessToken(),
});


const DASHBOARD_URL = chrome.runtime.getURL("dashboard.html");
const SETUP_URL = "https://www.linkedin.com/my-items/saved-posts/?RemindIn_setup=true";
const SYNC_URL = "https://www.linkedin.com/my-items/saved-posts/?RemindIn_sync=true";
// The Calendar reminder email shows the event description, so the first line
// says where the event came from. Keep it plain ASCII: it is sent to Google.
const EVENT_ORIGIN = "Added by RemindIn, the Chrome extension that turns a saved LinkedIn post into this calendar reminder.";

chrome.runtime.onInstalled.addListener((details) => {
  // A fresh install starts with an empty library, which is the one moment the
  // walkthrough should introduce Fetch all saved posts. An update leaves the
  // flag untouched so people who already know the flow never see it.
  if (details.reason === "install") {
    chrome.storage.local.set({ remindin_tour_done: false });
  }
  chrome.alarms.create("syncReminder", { periodInMinutes: 60 });
  migrateLegacyUrns().catch((error) => {
    console.error("RemindIn: legacy migration failed", error);
  });
  restoreDeadlineAlarms().catch((error) => {
    console.error("RemindIn: could not restore deadline reminders", error);
  });
});

chrome.runtime.onStartup.addListener(() => {
  migrateLegacyUrns().catch((error) => {
    console.error("RemindIn: legacy migration failed", error);
  });
  restoreDeadlineAlarms().catch((error) => {
    console.error("RemindIn: could not restore deadline reminders", error);
  });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name.startsWith("deadline:")) {
    await deliverReminder(alarm.name.slice("deadline:".length));
    return;
  }
  if (alarm.name !== "syncReminder") return;

  const state = await RemindInDB.getSyncState();
  const lastTouch = state.lastDeltaSync || state.lastFullSync || 0;
  if (Date.now() - lastTouch < 60 * 60 * 1000) return;

  await RemindInDB.setSyncState({ syncSuggested: true });
  notifyLibraryUpdated();
});

chrome.action.onClicked.addListener(() => {
  openDashboard().catch((error) => {
    console.error("RemindIn: could not open dashboard", error);
  });
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request?.action === "connectCalendar") {
    connectCalendar(sendResponse);
    return true;
  }
  handleMessage(request, sender)
    .then((result) => sendResponse(result))
    .catch((error) => {
      console.error("RemindIn:", request?.action, error);
      sendResponse({ ok: false, error: error.message });
    });
  return true;
});

const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
const AUTH_STORAGE_KEY = "googleCalendarAuth";
let memoryAuth = null;
let authLoaded = false;
const authWaiters = [];

chrome.storage.local.get(AUTH_STORAGE_KEY, (stored) => {
  memoryAuth = stored[AUTH_STORAGE_KEY] || null;
  authLoaded = true;
  authWaiters.splice(0).forEach((fn) => fn());
});

function whenAuthLoaded(fn) {
  if (authLoaded) fn();
  else authWaiters.push(fn);
}

function connectCalendar(sendResponse) {
  if (!googleClientReady()) {
    sendResponse({
      ok: false,
      error: "Add your Google OAuth client id in manifest.json, then reload RemindIn.",
    });
    return;
  }
  if (tokenFresh(memoryAuth)) {
    sendResponse({ ok: true });
    return;
  }
  if (authLoaded && memoryAuth?.refreshToken) {
    refreshAccessToken(memoryAuth.refreshToken)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => {
        // refreshAccessToken() has already dropped a grant Google refused, so
        // the consent window is the next step, not an error the person cannot
        // act on. A dead network is different: the grant is kept and reported.
        if (networkAuthError(error?.message)) {
          sendResponse({ ok: false, error: calendarAuthError(error.message) });
          return;
        }
        startAuthWindow(sendResponse);
      });
    return;
  }
  startAuthWindow(sendResponse);
}

function networkAuthError(message) {
  return /failed to fetch|networkerror|load failed|network connection|timed out|timeout/i.test(
    String(message || "")
  );
}

function startAuthWindow(sendResponse) {
  try {
    beginInteractiveAuth(sendResponse);
  } catch (error) {
    sendResponse({ ok: false, error: calendarAuthError(error.message) });
  }
}

function beginInteractiveAuth(sendResponse) {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64Url(sha256(new TextEncoder().encode(verifier)));
  const redirectUri = chrome.identity.getRedirectURL();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", oauthClientId());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", CALENDAR_SCOPE);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  chrome.identity.launchWebAuthFlow({ url: url.toString(), interactive: true }, (redirectedTo) => {
    if (chrome.runtime.lastError || !redirectedTo) {
      sendResponse({
        ok: false,
        error: calendarAuthError(chrome.runtime.lastError?.message),
      });
      return;
    }
    const redirected = new URL(redirectedTo);
    const oauthError = redirected.searchParams.get("error");
    const code = redirected.searchParams.get("code");
    if (!code) {
      sendResponse({ ok: false, error: calendarAuthError(oauthError) });
      return;
    }
    exchangeAuthCode(code, verifier, redirectUri)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: calendarAuthError(error.message) }));
  });
}

async function handleMessage(request, sender) {
  switch (request.action) {
    case "openDashboard":
      await openDashboard();
      return { ok: true };
    case "startScrape":
      await openLinkedIn(request.mode === "sync" ? "sync" : "setup");
      return { ok: true };
    case "scrapeStarted":
      await RemindInDB.setSyncState({
        status: "running",
        mode: request.mode || "setup",
        lastError: null,
        syncSuggested: false,
      });
      notifyLibraryUpdated();
      return { ok: true };
    case "scrapeProgress":
      await RemindInDB.setSyncState({
        status: "running",
        mode: request.mode || "setup",
        lastRunCount: request.found || 0,
      });
      notifyLibraryUpdated();
      return { ok: true };
    case "upsertPosts":
      await RemindInDB.upsertPosts(request.posts || [], request.source);
      notifyLibraryUpdated();
      return { ok: true };
    case "getShelves":
      return { ok: true, shelves: await RemindInDB.getShelves() };
    case "shelvePost": {
      const shelf = await RemindInDB.shelvePost({
        post: request.post,
        shelfId: request.shelfId,
        newShelf: request.newShelf,
        note: request.note,
        ...(Object.prototype.hasOwnProperty.call(request, "deadline")
          ? { deadline: request.deadline }
          : {}),
      });
      const saved = await RemindInDB.getPost(request.post?.urn);
      let reminder = null;
      if (saved && Object.prototype.hasOwnProperty.call(request, "deadline")) {
        if (!request.deadline && saved.calendarEventId) {
          const removed = await deleteCalendarEvent(saved);
          if (!removed.ok) return { ok: false, error: removed.error };
        }
        if (!request.deadline) {
          await chrome.alarms.clear(deadlineAlarmName(saved.urn));
          await RemindInDB.patchPost(saved.urn, { calendarEventId: "", calendarEventUrl: "", remindAt: null });
          reminder = { cleared: true };
        } else if (!saved.reminderSentAt) {
          reminder = await armDeadlineReminder(saved);
          if (!reminder.ok) return { ok: false, error: reminder.error };
        }
      }
      notifyLibraryUpdated();
      return { ok: true, shelf, reminder };
    }
    case "scheduleReminder": {
      const deadline = request.deadline || {};
      const existing = await RemindInDB.getPost(request.post?.urn);
      await RemindInDB.upsertPosts(
        [
          {
            ...request.post,
            deadlineAt: deadline.deadlineAt || null,
            deadlineKind: deadline.kind || "",
            eventLabel: deadline.label || "",
            reminderOnly: false,
            localOnly: true,
          },
        ],
        request.post?.source || "save"
      );
      const saved = await RemindInDB.getPost(request.post?.urn);
      if (!saved) return { ok: false, error: "Could not store this post." };
      const reminder = await armDeadlineReminder(saved);
      if (!reminder.ok) return { ok: false, error: reminder.error };
      let shelf = null;
      if (!existing?.shelfId) {
        shelf =
          reminder.channel === "calendar"
            ? await RemindInDB.ensureShelf(
                "Added to calendar",
                "Posts you added to the calendar."
              )
            : await RemindInDB.ensureShelf(
                "Reminders in this browser",
                "Posts with a reminder this browser shows, because Google Calendar was not connected."
              );
        await RemindInDB.patchPost(saved.urn, {
          shelfId: shelf.id,
          shelfNote: "",
          shelvedAt: Date.now(),
        });
      }
      notifyLibraryUpdated();
      return { ok: true, reminder: { ...reminder, shelfName: shelf?.name || "" } };
    }
    case "clearReminder": {
      const urn = request.urn;
      if (!urn) return { ok: false, error: "Missing post." };
      await chrome.alarms.clear(deadlineAlarmName(urn));
      const existing = await RemindInDB.getPost(urn);
      if (existing?.calendarEventId) {
        const removed = await deleteCalendarEvent(existing);
        if (!removed.ok) return { ok: false, error: removed.error };
      }
      if (existing) {
        await RemindInDB.patchPost(urn, {
          deadlineAt: existing.reminderSentAt ? existing.deadlineAt : null,
          remindAt: null,
          deadlineKind: existing.reminderSentAt ? existing.deadlineKind : "",
          eventLabel: existing.reminderSentAt ? existing.eventLabel : "",
          calendarEventId: "",
          calendarEventUrl: "",
        });
      }
      notifyLibraryUpdated();
      return { ok: true };
    }
    case "calendarStatus":
      return calendarStatus();
    case "disconnectCalendar":
      return disconnectCalendar();
    case "readDeadline":
      return RemindInLlm.readDeadline(request.text || "", request.authorName || "");
    case "remindNextDeadline":
      return remindNextDeadline();
    case "setupFinished": {
      const seenUrns = request.seenUrns || [];
      let removed = 0;
      let skipped = false;
      if (request.mode === "setup") {
        const result = await RemindInDB.markMissingRemoved(seenUrns);
        removed = result.removed;
        skipped = result.skipped;
      }
      await RemindInDB.setSyncState({
        status: skipped ? "error" : "idle",
        mode: request.mode || "setup",
        lastError: skipped ? "No saved posts were found on the page." : null,
        lastRunCount: seenUrns.length,
        removedCount: removed,
        lastFullSync: request.mode === "setup" && !skipped ? Date.now() : undefined,
        lastDeltaSync: request.mode === "sync" ? Date.now() : undefined,
        syncSuggested: false,
      });
      notifyLibraryUpdated();
      return { ok: true, removed, skipped };
    }
    case "scrapingError":
      await RemindInDB.setSyncState({
        status: "error",
        lastError: request.error || "Scrape failed",
      });
      notifyLibraryUpdated();
      return { ok: true };
    case "finishScrape": {
      // A finished pass leaves the saved-posts page scrolled to the very end with
      // a long trail of clicks behind it, and LinkedIn can stop answering that
      // tab afterwards, so there is nothing worth keeping. The library comes to
      // the front first, then the tab that ran the pass is closed.
      const tabId = sender?.tab?.id;
      await openDashboard();
      if (tabId == null) return { ok: true, closed: false };
      // Let this reply reach the page before its tab disappears: the content
      // script reads `closed` to decide whether it should try window.close().
      setTimeout(() => {
        chrome.tabs.remove(tabId).catch((error) => {
          console.error("RemindIn: could not close the saved-posts tab", error);
        });
      }, 300);
      return { ok: true, closed: true };
    }
    default:
      return { ok: false, error: "Unknown action" };
  }
}

async function openDashboard() {
  const open = await openDashboardTab();
  if (open) {
    await chrome.tabs.update(open.tabId, { active: true });
    if (open.windowId != null && open.windowId >= 0) {
      await chrome.windows.update(open.windowId, { focused: true });
    }
    return;
  }
  await chrome.tabs.create({ url: DASHBOARD_URL });
}

// chrome.runtime.getContexts (Chrome 116+) reports where this extension's own
// pages live, so the toolbar icon can focus a library tab that is already open
// without asking for the "tabs" permission and the "read your browsing history"
// warning that comes with it. Older Chrome opens a fresh tab per click instead.
async function openDashboardTab() {
  if (!chrome.runtime.getContexts) return null;
  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["TAB"],
      documentUrls: [DASHBOARD_URL],
    });
    return contexts.find((context) => context.tabId >= 0) || null;
  } catch (error) {
    console.error("RemindIn: could not look for an open library tab", error);
    return null;
  }
}

async function openLinkedIn(mode) {
  const url = mode === "sync" ? SYNC_URL : SETUP_URL;
  await chrome.tabs.create({ url });
}

function notifyLibraryUpdated() {
  chrome.runtime.sendMessage({ action: "libraryUpdated" }).catch(() => {});
}

function deadlineAlarmName(urn) {
  return `deadline:${urn}`;
}

// The person asked for a reminder, so they get one either way. Google Calendar
// is the first choice: it emails them and pops up on their phone. When Calendar
// is not connected, or the event could not be written, this browser is the only
// thing left that knows the reminder exists. In that case an alarm wakes this
// worker at remindAt and deliverReminder() raises the notification.
async function armDeadlineReminder(post) {
  const planned = RemindInDeadline.eventTime(post.deadlineAt);
  const remindAt = planned.at;
  const created = await upsertCalendarEvent({ ...post, remindAt });
  await chrome.alarms.clear(deadlineAlarmName(post.urn));
  // An event already on the calendar would keep reminding at its old time, so
  // report the failure instead of stacking a second reminder beside it.
  if (!created.ok && post.calendarEventId) return { ok: false, error: created.error };
  const patch = { remindAt, reminderSentAt: null };
  if (created.ok) {
    patch.calendarEventId = created.id;
    patch.calendarEventUrl = created.url;
  }
  await RemindInDB.patchPost(post.urn, patch);
  if (!created.ok && remindAt > Date.now()) {
    await chrome.alarms.create(deadlineAlarmName(post.urn), { when: remindAt });
  }
  return {
    ok: true,
    channel: created.ok ? "calendar" : "browser",
    calendar: created.ok,
    error: created.ok ? "" : created.error,
    url: created.ok ? created.url : "",
    remindAt,
    fallback: planned.fallback,
    summary: RemindInDeadline.summary(post),
  };
}

async function restoreDeadlineAlarms() {
  const posts = await RemindInDB.getAllPosts({ includeRemoved: true });
  for (const post of posts) {
    if (post.reminderSentAt || post.calendarEventId || !post.remindAt || post.remindAt <= Date.now()) continue;
    await chrome.alarms.create(deadlineAlarmName(post.urn), { when: post.remindAt });
  }
}

let reminding = false;

async function remindNextDeadline() {
  if (reminding) return { ok: true, reminded: false };
  reminding = true;
  try {
    // The same set restoreDeadlineAlarms arms on startup: a post the user asked
    // to be reminded about still owes them that reminder if it later vanishes
    // from LinkedIn's saved list.
    const posts = await RemindInDB.getAllPosts({ includeRemoved: true });
    const next = posts
      // remindAt is only stored when the person asked for a reminder, so a post
      // with no deadline still qualifies: it came from a plain reminder click.
      .filter((post) => !post.reminderSentAt && !post.calendarEventId && post.remindAt && post.remindAt <= Date.now())
      .sort((a, b) => a.remindAt - b.remindAt)[0];
    if (!next) return { ok: true, reminded: false };
    await deliverReminder(next.urn);
    return { ok: true, reminded: true };
  } finally {
    reminding = false;
  }
}

// The alarm path must not depend on the network or on a Google token: this
// notification is built from what is already in the library.
function reminderText(post) {
  const squish = (value) => String(value || "").replace(/\s+/g, " ").trim();
  const note = squish(post.shelfNote);
  const name = squish(post.eventLabel) || squish(post.headline);
  if (!post.deadlineAt) {
    return {
      title: (note || name || "A post worth opening again").slice(0, 64),
      message: "You saved this without a deadline. Open it while it is still useful.",
    };
  }
  const kind = RemindInDeadline.kindLabel(post.deadlineKind);
  return {
    title: (note || name || `${kind} deadline`).slice(0, 64),
    message: `${kind} deadline ${RemindInDeadline.formatDay(post.deadlineAt)}.`,
  };
}

async function deliverReminder(urn) {
  const post = await RemindInDB.getPost(urn);
  if (!post || post.reminderSentAt || post.calendarEventId) return;
  const copy = reminderText(post);
  await chrome.notifications.create(notificationIdFor(urn), {
    type: "basic",
    iconUrl: chrome.runtime.getURL("images/icon128.png"),
    title: copy.title,
    message: copy.message,
    contextMessage: "RemindIn reminder",
  });
  await RemindInDB.patchPost(urn, { reminderSentAt: Date.now() });
  await chrome.alarms.clear(deadlineAlarmName(urn));
  notifyLibraryUpdated();
}

function notificationIdFor(urn) {
  return `sk_${btoa(urn).replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_")}`;
}

function urnFromNotificationId(notificationId) {
  if (!notificationId?.startsWith("sk_")) return "";
  try {
    return atob(notificationId.slice(3).replace(/-/g, "+").replace(/_/g, "/"));
  } catch (error) {
    return "";
  }
}

function openablePostUrl(post) {
  const url = post?.url || "";
  if (/^https:\/\/([a-z0-9-]+\.)?linkedin\.com\//i.test(url)) {
    const activityId = url.match(/activity[:%](\d+)/i)?.[1] || "";
    if (!activityId || activityId.length >= 15) return url;
  }
  const id = String(post?.urn || "").match(/:(\d+)$/)?.[1] || "";
  if (id.length >= 15) return `https://www.linkedin.com/feed/update/${post.urn}/`;
  return "";
}

chrome.notifications.onClicked.addListener(async (notificationId) => {
  const urn = urnFromNotificationId(notificationId) || (notificationId.startsWith("deadline:") ? notificationId.slice("deadline:".length) : "");
  const post = urn ? await RemindInDB.getPost(urn) : null;
  const url = openablePostUrl(post);
  if (url) await chrome.tabs.create({ url });
  else await openDashboard();
  await chrome.notifications.clear(notificationId);
});

async function upsertCalendarEvent(post) {
  try {
    if (!googleClientReady()) {
      return {
        ok: false,
        error: "Add your Google OAuth client id in manifest.json, then reload RemindIn.",
      };
    }
    const token = await calendarToken();
    const response = await calendarFetch(token, post, "POST");
    if (response.status === 401) {
      await clearAccessToken();
      const refreshed = await calendarFetch(await calendarToken(), post, "POST");
      return readCreatedEvent(post, refreshed);
    }
    return readCreatedEvent(post, response);
  } catch (error) {
    return { ok: false, error: calendarAuthError(error.message) };
  }
}

async function readCreatedEvent(post, response) {
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const message = payload?.error?.message || "";
    if (response.status === 401 || response.status === 403) {
      return { ok: false, error: calendarAuthError(message || "Google Calendar was not connected.") };
    }
    return { ok: false, error: "Google Calendar could not save this event." };
  }
  const event = await response.json();
  const previousId = post.calendarEventId;
  if (previousId && previousId !== event.id) {
    await deleteCalendarEvent({ calendarEventId: previousId });
  }
  return { ok: true, id: event.id || "", url: event.htmlLink || "" };
}

async function calendarFetch(token, post, method) {
  return fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(calendarEventBody(post)),
  });
}

function calendarTitle(post) {
  const label = String(post.eventLabel || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  if (label) return label;
  if (post.deadlineKind === "job") return "Apply";
  if (post.deadlineKind === "hackathon") return "Register for hackathon";
  if (post.deadlineKind === "competition") return "Submit entry";
  const topic = String(post.headline || post.text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return topic || "Revisit this post";
}

function calendarWhenLine(post, start) {
  if (!post.deadlineAt) return "";
  const deadline = RemindInDeadline.formatDay(post.deadlineAt);
  // The reminder is a day early while the deadline is still ahead. A date that
  // has already passed keeps the 24 hour fallback, and a deadline closer than a
  // day keeps the deadline itself; both start on or after the deadline.
  if (start < post.deadlineAt) return `Deadline ${deadline}. This reminder is a day before it.`;
  if (start > post.deadlineAt) {
    return `The deadline in the post (${deadline}) has passed. This reminder is 24 hours after you added it.`;
  }
  return `Deadline ${deadline}`;
}

function calendarEventBody(post) {
  const start = post.remindAt;
  const whenLine = calendarWhenLine(post, start);
  return {
    summary: calendarTitle(post),
    description: [
      EVENT_ORIGIN,
      post.url,
      whenLine,
      (post.text || "").replace(/\s+/g, " ").trim().slice(0, 500),
    ]
      .filter(Boolean)
      .join("\n\n"),
    start: { dateTime: new Date(start).toISOString() },
    end: { dateTime: new Date(start + 30 * 60 * 1000).toISOString() },
    reminders: {
      useDefault: false,
      overrides: [
        { method: "popup", minutes: 10 },
        { method: "email", minutes: 10 },
      ],
    },
  };
}

function oauthClientId() {
  return chrome.runtime.getManifest().oauth2?.client_id || "";
}

function googleClientReady() {
  const id = oauthClientId();
  return Boolean(id) && !id.startsWith("REPLACE_WITH_");
}

function calendarAuthError(message) {
  const text = String(message || "");
  const redirect = chrome.identity.getRedirectURL();
  if (/REMINDIN_GOOGLE_CLIENT_SECRET|GOOGLE_CLIENT_ID/i.test(text)) {
    return "RemindIn's sign-in service is not set up. Whoever runs it needs to add the Google client id and secret to the proxy Worker.";
  }
  if (/failed to fetch|networkerror|load failed/i.test(text)) {
    return "RemindIn could not reach its sign-in service. Check your connection and try again.";
  }
  if (/invalid_grant/i.test(text)) {
    return "Google sign-in has expired. Click Add to calendar again and allow Calendar access.";
  }
  if (/redirect_uri|custom uri scheme|invalid_request/i.test(text)) {
    return `Google rejected the old custom-scheme sign-in. Create an OAuth client of type Web application, add this exact Authorized redirect URI: ${redirect} Then replace oauth2.client_id in manifest.json with that client ID and reload RemindIn.`;
  }
  if (!googleClientReady() || /bad client id|invalid_client|OAuth2 request failed/i.test(text)) {
    return "Add your Google OAuth client id in manifest.json, then reload RemindIn.";
  }
  if (/not approved|did not approve|cancel|revoked|closed|user gesture|OAuth2 not granted/i.test(text)) {
    return "Google sign-in was cancelled. Add to calendar needs access to your Google Calendar.";
  }
  return text || "Google Calendar was not connected.";
}

function tokenFresh(auth) {
  return Boolean(auth?.accessToken) && auth.expiresAt > Date.now() + 60 * 1000;
}

function whenAuthReady() {
  return new Promise((resolve) => whenAuthLoaded(resolve));
}

async function calendarToken() {
  await whenAuthReady();
  if (tokenFresh(memoryAuth)) return memoryAuth.accessToken;
  if (memoryAuth?.refreshToken) {
    await refreshAccessToken(memoryAuth.refreshToken);
    return memoryAuth.accessToken;
  }
  throw new Error("Google Calendar was not connected. Click Add to calendar again.");
}

async function clearAccessToken() {
  if (!memoryAuth) return;
  memoryAuth = { ...memoryAuth, accessToken: "", expiresAt: 0 };
  await chrome.storage.local.set({ [AUTH_STORAGE_KEY]: memoryAuth });
}

async function calendarStatus() {
  await whenAuthReady();
  return { ok: true, connected: Boolean(memoryAuth?.refreshToken || tokenFresh(memoryAuth)) };
}

// Disconnect from the library page. The tokens are deleted here first, so a
// failed revoke never leaves RemindIn holding credentials. Revoking at Google is
// best effort because the requester may be offline; the caller reports which
// half happened, and existing calendar events are left alone.
async function disconnectCalendar() {
  await whenAuthReady();
  const token = memoryAuth?.refreshToken || memoryAuth?.accessToken || "";
  memoryAuth = null;
  await chrome.storage.local.remove(AUTH_STORAGE_KEY);

  let revoked = false;
  if (token) {
    try {
      const response = await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`,
        { method: "POST" }
      );
      revoked = response.ok;
    } catch (error) {
      console.error("RemindIn: could not reach Google to revoke the Calendar token", error);
    }
  }
  notifyLibraryUpdated();
  return { ok: true, revoked };
}

async function exchangeAuthCode(code, verifier, redirectUri) {
  await saveTokenResponse(await requestGoogleToken({
    client_id: oauthClientId(),
    code,
    code_verifier: verifier,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  }));
}

async function refreshAccessToken(refreshToken) {
  const previous = refreshToken;
  try {
    await saveTokenResponse(await requestGoogleToken({
      client_id: oauthClientId(),
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }), previous);
  } catch (error) {
    // Google refused the refresh token, so it can never work again: drop it and
    // let the next connect attempt open the consent window. A network failure
    // is different. The grant is still good, and deleting it would cost the
    // person a fresh sign-in for no reason.
    if (!networkAuthError(error?.message)) {
      memoryAuth = null;
      await chrome.storage.local.remove(AUTH_STORAGE_KEY);
    }
    throw error;
  }
}

async function requestGoogleToken(fields) {
  const response = await fetch(`${REMINDIN_PROXY_BASE}/auth/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(fields),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const code = String(payload?.error || "");
    const detail = String(payload?.error_description || "");
    // Google sends {"error":"invalid_grant","error_description":"Bad Request"};
    // the code is the useful half, so keep both unless the detail is generic.
    const described =
      detail && detail !== "Bad Request" && detail !== code
        ? `${code}: ${detail}`
        : code;
    throw new Error(described || "Google did not return a token.");
  }
  return payload;
}

async function saveTokenResponse(payload, previousRefreshToken) {
  memoryAuth = {
    accessToken: payload.access_token || "",
    expiresAt: Date.now() + Number(payload.expires_in || 3600) * 1000,
    refreshToken: payload.refresh_token || previousRefreshToken || memoryAuth?.refreshToken || "",
  };
  await chrome.storage.local.set({ [AUTH_STORAGE_KEY]: memoryAuth });
}

function base64Url(bytes) {
  let binary = "";
  bytes.forEach((value) => {
    binary += String.fromCharCode(value);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function rotr(count, value) {
  return (value >>> count) | (value << (32 - count));
}

function sha256(data) {
  const k = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const bitLen = data.length * 8;
  const total = data.length + 1 + ((56 - ((data.length + 1) % 64) + 64) % 64) + 8;
  const bytes = new Uint8Array(total);
  bytes.set(data);
  bytes[data.length] = 0x80;
  const view = new DataView(bytes.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(total - 4, bitLen >>> 0);
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) w[index] = view.getUint32(offset + index * 4);
    for (let index = 16; index < 64; index += 1) {
      const s0 = rotr(7, w[index - 15]) ^ rotr(18, w[index - 15]) ^ (w[index - 15] >>> 3);
      const s1 = rotr(17, w[index - 2]) ^ rotr(19, w[index - 2]) ^ (w[index - 2] >>> 10);
      w[index] = (w[index - 16] + s0 + w[index - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let index = 0; index < 64; index += 1) {
      const s1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + k[index] + w[index]) >>> 0;
      const s0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((value, index) => outView.setUint32(index * 4, value));
  return out;
}

async function deleteCalendarEvent(post, token, retried) {
  if (!post?.calendarEventId) return { ok: true };
  try {
    if (!googleClientReady()) {
      return { ok: false, error: "Add your Google OAuth client id in manifest.json, then reload RemindIn." };
    }
    const auth = token || (await calendarToken(false));
    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(post.calendarEventId)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${auth}` } }
    );
    if (response.status === 401 && !retried) {
      await clearAccessToken();
      return deleteCalendarEvent(post, await calendarToken(), true);
    }
    if (!response.ok && response.status !== 404 && response.status !== 410) {
      return { ok: false, error: "Google Calendar could not remove this event." };
    }
    return { ok: true };
  } catch (error) {
    console.error("RemindIn: could not remove calendar event", error);
    return { ok: false, error: calendarAuthError(error.message) };
  }
}

async function migrateLegacyUrns() {
  const state = await RemindInDB.getSyncState();
  if (state.legacyMigrated) return;

  const stored = await chrome.storage.local.get("allPostsUrns");
  const urns = Array.isArray(stored.allPostsUrns) ? stored.allPostsUrns : [];
  if (urns.length) {
    await RemindInDB.upsertPosts(
      urns.map((urn) => ({
        urn,
        url: `https://www.linkedin.com/feed/update/${urn}/`,
        authorName: "",
        headline: "",
        text: "",
        hashtags: [],
        capturedAt: Date.now(),
      })),
      "legacy"
    );
  }

  await RemindInDB.setSyncState({ legacyMigrated: true });
}
