importScripts("db.js");

const DASHBOARD_URL = chrome.runtime.getURL("dashboard.html");
const SETUP_URL = "https://www.linkedin.com/my-items/saved-posts/?SaveKaro_setup=true";
const SYNC_URL = "https://www.linkedin.com/my-items/saved-posts/?SaveKaro_sync=true";

console.log("SaveKaro: background service worker loaded");

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("syncReminder", { periodInMinutes: 60 });
  migrateLegacyUrns().catch((error) => {
    console.error("SaveKaro: legacy migration failed", error);
  });
});

chrome.runtime.onStartup.addListener(() => {
  migrateLegacyUrns().catch((error) => {
    console.error("SaveKaro: legacy migration failed", error);
  });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "syncReminder") return;

  const state = await SaveKaroDB.getSyncState();
  const lastTouch = state.lastDeltaSync || state.lastFullSync || 0;
  if (Date.now() - lastTouch < 60 * 60 * 1000) return;

  await SaveKaroDB.setSyncState({ syncSuggested: true });
  notifyLibraryUpdated();
});

chrome.action.onClicked.addListener(() => {
  openDashboard().catch((error) => {
    console.error("SaveKaro: could not open dashboard", error);
  });
});

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  handleMessage(request)
    .then((result) => sendResponse(result))
    .catch((error) => {
      console.error("SaveKaro:", request?.action, error);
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
      await SaveKaroDB.setSyncState({
        status: "running",
        mode: request.mode || "setup",
        lastError: null,
        syncSuggested: false,
      });
      notifyLibraryUpdated();
      return { ok: true };
    case "scrapeProgress":
      await SaveKaroDB.setSyncState({
        status: "running",
        mode: request.mode || "setup",
        lastRunCount: request.found || 0,
      });
      notifyLibraryUpdated();
      return { ok: true };
    case "upsertPosts":
      await SaveKaroDB.upsertPosts(request.posts || [], request.source);
      notifyLibraryUpdated();
      return { ok: true };
    case "getShelves":
      return { ok: true, shelves: await SaveKaroDB.getShelves() };
    case "shelvePost": {
      const shelf = await SaveKaroDB.shelvePost({
        post: request.post,
        shelfId: request.shelfId,
        newShelf: request.newShelf,
        note: request.note,
      });
      notifyLibraryUpdated();
      return { ok: true, shelf };
    }
    case "setupFinished": {
      const seenUrns = request.seenUrns || [];
      let removed = 0;
      let skipped = false;
      if (request.mode === "setup") {
        const result = await SaveKaroDB.markMissingRemoved(seenUrns);
        removed = result.removed;
        skipped = result.skipped;
      }
      await SaveKaroDB.setSyncState({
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
      await SaveKaroDB.setSyncState({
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

async function migrateLegacyUrns() {
  const state = await SaveKaroDB.getSyncState();
  if (state.legacyMigrated) return;

  const stored = await chrome.storage.local.get("allPostsUrns");
  const urns = Array.isArray(stored.allPostsUrns) ? stored.allPostsUrns : [];
  if (urns.length) {
    await SaveKaroDB.upsertPosts(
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

  await SaveKaroDB.setSyncState({ legacyMigrated: true });
}
