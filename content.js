(async () => {
  if (window.__remindInRunning) return;
  window.__remindInRunning = true;

  const params = new URLSearchParams(window.location.search);
  const mode = params.has("RemindIn_setup")
    ? "setup"
    : params.has("RemindIn_sync")
      ? "sync"
      : null;

  if (!mode) return;

  const fullScrape = mode === "setup";
  const maxIterations = fullScrape ? 200 : 25;
  const maxQuietRounds = fullScrape ? 8 : 4;
  const seen = new Map();
  // LinkedIn orders saved posts newest-first, and that order is the only "date
  // saved" signal the page gives. Each card is stamped with a timestamp that runs
  // backwards from the start of this pass, so the newest saved lands on the
  // largest value, the oldest on the smallest, and posts saved since the last
  // pass sit on top of the library.
  const pass = { startedAt: Date.now(), position: 0 };

  const panel = createPanel(fullScrape);
  document.body.appendChild(panel);

  try {
    await delay(1500);
    await send({ action: "scrapeStarted", mode });
    setPanel(panel, "Reading saved posts…", 0);

    let quietRounds = 0;
    let iteration = 0;

    while (iteration < maxIterations && quietRounds < maxQuietRounds) {
      iteration += 1;
      scrollFeed();
      await delay(1600);
      await clickShowMore();
      await expandSnippets(6);

      const posts = extractPosts(document, pass);
      let added = 0;
      const batch = [];

      for (const post of posts) {
        const previous = seen.get(post.urn);
        const richer =
          !previous ||
          (post.text || "").length > (previous.text || "").length ||
          (!previous.authorName && post.authorName);
        if (richer) {
          if (!previous) added += 1;
          seen.set(post.urn, post);
          batch.push(post);
        }
      }

      if (batch.length) {
        await send({ action: "upsertPosts", posts: batch, source: mode });
      }

      if (added > 0) quietRounds = 0;
      else quietRounds += 1;

      setPanel(
        panel,
        added > 0
          ? `Saved ${added} new posts`
          : `No new posts (${quietRounds}/${maxQuietRounds})`,
        seen.size
      );
      await send({ action: "scrapeProgress", mode, found: seen.size });
    }

    const finished = await send({
      action: "setupFinished",
      mode,
      seenUrns: Array.from(seen.keys()),
    });

    if (finished?.skipped) {
      setPanel(panel, "No posts found. Stay on the saved-posts page while logged in.", seen.size, true);
      return;
    }

    showDone(panel, seen.size, fullScrape);
  } catch (error) {
    console.error("RemindIn:", error);
    setPanel(panel, error.message || "Scrape failed", seen.size, true);
    await send({ action: "scrapingError", error: error.message || "Scrape failed" });
  }
})();

function extractPosts(root, pass) {
  const cards = root.querySelectorAll("[data-chameleon-result-urn]");
  const posts = [];

  cards.forEach((card) => {
    const urn = card.getAttribute("data-chameleon-result-urn");
    if (!urn || !urn.startsWith("urn:li:activity")) return;

    const authorLink = card.querySelector(
      ".entity-result__content-actor a[href*='/in/'], .entity-result__content-actor a[href*='%2Fin%2F']"
    );
    const visibleName = authorLink?.querySelector("span[aria-hidden='true']");
    const image = card.querySelector(".entity-result__content-image img, img[alt]");
    const authorName = clean(visibleName?.textContent || image?.getAttribute("alt") || "");

    const headlineNode = card.querySelector(
      ".entity-result__content-actor .t-14.t-black.t-normal"
    );
    const summary = card.querySelector("[class*='entity-result__content-summary']");
    const text = summary ? cleanBlock(summary.innerText).replace(/…?\s*see more\s*$/i, "") : "";

    const postLink = Array.from(card.querySelectorAll("a[href]")).find((anchor) => {
      const href = anchor.href || "";
      return href.includes(urn) || href.includes(encodeURIComponent(urn));
    });

    posts.push({
      urn,
      url: postLink?.href || `https://www.linkedin.com/feed/update/${urn}/`,
      authorName,
      authorProfileUrl: authorLink?.href || "",
      headline: clean(headlineNode?.textContent || ""),
      text,
      hashtags: extractHashtags(text),
      capturedAt: Date.now(),
      // Runs downwards through the pass, so a card further from the top of the
      // saved list gets an earlier stamp: that is "saved longer ago".
      savedAt: pass.startedAt - pass.position,
    });
    pass.position += 1;
  });

  return posts;
}

