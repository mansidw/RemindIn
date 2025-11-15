// popup.js - SaveKaro Popup Script (FINAL VERSION)
// Features: Setup, sync, full rescan, real-time updates

document.addEventListener("DOMContentLoaded", async () => {
  const setupBtn = document.getElementById("setupBtn");
  const syncBtn = document.getElementById("syncBtn");
  const rescanBtn = document.getElementById("rescanBtn");
  const statusDiv = document.getElementById("status");
  const countDiv = document.getElementById("count");

  console.log("SaveKaro: Popup loaded");

  // ==================== DISPLAY CACHED POST COUNT ====================
  function updateCachedCount() {
    chrome.runtime.sendMessage({ action: "getCachedPosts" }, (response) => {
      if (response && response.count > 0) {
        countDiv.textContent = `${response.count} posts cached`;
        countDiv.style.color = "#0A66C2";
      } else {
        countDiv.textContent = "⚠️ No cached posts yet";
        countDiv.style.color = "#f5a623";
      }
    });
  }

  // Initial count display
  updateCachedCount();

  // ==================== SETUP BUTTON CLICK HANDLER ====================
  setupBtn.addEventListener("click", async () => {
    setupBtn.disabled = true;
    syncBtn.disabled = true;
    rescanBtn.disabled = true;
    statusDiv.textContent = "🔗 Opening LinkedIn Saved Posts...";
    statusDiv.className = "";

    const setupUrl =
      "https://www.linkedin.com/my-items/saved-posts/?SaveKaro_setup=true";

    try {
      chrome.tabs.create({ url: setupUrl }, (tab) => {
        chrome.storage.local.set({ setupTabId: tab.id });
        console.log("SaveKaro: Setup tab created with ID:", tab.id);

        setTimeout(() => {
          if (statusDiv.textContent.includes("Opening")) {
            statusDiv.textContent =
              "⏳ Setup in progress in new tab... Please wait for fetch to complete.";
          }
        }, 1000);
      });
    } catch (error) {
      statusDiv.textContent = "❌ Error: Could not open LinkedIn page";
      statusDiv.className = "error";
      setupBtn.disabled = false;
      syncBtn.disabled = false;
      rescanBtn.disabled = false;
      console.error("SaveKaro: Setup error:", error);
    }
  });

  // ==================== SYNC BUTTON CLICK HANDLER ====================
  syncBtn.addEventListener("click", () => {
    syncBtn.disabled = true;
    setupBtn.disabled = true;
    rescanBtn.disabled = true;
    statusDiv.innerHTML =
      '<span class="spinner">⏳</span> Syncing for new/deleted posts...';
    statusDiv.className = "";

    chrome.runtime.sendMessage({ action: "manualSync" }, (response) => {
      if (response && response.success) {
        let message = `✅ Sync complete!`;
        if (response.newPosts > 0) message += ` +${response.newPosts} new`;
        if (response.deletedPosts > 0)
          message += ` -${response.deletedPosts} deleted`;
        if (response.newPosts === 0 && response.deletedPosts === 0)
          message += ` No changes`;

        statusDiv.innerHTML = message;
        statusDiv.className = "success";
        updateCachedCount();
      } else {
        statusDiv.textContent = `❌ Sync failed: ${
          response?.error || "Unknown error"
        }`;
        statusDiv.className = "error";
      }

      setupBtn.disabled = false;
      syncBtn.disabled = false;
      rescanBtn.disabled = false;
    });
  });

  // ==================== FULL RESCAN BUTTON CLICK HANDLER ====================
  if (rescanBtn) {
    rescanBtn.addEventListener("click", () => {
      rescanBtn.disabled = true;
      syncBtn.disabled = true;
      setupBtn.disabled = true;
      statusDiv.innerHTML =
        '<span class="spinner">🔍</span> Full rescan in progress...';
      statusDiv.className = "";

      chrome.runtime.sendMessage({ action: "fullRescan" }, (response) => {
        if (response && response.success) {
          let message = `✅ Rescan complete!`;
          if (response.deletedCount > 0)
            message += ` -${response.deletedCount} deleted posts removed`;
          message += ` (${response.remainingCount} total)`;

          statusDiv.innerHTML = message;
          statusDiv.className = "success";
          updateCachedCount();
        } else {
          statusDiv.textContent = `❌ Rescan failed: ${
            response?.error || "Unknown error"
          }`;
          statusDiv.className = "error";
        }

        setupBtn.disabled = false;
        syncBtn.disabled = false;
        rescanBtn.disabled = false;
      });
    });
  }

  // ==================== LISTEN FOR BACKGROUND UPDATES ====================
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "setupComplete") {
      console.log("SaveKaro Popup: Setup complete notification received");
      statusDiv.innerHTML = `✅ Setup complete! Cached ${request.cached} posts.`;
      statusDiv.className = "success";
      updateCachedCount();
      setupBtn.disabled = false;
      syncBtn.disabled = false;
      rescanBtn.disabled = false;
    }
  });
});
