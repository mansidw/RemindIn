importScripts("groq-key.js", "deadline.js", "llm.js", "db.js");

const DASHBOARD_URL = chrome.runtime.getURL("dashboard.html");
const SETUP_URL = "https://www.linkedin.com/my-items/saved-posts/?SavedIn_setup=true";
const SYNC_URL = "https://www.linkedin.com/my-items/saved-posts/?SavedIn_sync=true";

console.log("SavedIn: background service worker loaded");

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("syncReminder", { periodInMinutes: 60 });
  migrateLegacyUrns().catch((error) => {
    console.error("SavedIn: legacy migration failed", error);
  });
  restoreDeadlineAlarms().catch((error) => {
    console.error("SavedIn: could not restore deadline reminders", error);
  });
});

chrome.runtime.onStartup.addListener(() => {
  migrateLegacyUrns().catch((error) => {
    console.error("SavedIn: legacy migration failed", error);
  });
  restoreDeadlineAlarms().catch((error) => {
    console.error("SavedIn: could not restore deadline reminders", error);
  });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name.startsWith("deadline:")) {
    await deliverReminder(alarm.name.slice("deadline:".length));
    return;
  }
  if (alarm.name !== "syncReminder") return;

  const state = await SavedInDB.getSyncState();
  const lastTouch = state.lastDeltaSync || state.lastFullSync || 0;
  if (Date.now() - lastTouch < 60 * 60 * 1000) return;

  await SavedInDB.setSyncState({ syncSuggested: true });
  notifyLibraryUpdated();
});

chrome.action.onClicked.addListener(() => {
  openDashboard().catch((error) => {
    console.error("SavedIn: could not open dashboard", error);
  });
});

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  handleMessage(request)
    .then((result) => sendResponse(result))
    .catch((error) => {
      console.error("SavedIn:", request?.action, error);
      sendResponse({ ok: false, error: error.message });
    });
  return true;
});

