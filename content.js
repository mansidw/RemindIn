// content.js - SaveKaro Content Script (FIXED - PROPER INFINITE SCROLL)
// The key: LinkedIn uses a feed container with Intersection Observer
// We need to scroll THAT container, not the window

(async () => {
  try {
    console.log("SaveKaro: Content script injected");

    const urlParams = new URLSearchParams(window.location.search);
    const isSetupMode = urlParams.has("SaveKaro_setup");

    console.log("SaveKaro: Setup mode?", isSetupMode);

    // ==================== HELPER FUNCTIONS ====================

    function getActivityUrns() {
      // Method 1: Try main selector
      let urnDivs = document.querySelectorAll("div[data-chameleon-result-urn]");
      console.log(
        `SaveKaro DEBUG: data-chameleon-result-urn found: ${urnDivs.length}`
      );

      const urns = Array.from(urnDivs)
        .map((div) => div.getAttribute("data-chameleon-result-urn"))
        .filter((urn) => urn && urn.startsWith("urn:li:activity"));

      console.log(`SaveKaro DEBUG: Extracted ${urns.length} valid URNs`);
      return urns;
    }

    // ==================== FIND THE ACTUAL FEED CONTAINER ====================
    function findFeedContainer() {
      // LinkedIn's feed is typically in one of these containers
      const selectors = [
        'div[role="main"]', // Primary content area
        "main", // HTML main element
        '[class*="scaffold-layout__main"]', // LinkedIn's main content
        '[class*="feed-container"]', // Feed specific
      ];

      for (const selector of selectors) {
        const container = document.querySelector(selector);
        if (container && container.scrollHeight > container.clientHeight) {
          console.log(
            `SaveKaro DEBUG: Found scrollable container: ${selector}`
          );
          console.log(
            `SaveKaro DEBUG: ScrollHeight: ${container.scrollHeight}, ClientHeight: ${container.clientHeight}`
          );
          return container;
        }
      }

      console.log(
        "SaveKaro DEBUG: No scrollable container found, using window"
      );
      return window;
    }

    async function performSmartScroll() {
      console.log("SaveKaro DEBUG: Starting smart scroll sequence");

      const feedContainer = findFeedContainer();
      let scrollElement =
        feedContainer === window ? document.documentElement : feedContainer;

      // Get initial scroll position
      const initialScrollTop = scrollElement.scrollTop;
      console.log(
        `SaveKaro DEBUG: Initial scroll position: ${initialScrollTop}`
      );

      // Scroll to bottom
      if (feedContainer === window) {
        window.scrollTo(0, document.body.scrollHeight);
      } else {
        scrollElement.scrollTop = scrollElement.scrollHeight;
      }

      console.log(
        `SaveKaro DEBUG: Scrolled to bottom. New position: ${scrollElement.scrollTop}`
      );

      // Wait for content to load (important: give time for intersection observer to trigger)
      await new Promise((resolve) => setTimeout(resolve, 4000));

      // If nothing loaded, try scrolling up and down to trigger lazy loading
      if (scrollElement.scrollTop === initialScrollTop) {
        console.log(
          "SaveKaro DEBUG: Position unchanged, trying aggressive scroll technique"
        );

        // Scroll up a bit
        scrollElement.scrollTop = Math.max(0, scrollElement.scrollTop - 500);
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // Scroll back down
        scrollElement.scrollTop = scrollElement.scrollHeight;
        console.log("SaveKaro DEBUG: Performed aggressive scroll");

        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }

    async function clickShowMoreBtn() {
      // Try multiple selectors for the button
      let button = null;

      const selectors = [
        'button[class*="scaffold-finite-scroll__load-button"]',
        'button[aria-label*="Show more"]',
        '[role="button"][class*="load-button"]',
        'button:not([disabled])[class*="show"]',
      ];

      for (const selector of selectors) {
        try {
          button = document.querySelector(selector);
          if (button) {
            console.log(
              `SaveKaro DEBUG: Button found with selector: ${selector}`
            );
            break;
          }
        } catch (e) {
          console.log(`SaveKaro DEBUG: Selector error ${selector}:`, e);
        }
      }

      // Fallback: text-based search
      if (!button) {
        const buttons = Array.from(document.querySelectorAll("button"));
        button = buttons.find((btn) =>
          btn.textContent.toLowerCase().includes("show more")
        );
        if (button) {
          console.log("SaveKaro DEBUG: Button found via text search");
        }
      }

      if (button && !button.disabled && button.offsetParent !== null) {
        console.log("SaveKaro DEBUG: Button is clickable, attempting click");
        try {
          button.click();
          console.log("SaveKaro DEBUG: Button clicked successfully");
          await new Promise((resolve) => setTimeout(resolve, 3000));
          return true;
        } catch (e) {
          console.log("SaveKaro DEBUG: Error clicking button:", e);
        }
      }

      console.log(
        "SaveKaro DEBUG: Show more button not found or not clickable"
      );
      return false;
    }

    // ==================== CUSTOM UI FUNCTIONS ====================

    function createSetupUI() {
      const container = document.createElement("div");
      container.className = "SaveKaro-setup-container";
      container.id = "SaveKaro-setup-ui";

      container.innerHTML = `
        <div class="SaveKaro-setup-content">
          <div class="SaveKaro-logo">🎯</div>
          <h1 class="SaveKaro-title">SaveKaro Setup</h1>
          <p class="SaveKaro-subtitle">Fetching all your LinkedIn saved posts...</p>
          
          <div class="SaveKaro-progress-section">
            <div class="SaveKaro-loader"></div>
            <div class="SaveKaro-status" id="SaveKaro-status">Initializing...</div>
            <div class="SaveKaro-counter" id="SaveKaro-counter">0</div>
            
            <div class="SaveKaro-stats">
              <div class="stat-item">
                <div class="stat-value" id="stat-posts">0</div>
                <div class="stat-label">Posts Found</div>
              </div>
              <div class="stat-item">
                <div class="stat-value" id="stat-time">0s</div>
                <div class="stat-label">Elapsed Time</div>
              </div>
            </div>
            
            <div class="SaveKaro-activities" id="SaveKaro-activities"></div>
          </div>
        </div>
      `;

      return container;
    }

    function updateUIProgress(posts, status, startTime) {
      const statusEl = document.getElementById("SaveKaro-status");
      const counterEl = document.getElementById("SaveKaro-counter");
      const postsEl = document.getElementById("stat-posts");
      const timeEl = document.getElementById("stat-time");

      if (statusEl) statusEl.textContent = status;
      if (counterEl) counterEl.textContent = posts;
      if (postsEl) postsEl.textContent = posts;

      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      if (timeEl) timeEl.textContent = elapsed + "s";
    }

    function addActivityLog(message, icon = "📌") {
      const activitiesEl = document.getElementById("SaveKaro-activities");
      if (activitiesEl) {
        const item = document.createElement("div");
        item.className = "activity-item";
        item.innerHTML = `
          <span class="activity-icon">${icon}</span>
          <span class="activity-text">${message}</span>
        `;
        activitiesEl.appendChild(item);
        activitiesEl.scrollTop = activitiesEl.scrollHeight;
      }
    }

    function showCompletionUI(totalPosts) {
      const content = document.querySelector(".SaveKaro-setup-content");
      if (content) {
        content.classList.add("SaveKaro-complete");
        content.innerHTML = `
          <div class="complete-icon">✅</div>
          <div class="complete-message">Setup Complete!</div>
          <div class="complete-details">
            Successfully fetched <strong>${totalPosts}</strong> saved posts
          </div>
          <button class="cta-button" id="SaveKaro-finish-btn">
            🎉 Done - Close Tab
          </button>
        `;

        document
          .getElementById("SaveKaro-finish-btn")
          .addEventListener("click", () => {
            window.close();
          });
      }
    }

    // ==================== MAIN SETUP LOGIC ====================

    if (isSetupMode) {
      console.log("SaveKaro: Setup mode ACTIVATED");

      // Wait for DOM to be ready
      await new Promise((resolve) => setTimeout(resolve, 1500));

      // Hide LinkedIn UI and show custom UI
      document.documentElement.style.overflow = "hidden";
      document.body.classList.add("SaveKaro-setup-mode");

      const setupUI = createSetupUI();
      document.body.appendChild(setupUI);

      console.log("SaveKaro: Custom UI injected");

      const startTime = Date.now();
      const allUrnsSet = new Set();

      let noNewPostsCount = 0;
      let iterations = 0;
      const maxIterations = 200;
      const maxNoNewPostsConsecutive = 10; // Increased to be more patient

      addActivityLog("Connecting to LinkedIn...", "🔗");
      updateUIProgress(0, "Starting scrape...", startTime);

      // Full scrape
      while (
        iterations < maxIterations &&
        noNewPostsCount < maxNoNewPostsConsecutive
      ) {
        iterations++;

        console.log(`\n=== ITERATION ${iterations} ===`);

        // Perform smart scroll (finds the right container)
        await performSmartScroll();

        updateUIProgress(
          allUrnsSet.size,
          `Scrolling... (${iterations})`,
          startTime
        );
        addActivityLog(`Scroll attempt ${iterations}...`, "📜");

        // Try button as backup
        const clicked = await clickShowMoreBtn();
        if (clicked) {
          addActivityLog('✓ Clicked "Show more" button', "🔄");
          noNewPostsCount = 0;
        }

        // Get current URNs
        const currUrns = getActivityUrns();

        // Record size before adding
        const sizeBeforeAdd = allUrnsSet.size;

        // Add URNs to set
        currUrns.forEach((urn) => allUrnsSet.add(urn));

        // Calculate new URNs
        const newUrnsInThisScroll = allUrnsSet.size - sizeBeforeAdd;

        console.log(
          `SaveKaro DEBUG: Current viewport URNs: ${currUrns.length}, Size before: ${sizeBeforeAdd}, Size after: ${allUrnsSet.size}`
        );
        console.log(
          `SaveKaro DEBUG: Current URNs fetched: ${currUrns.join(",")}`
        );

        if (newUrnsInThisScroll > 0) {
          noNewPostsCount = 0;

          updateUIProgress(
            allUrnsSet.size,
            `Found ${newUrnsInThisScroll} new posts!`,
            startTime
          );
          addActivityLog(
            `✓ Loaded ${newUrnsInThisScroll} new posts (Total: ${allUrnsSet.size})`,
            "✨"
          );

          console.log(
            `SaveKaro: New posts found: ${newUrnsInThisScroll}, Total accumulated: ${allUrnsSet.size}`
          );
        } else {
          noNewPostsCount++;
          console.log(
            `SaveKaro: No new posts. Count: ${noNewPostsCount}/${maxNoNewPostsConsecutive}`
          );
          updateUIProgress(
            allUrnsSet.size,
            `No new posts (${
              maxNoNewPostsConsecutive - noNewPostsCount
            } checks left)`,
            startTime
          );
          addActivityLog(
            `No new posts (${noNewPostsCount}/${maxNoNewPostsConsecutive})`,
            "⏳"
          );

          if (noNewPostsCount >= maxNoNewPostsConsecutive) {
            console.log("SaveKaro: Reached end - stopping");
            addActivityLog("End of posts reached! 🎉", "🎉");
            break;
          }
        }
      }

      // Convert Set to Array
      const allUrnsArray = Array.from(allUrnsSet);

      console.log(`\n=== SCRAPING FINISHED ===`);
      console.log(`Total URNs: ${allUrnsArray.length}`);
      console.log(`Total Iterations: ${iterations}`);
      console.log(`Final URN List:`, allUrnsArray);

      // Send data to background
      chrome.runtime.sendMessage(
        {
          action: "setupComplete",
          data: allUrnsArray,
        },
        (response) => {
          console.log("SaveKaro: Background response:", response);
        }
      );

      updateUIProgress(allUrnsArray.length, "Finalizing...", startTime);
      addActivityLog("All posts fetched successfully!", "🎉");

      await new Promise((resolve) => setTimeout(resolve, 1500));

      showCompletionUI(allUrnsArray.length);

      setTimeout(() => {
        window.history.replaceState(
          {},
          document.title,
          "https://www.linkedin.com/my-items/saved-posts/"
        );
        window.close();
      }, 4000);
    } else {
      console.log("SaveKaro: Normal mode");
      chrome.storage.local.get(["allPostsUrns", "setupComplete"], (result) => {
        if (result.setupComplete && result.allPostsUrns) {
          console.log(
            `SaveKaro: Using cached ${result.allPostsUrns.length} posts`
          );
        }
      });
    }
  } catch (error) {
    console.error("SaveKaro: FATAL ERROR:", error);
    alert("SaveKaro Error: " + error.message);
    chrome.runtime.sendMessage({
      action: "scrapingError",
      error: error.message,
    });
  }
})();
