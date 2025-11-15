// background.js - SaveKaro Background Service Worker (FINAL VERSION)
// Features: Delta sync with pagination, deletion detection, full rescan, smart caching

const CACHE_KEY = "allPostsUrns";
const LAST_SYNC_KEY = "lastSyncTime";
const SYNC_INTERVAL = 60 * 60 * 1000; // 1 hour
const FULL_RESCAN_INTERVAL = 24 * 60 * 60 * 1000; // 24 hours
const FIRST_PAGE_LIMIT = 10; // LinkedIn typically shows ~10 posts per page
const PAGES_TO_CHECK_FOR_NEW = 3; // Check 3 pages for new posts in delta sync

console.log("SaveKaro: Background service worker loaded");

// ==================== SETUP & INITIALIZATION ====================

chrome.runtime.onInstalled.addListener(() => {
  console.log(
    "SaveKaro: Extension installed. Setting up periodic sync alarms..."
  );
  chrome.alarms.create("deltaSync", { periodInMinutes: 60 });
  chrome.alarms.create("fullRescan", { periodInMinutes: 1440 });

  chrome.storage.local.get([CACHE_KEY], (result) => {
    if (!result[CACHE_KEY]) {
      chrome.storage.local.set({ [CACHE_KEY]: [] });
    }
  });
});

// ==================== ALARM LISTENERS ====================

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "deltaSync") {
    console.log("SaveKaro: Delta sync alarm triggered");
    deltaSyncWithSmartPagination()
      .then((result) => {
        console.log(
          `SaveKaro Delta Sync: +${result.newPosts.length} new, -${result.deletedPosts.length} deleted, ${result.totalPosts} total`
        );
      })
      .catch((err) => {
        console.error("SaveKaro: Delta sync error:", err);
      });
  }

  if (alarm.name === "fullRescan") {
    console.log("SaveKaro: Full rescan alarm triggered");
    performFullRescanWithPagination()
      .then((result) => {
        console.log(
          `SaveKaro Full Rescan: -${result.deletedCount} deleted, ${result.remainingCount} total`
        );
      })
      .catch((err) => {
        console.error("SaveKaro: Full rescan error:", err);
      });
  }
});

// ==================== HELPER: Check if sync is needed ====================

async function shouldSync() {
  return new Promise((resolve) => {
    chrome.storage.local.get([LAST_SYNC_KEY], (result) => {
      if (!result[LAST_SYNC_KEY]) {
        resolve(true);
      } else {
        const timeSinceLastSync = Date.now() - result[LAST_SYNC_KEY];
        resolve(timeSinceLastSync > SYNC_INTERVAL);
      }
    });
  });
}

// ==================== HELPER: Fetch posts with pagination ====================

async function fetchPostsWithPagination(maxPages = 10) {
  const allUrns = [];
  let currentPage = 0;

  while (currentPage < maxPages) {
    console.log(`SaveKaro: Fetching page ${currentPage + 1}...`);

    try {
      const savedPostsUrl = "https://www.linkedin.com/my-items/saved-posts/";
      const response = await fetch(savedPostsUrl, {
        method: "GET",
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error(
          `Failed to fetch page ${currentPage}: ${response.status}`
        );
      }

      const html = await response.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, "text/html");

      const urnDivs = doc.querySelectorAll("div[data-chameleon-result-urn]");
      const pageUrns = Array.from(urnDivs)
        .map((div) => div.getAttribute("data-chameleon-result-urn"))
        .filter((u) => u && u.startsWith("urn:li:activity"));

      const newUrns = pageUrns.filter((urn) => !allUrns.includes(urn));
      allUrns.push(...newUrns);

      console.log(
        `SaveKaro: Page ${currentPage + 1}: ${pageUrns.length} posts (${
          newUrns.length
        } new)`
      );

      if (newUrns.length === 0) {
        console.log(
          "SaveKaro: No new posts on this page. Stopping pagination."
        );
        break;
      }

      currentPage++;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    } catch (err) {
      console.error(`SaveKaro: Error fetching page ${currentPage}:`, err);
      break;
    }
  }

  return allUrns;
}

// ==================== MAIN: Smart Delta Sync with Pagination & Deletion Detection ====================