async function handleMessage(request) {
  switch (request.action) {
    case "openDashboard":
      await openDashboard();
      return { ok: true };
    case "startScrape":
      await openLinkedIn(request.mode === "sync" ? "sync" : "setup");
      return { ok: true };
    case "scrapeStarted":
      await SavedInDB.setSyncState({
        status: "running",
        mode: request.mode || "setup",
        lastError: null,
        syncSuggested: false,
      });
      notifyLibraryUpdated();
      return { ok: true };
    case "scrapeProgress":
      await SavedInDB.setSyncState({
        status: "running",
        mode: request.mode || "setup",
        lastRunCount: request.found || 0,
      });
      notifyLibraryUpdated();
      return { ok: true };
    case "upsertPosts":
      await SavedInDB.upsertPosts(request.posts || [], request.source);
      notifyLibraryUpdated();
      return { ok: true };
    case "getShelves":
      return { ok: true, shelves: await SavedInDB.getShelves() };
    case "shelvePost": {
      const shelf = await SavedInDB.shelvePost({
        post: request.post,
        shelfId: request.shelfId,
        newShelf: request.newShelf,
        note: request.note,
        ...(Object.prototype.hasOwnProperty.call(request, "deadline")
          ? { deadline: request.deadline }
          : {}),
      });
      const saved = await SavedInDB.getPost(request.post?.urn);
      let reminder = null;
      if (saved && Object.prototype.hasOwnProperty.call(request, "deadline")) {
        if (!request.deadline && saved.calendarEventId) await deleteCalendarEvent(saved);
        if (!request.deadline) {
          await chrome.alarms.clear(deadlineAlarmName(saved.urn));
          await SavedInDB.patchPost(saved.urn, { calendarEventId: "", calendarEventUrl: "", remindAt: null });
          reminder = { cleared: true };
        } else if (!saved.reminderSentAt) {
          reminder = await armDeadlineReminder(saved);
        }
      }
      notifyLibraryUpdated();
      return { ok: true, shelf, reminder };
    }
    case "scheduleReminder": {
      const deadline = request.deadline || {};
      const existing = await SavedInDB.getPost(request.post?.urn);
      const shelf = existing?.shelfId ? null : await SavedInDB.ensureShelf(
        "Added to calendar",
        "Posts you added to the calendar."
      );
      await SavedInDB.upsertPosts(
        [
          {
            ...request.post,
            deadlineAt: deadline.deadlineAt || null,
            deadlineKind: deadline.kind || "",
            reminderOnly: false,
            localOnly: true,
            ...(shelf ? { shelfId: shelf.id } : {}),
          },
        ],
        request.post?.source || "save"
      );
      const saved = await SavedInDB.getPost(request.post?.urn);
      if (!saved) return { ok: false, error: "Could not store this post." };
      if (saved.reminderSentAt) {
        notifyLibraryUpdated();
        return { ok: true, reminder: { already: true } };
      }
      const reminder = await armDeadlineReminder(saved);
      notifyLibraryUpdated();
      return { ok: true, reminder };
    }
    case "clearReminder": {
      const urn = request.urn;
      if (!urn) return { ok: false, error: "Missing post." };
      await chrome.alarms.clear(deadlineAlarmName(urn));
      const existing = await SavedInDB.getPost(urn);
      if (existing && !existing.reminderSentAt) {
        await SavedInDB.patchPost(urn, { deadlineAt: null, remindAt: null, deadlineKind: "" });
      }
      notifyLibraryUpdated();
      return { ok: true };
    }
    case "readDeadline":
      return SavedInLlm.readDeadline(request.text || "", request.authorName || "");
    case "remindNextDeadline":
      return remindNextDeadline();
    case "setupFinished": {
      const seenUrns = request.seenUrns || [];
      let removed = 0;
      let skipped = false;
      if (request.mode === "setup") {
        const result = await SavedInDB.markMissingRemoved(seenUrns);
        removed = result.removed;
        skipped = result.skipped;
      }
      await SavedInDB.setSyncState({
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
      await SavedInDB.setSyncState({
        status: "error",
        lastError: request.error || "Scrape failed",
      });
      notifyLibraryUpdated();
      return { ok: true };
    default:
      return { ok: false, error: "Unknown action" };
  }
}

async function openDashboard() {
  const tabs = await chrome.tabs.query({ url: DASHBOARD_URL });
  if (tabs.length && tabs[0].id != null) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    if (tabs[0].windowId != null) {
      await chrome.windows.update(tabs[0].windowId, { focused: true });
    }
    return;
  }
  await chrome.tabs.create({ url: DASHBOARD_URL });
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

async function armDeadlineReminder(post) {
  const remindAt = post.remindAt && post.remindAt > Date.now() ? post.remindAt : Date.now() + 30 * 1000;
  if (remindAt !== post.remindAt) await SavedInDB.patchPost(post.urn, { remindAt });
  await chrome.alarms.create(deadlineAlarmName(post.urn), { when: remindAt });
  return { later: true, summary: SavedInDeadline.summary(post) };
}

async function restoreDeadlineAlarms() {
  const posts = await SavedInDB.getAllPosts({ includeRemoved: true });
  for (const post of posts) {
    if (post.reminderSentAt || !post.remindAt || post.remindAt <= Date.now()) continue;
    await chrome.alarms.create(deadlineAlarmName(post.urn), { when: post.remindAt });
  }
}

let reminding = false;

async function remindNextDeadline() {
  if (reminding) return { ok: true, reminded: false };
  reminding = true;
  try {
    const posts = await SavedInDB.getAllPosts({ includeRemoved: false });
    const next = posts
      .filter((post) => !post.reminderSentAt && post.remindAt && post.remindAt <= Date.now() && (post.deadlineKind || post.deadlineAt))
      .sort((a, b) => (a.deadlineAt || Number.MAX_SAFE_INTEGER) - (b.deadlineAt || Number.MAX_SAFE_INTEGER))[0];
    if (!next) return { ok: true, reminded: false };
    await deliverReminder(next.urn);
    return { ok: true, reminded: true };
  } finally {
    reminding = false;
  }
}

async function syncDeadline(post, { addToCalendar = false } = {}) {
  await chrome.alarms.clear(deadlineAlarmName(post.urn));
  if (SavedInDeadline.isClosed(post)) {
    return { ok: true, closed: true, remindAt: post.remindAt || null };
  }

  if (!post.remindAt || !post.deadlineAt) {
    if (post.calendarEventId) await deleteCalendarEvent(post);
    const cleared = await SavedInDB.patchPost(post.urn, {
      deadlineAt: null,
      remindAt: null,
      reminderSentAt: null,
      calendarEventId: "",
      calendarEventUrl: "",
    });
    return { ok: true, cleared: true, remindAt: null, post: cleared };
  }

  let calendarError = "";
  if (addToCalendar) {
    const created = await upsertCalendarEvent(post);
    if (created.ok) {
      await SavedInDB.patchPost(post.urn, {
        calendarEventId: created.id,
        calendarEventUrl: created.url,
      });
      return { ok: true, remindAt: post.remindAt, calendar: true, url: created.url };
    }
    calendarError = created.error || "Google Calendar was not connected.";
  }
  if (post.calendarEventId) {
    await deleteCalendarEvent(post);
    await SavedInDB.patchPost(post.urn, { calendarEventId: "", calendarEventUrl: "" });
  }

  if (post.remindAt > Date.now()) {
    await chrome.alarms.create(deadlineAlarmName(post.urn), { when: post.remindAt });
  } else {
    await deliverReminder(post.urn);
  }
  return { ok: true, remindAt: post.remindAt, calendar: false, calendarError };
}

async function reminderText(post) {
  if (!post.deadlineAt) {
    try {
      return await SavedInLlm.reminderCopy(post);
    } catch (error) {
      console.error("SavedIn: reminder copy failed", error);
      const note = (post.shelfNote || "").replace(/\s+/g, " ").trim();
      return {
        title: note.slice(0, 64) || "A post worth opening again",
        message: "You saved this without a deadline. Open it while it is still useful.",
      };
    }
  }
  const when = SavedInDeadline.formatDay(post.deadlineAt);
  const note = (post.shelfNote || "").replace(/\s+/g, " ").trim();
  return {
    title: (note || `${SavedInDeadline.kindLabel(post.deadlineKind)} deadline`).slice(0, 42),
    message: `Deadline ${when}.`,
  };
}

async function deliverReminder(urn) {
  const post = await SavedInDB.getPost(urn);
  if (!post || post.reminderSentAt || post.calendarEventId) return;
  const copy = await reminderText(post);
  await chrome.notifications.create(notificationIdFor(urn), {
    type: "basic",
    iconUrl: chrome.runtime.getURL("images/savedin_icon.png"),
    title: copy.title,
    message: copy.message,
  });
  await SavedInDB.patchPost(urn, { reminderSentAt: Date.now() });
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
  const post = urn ? await SavedInDB.getPost(urn) : null;
  const url = openablePostUrl(post);
  if (url) await chrome.tabs.create({ url });
  await chrome.notifications.clear(notificationId);
});

async function upsertCalendarEvent(post) {
  try {
    const token = await googleToken(true);
    if (post.calendarEventId) await deleteCalendarEvent(post, token);
    const response = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(calendarEventBody(post)),
    });
    if (!response.ok) {
      return { ok: false, error: "Google Calendar could not save this event." };
    }
    const event = await response.json();
    return { ok: true, id: event.id || "", url: event.htmlLink || "" };
  } catch (error) {
    return { ok: false, error: error.message || "Google Calendar was not connected." };
  }
}