function extractHashtags(text) {
  const tags = new Set();
  for (const match of text.matchAll(/#([\p{L}\p{N}_]+)/gu)) {
    tags.add(match[1]);
  }
  return Array.from(tags);
}

function clean(value) {
  return (value || "").replace(/\s+/g, " ").trim();
}

function cleanBlock(value) {
  return (value || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function scrollFeed() {
  const feed = document.querySelector(".scaffold-finite-scroll__content");
  window.scrollBy(0, Math.round(window.innerHeight * 0.9));

  let node = feed || document.scrollingElement;
  while (node && node !== document.documentElement) {
    if (node.scrollHeight > node.clientHeight + 40) {
      node.scrollTop = node.scrollHeight;
    }
    node = node.parentElement;
  }

  window.scrollTo(0, document.documentElement.scrollHeight);
}

async function clickShowMore() {
  const selectors = [
    "button.scaffold-finite-scroll__load-button",
    'button[aria-label*="Show more results"]',
    'button[aria-label*="Show more"]',
  ];

  let button = null;
  for (const selector of selectors) {
    button = document.querySelector(selector);
    if (button) break;
  }

  if (!button) {
    button = Array.from(document.querySelectorAll("button")).find((candidate) =>
      /show more/i.test(candidate.textContent || "")
    );
  }

  if (!button || button.disabled || button.offsetParent === null) return false;
  button.click();
  await delay(1800);
  return true;
}

async function expandSnippets(limit) {
  const buttons = Array.from(
    document.querySelectorAll(
      "button.reusable-search-show-more-link, button[aria-label^='See more']"
    )
  ).slice(0, limit);

  for (const button of buttons) {
    button.click();
    await delay(250);
  }
}

function createPanel(fullScrape) {
  const panel = document.createElement("aside");
  panel.id = "remindin-panel";
  panel.innerHTML = `
    <div class="remindin-panel-title">RemindIn</div>
    <div class="remindin-panel-status" role="status">Starting…</div>
    <div class="remindin-panel-count">0 posts</div>
    <div class="remindin-panel-note">${
      fullScrape
        ? "Full fetch. Leave this tab open."
        : "Checking the latest saved posts."
    }</div>
    <div class="remindin-panel-hint">Don't scroll or click this page while it runs. RemindIn is scrolling it for you, and stray clicks can make it skip posts.<br />Use another tab — just keep this one open.</div>
  `;
  return panel;
}

function setPanel(panel, status, count, isError) {
  const statusNode = panel.querySelector(".remindin-panel-status");
  const countNode = panel.querySelector(".remindin-panel-count");
  const hintNode = panel.querySelector(".remindin-panel-hint");
  if (statusNode) {
    statusNode.textContent = status;
    statusNode.classList.toggle("is-error", Boolean(isError));
  }
  if (countNode) countNode.textContent = `${count} posts`;
  // "Leave this page alone" only holds while the pass is running. Once it stops
  // with an error there is nothing left to leave alone, so the line goes away.
  if (hintNode) hintNode.hidden = Boolean(isError);
}

function showDone(panel, count, fullScrape) {
  panel.innerHTML = "";
  const title = document.createElement("div");
  title.className = "remindin-panel-title";
  title.textContent = "RemindIn";

  const status = document.createElement("div");
  status.className = "remindin-panel-status";
  status.setAttribute("role", "status");
  status.textContent = fullScrape ? "All saved posts stored." : "Recent posts stored.";

  const countNode = document.createElement("div");
  countNode.className = "remindin-panel-count";
  countNode.textContent = `${count} posts`;

  const note = document.createElement("div");
  note.className = "remindin-panel-note";
  note.textContent = "Opening your library and closing this tab.";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "remindin-panel-button";
  button.textContent = "Open library";
  button.addEventListener("click", () => {
    send({ action: "openDashboard" });
  });

  panel.append(title, status, countNode, note, button);
  // This page ends the pass scrolled to the bottom, with LinkedIn still not
  // answering some of its own controls, so the worker closes it and puts the
  // library in front. The button above stays for the case where that reply
  // never arrives and the tab is still here.
  send({ action: "finishScrape", mode: fullScrape ? "setup" : "sync" }).then((result) => {
    // No reply means the worker is gone, and ok:false means the library could
    // not be opened. Either way this page stays: closing it would leave nothing
    // in front of the person.
    if (!result?.ok || result.closed) return;
    // The library did open, but the worker had no tab id to close, so the page
    // tries on its own: a tab the extension opened may close itself.
    window.close();
  });
}

function send(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(response);
    });
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