async function deltaSyncWithSmartPagination() {
  console.log(
    "SaveKaro: Starting smart delta sync with pagination & deletion detection..."
  );

  const needsSync = await shouldSync();
  if (!needsSync) {
    console.log("SaveKaro: Sync not needed yet");
    return { newPosts: [], deletedPosts: [], totalPosts: 0 };
  }

  const storedData = await new Promise((resolve) => {
    chrome.storage.local.get([CACHE_KEY], (result) => {
      resolve(result[CACHE_KEY] || []);
    });
  });

  console.log(
    "SaveKaro: Fetching multiple pages to detect new posts beyond first page..."
  );
  const currentAllPosts = await fetchPostsWithPagination(
    PAGES_TO_CHECK_FOR_NEW
  );

  // Find new posts
  const newPostUrns = currentAllPosts.filter(
    (urn) => !storedData.includes(urn)
  );

  // Find deleted posts (those not in current pages but in cache)
  const confirmedDeletedUrns = storedData.filter(
    (urn) => !currentAllPosts.includes(urn)
  );

  let updatedUrns = [...storedData];

  // Remove deleted posts
  if (confirmedDeletedUrns.length > 0) {
    console.log(
      `SaveKaro: Detected ${confirmedDeletedUrns.length} deleted posts`
    );
    updatedUrns = updatedUrns.filter(
      (urn) => !confirmedDeletedUrns.includes(urn)
    );
  }

  // Add new posts to top
  if (newPostUrns.length > 0) {
    console.log(
      `SaveKaro: Found ${newPostUrns.length} new posts across ${PAGES_TO_CHECK_FOR_NEW} pages`
    );
    updatedUrns = [...newPostUrns, ...updatedUrns];
  }

  // Update cache if changes detected
  if (newPostUrns.length > 0 || confirmedDeletedUrns.length > 0) {
    console.log(
      `SaveKaro: Cache updated. +${newPostUrns.length}, -${confirmedDeletedUrns.length}, Total: ${updatedUrns.length}`
    );

    await new Promise((resolve) => {
      chrome.storage.local.set(
        {
          [CACHE_KEY]: updatedUrns,
          [LAST_SYNC_KEY]: Date.now(),
        },
        resolve
      );
    });

    return {
      newPosts: newPostUrns,
      deletedPosts: confirmedDeletedUrns,
      totalPosts: updatedUrns.length,
    };
  } else {
    console.log("SaveKaro: No changes detected");

    await new Promise((resolve) => {
      chrome.storage.local.set({ [LAST_SYNC_KEY]: Date.now() }, resolve);
    });

    return {
      newPosts: [],
      deletedPosts: [],
      totalPosts: storedData.length,
    };
  }
}

// ==================== FULL RESCAN WITH PAGINATION ====================

async function performFullRescanWithPagination() {
  console.log(
    "SaveKaro: Performing comprehensive full rescan with pagination..."
  );

  try {
    const allCurrentPosts = await fetchPostsWithPagination(50); // Safety limit of 50 pages

    const storedData = await new Promise((resolve) => {
      chrome.storage.local.get([CACHE_KEY], (result) => {
        resolve(result[CACHE_KEY] || []);
      });
    });

    const deletedPostUrns = storedData.filter(
      (urn) => !allCurrentPosts.includes(urn)
    );

    if (deletedPostUrns.length > 0) {
      console.log(
        `SaveKaro: Full rescan found ${deletedPostUrns.length} deleted posts`
      );

      const updatedUrns = storedData.filter(
        (urn) => !deletedPostUrns.includes(urn)
      );

      await new Promise((resolve) => {
        chrome.storage.local.set(
          {
            [CACHE_KEY]: updatedUrns,
            [LAST_SYNC_KEY]: Date.now(),
          },
          resolve
        );
      });

      return {
        deletedCount: deletedPostUrns.length,
        remainingCount: updatedUrns.length,
      };
    } else {
      console.log("SaveKaro: Full rescan - no deletions found");
      return { deletedCount: 0, remainingCount: storedData.length };
    }
  } catch (err) {
    console.error("SaveKaro: Full rescan error:", err);
    return { deletedCount: 0, remainingCount: 0, error: err.message };
  }
}

// ==================== MESSAGE LISTENER ====================

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "setupComplete") {
    console.log(
      `SaveKaro: Setup complete, caching ${request.data.length} posts`
    );
    chrome.storage.local.set({
      [CACHE_KEY]: request.data,
      [LAST_SYNC_KEY]: Date.now(),
    });
    sendResponse({ status: "success", cached: request.data.length });
  } else if (request.action === "getCachedPosts") {
    chrome.storage.local.get([CACHE_KEY], (result) => {
      const posts = result[CACHE_KEY] || [];
      sendResponse({
        posts: posts,
        count: posts.length,
      });
    });
    return true;
  } else if (request.action === "manualSync") {
    deltaSyncWithSmartPagination()
      .then((result) => {
        sendResponse({
          success: true,
          newPosts: result.newPosts.length,
          deletedPosts: result.deletedPosts.length,
          totalPosts: result.totalPosts,
        });
      })
      .catch((err) => {
        sendResponse({
          success: false,
          error: err.message,
        });
      });
    return true;
  } else if (request.action === "fullRescan") {
    performFullRescanWithPagination()
      .then((result) => {
        sendResponse({
          success: true,
          deletedCount: result.deletedCount,
          remainingCount: result.remainingCount,
        });
      })
      .catch((err) => {
        sendResponse({
          success: false,
          error: err.message,
        });
      });
    return true;
  } else if (request.action === "scrapingError") {
    console.error("SaveKaro: Scraping error:", request.error);
    sendResponse({ status: "error_logged" });
  } else if (request.action === "clearCache") {
    chrome.storage.local.set({
      [CACHE_KEY]: [],
      [LAST_SYNC_KEY]: null,
    });
    sendResponse({ status: "cache_cleared" });
  }
});