function calendarEventBody(post) {
  const end = Math.max(post.deadlineAt, post.remindAt + 30 * 60 * 1000);
  const note = (post.shelfNote || post.authorName || "Saved post").slice(0, 200);
  return {
    summary: note,
    description: [post.url, `Deadline ${SavedInDeadline.formatDay(post.deadlineAt)}`].filter(Boolean).join("\n"),
    start: { dateTime: new Date(post.remindAt).toISOString() },
    end: { dateTime: new Date(end).toISOString() },
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 0 }] },
  };
}

function googleToken(interactive) {
  return new Promise((resolve, reject) => {
    if (!chrome.identity?.getAuthToken) {
      reject(new Error("Google Calendar is not connected."));
      return;
    }
    chrome.identity.getAuthToken({ interactive }, (token) => {
      if (chrome.runtime.lastError || !token) {
        reject(new Error(chrome.runtime.lastError?.message || "Google Calendar was not connected."));
        return;
      }
      resolve(token);
    });
  });
}

async function deleteCalendarEvent(post, token) {
  if (!post.calendarEventId) return;
  try {
    const auth = token || (await googleToken(false));
    await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(post.calendarEventId)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${auth}` } }
    );
  } catch (error) {
    console.error("SavedIn: could not remove calendar event", error);
  }
}

async function migrateLegacyUrns() {
  const state = await SavedInDB.getSyncState();
  if (state.legacyMigrated) return;

  const stored = await chrome.storage.local.get("allPostsUrns");
  const urns = Array.isArray(stored.allPostsUrns) ? stored.allPostsUrns : [];
  if (urns.length) {
    await SavedInDB.upsertPosts(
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

  await SavedInDB.setSyncState({ legacyMigrated: true });
}
