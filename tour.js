// RemindIn's guided walkthrough: a spotlight over one control at a time and a
// small card that explains what it does. dashboard.js decides when to open it;
// this file only knows how to draw the steps and how to remember that the
// walkthrough was seen. No dependencies and no inline handlers, so it runs
// under the MV3 content policy.
(() => {
  // Shared with background.js (install) and dashboard.js (auto-launch guard).
  const TOUR_DONE_KEY = "remindin_tour_done";

  // The real ids from dashboard.html. The step list is filtered through these
  // selectors, so a markup change drops a step instead of breaking the tour.
  const SELECTORS = {
    fetchAll: "#setupBtn",
    syncRecent: "#syncBtn",
    searchInput: "#search",
    downloadExcel: "#exportBtn",
  };

  let activeTour = null;

  function buildSteps(options = {}) {
    // "Fresh" means the first full fetch has not happened yet: that is when
    // "click here" is the instruction the person actually needs.
    const fresh = options.firstFetchPending ?? (options.postCount === 0);
    return [
      {
        selector: SELECTORS.fetchAll,
        title: fresh ? "Import your saved posts" : "Scan the whole list",
        body: fresh
          ? "Start here. This imports every post you have saved on LinkedIn. Leave the LinkedIn tab open: a panel in its corner shows the progress, and closing the tab early stops the fetch. It closes itself when the pass is done and brings you back here."
          : "This re-reads your whole LinkedIn saved list. It takes longer than Sync recent, and it is the only way RemindIn notices posts you unsaved. The tab closes itself when the pass is done.",
        // On a first run the highlighted button is the whole point, so a real
        // click on it both starts the fetch and ends the tour.
        completeOnTargetClick: fresh,
      },
      {
        selector: SELECTORS.syncRecent,
        title: "Quick syncs after that",
        body: "Once the first full fetch is done, Sync recent pulls in only your newest saves, so an everyday update takes seconds instead of walking the whole list.",
      },
      {
        selector: SELECTORS.searchInput,
        title: "Search and label",
        body: "Search across post text, authors, and hashtags as you type. New label groups posts into your own shelves so a busy library stays readable.",
      },
      {
        selector: SELECTORS.downloadExcel,
        title: "Export and calendar reminders",
        body: "Download this library as an Excel file whenever you like. On LinkedIn itself, Add to calendar on any post creates a Google Calendar reminder for its deadline.",
        primaryLabel: fresh ? "Fetch posts now" : "Done",
        startsFetch: fresh,
      },
    ];
  }

  function makeButton(label, className, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  function start(options = {}) {
    // A second start (replay while the tour is open) replaces the old one
    // instead of stacking backdrops.
    if (activeTour) activeTour.finish({ markDone: false, silent: true });

    const steps = buildSteps(options).filter((step) => document.querySelector(step.selector));
    if (!steps.length) return false;

    const root = document.documentElement;
    const returnFocus = document.activeElement;
    let stepIndex = 0;
    let targetCleanup = null;
    let closed = false;

    // Swallows clicks outside the spotlight so a stray click cannot open a
    // dialog behind the tour. The step-1 button is raised above it instead.
    const blocker = document.createElement("div");
    blocker.className = "tour-blocker";
    blocker.setAttribute("aria-hidden", "true");

    // The ring itself. Its huge box shadow is what dims the rest of the page.
    const spotlight = document.createElement("div");
    spotlight.className = "tour-spotlight";
    spotlight.setAttribute("aria-hidden", "true");

    const card = document.createElement("div");
    card.className = "tour-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "tourTitle");
    card.setAttribute("aria-describedby", "tourBody");

    document.body.append(blocker, spotlight, card);
    // While the tour runs the sticky header gives up its stacking context,
    // otherwise the raised step-1 button would stay trapped behind the blocker.
    root.classList.add("tour-active");

    function currentTarget() {
      return document.querySelector(steps[stepIndex].selector);
    }

    function clearTarget() {
      if (targetCleanup) {
        targetCleanup();
        targetCleanup = null;
      }
      document.querySelectorAll(".tour-elevated-target").forEach((element) => {
        element.classList.remove("tour-elevated-target");
      });
    }

    function writeDone() {
      if (typeof chrome === "undefined" || !chrome.storage?.local) return;
      chrome.storage.local.set({ [TOUR_DONE_KEY]: true });
    }

    function finish({ markDone = true, silent = false } = {}) {
      if (closed) return;
      closed = true;
      clearTarget();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      document.removeEventListener("keydown", onKeyDown);
      blocker.remove();
      spotlight.remove();
      card.remove();
      root.classList.remove("tour-active");
      activeTour = null;
      if (markDone) {
        writeDone();
        options.onDone?.();
      }
      // Handing focus back keeps keyboard users where they were before.
      if (!silent) returnFocus?.focus?.({ preventScroll: true });
    }

    function position() {
      const target = currentTarget();
      if (!target) return;
      const rect = target.getBoundingClientRect();
      const pad = 6;
      spotlight.style.top = `${rect.top - pad}px`;
      spotlight.style.left = `${rect.left - pad}px`;
      spotlight.style.width = `${rect.width + pad * 2}px`;
      spotlight.style.height = `${rect.height + pad * 2}px`;
      spotlight.style.borderRadius = window.getComputedStyle(target).borderRadius || "10px";

      const cardRect = card.getBoundingClientRect();
      const margin = 14;
      const centered = rect.left + rect.width / 2 - cardRect.width / 2;
      const left = Math.min(
        Math.max(margin, centered),
        Math.max(margin, window.innerWidth - cardRect.width - margin)
      );

      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      let top =
        spaceBelow >= cardRect.height + margin * 2 || spaceBelow >= spaceAbove
          ? rect.bottom + margin
          : rect.top - cardRect.height - margin;
      // Keep the card fully on screen even when the target hugs an edge.
      top = Math.max(
        margin,
        Math.min(top, Math.max(margin, window.innerHeight - cardRect.height - margin))
      );

      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
    }

    function advance() {
      const step = steps[stepIndex];
      if (stepIndex < steps.length - 1) {
        stepIndex += 1;
        render();
        return;
      }
      // The last step offers to start the import for someone who read through
      // instead of clicking the highlighted button.
      finish({ markDone: true });
      if (step.startsFetch) document.querySelector(SELECTORS.fetchAll)?.click();
    }

    function render() {
      clearTarget();
      const step = steps[stepIndex];
      const target = currentTarget();
      if (!target) {
        finish({ markDone: false });
        return;
      }

      target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });

      if (step.completeOnTargetClick) {
        target.classList.add("tour-elevated-target");
        const onDirectClick = () => finish({ markDone: true });
        target.addEventListener("click", onDirectClick, { once: true });
        targetCleanup = () => target.removeEventListener("click", onDirectClick);
      }

      card.replaceChildren();

      const counter = document.createElement("p");
      counter.className = "tour-step-count";
      counter.textContent = `Step ${stepIndex + 1} of ${steps.length}`;

      const title = document.createElement("h4");
      title.className = "tour-title";
      title.id = "tourTitle";
      title.textContent = step.title;

      const body = document.createElement("p");
      body.className = "tour-body";
      body.id = "tourBody";
      body.textContent = step.body;

      const actions = document.createElement("div");
      actions.className = "tour-actions";

      const skip = makeButton("Skip", "tour-btn-ghost", () => finish({ markDone: true }));
      const nav = document.createElement("div");
      nav.className = "tour-nav";

      if (stepIndex > 0) {
        nav.append(
          makeButton("Back", "tour-btn-ghost", () => {
            stepIndex -= 1;
            render();
          })
        );
      }

      const nextLabel = step.primaryLabel || (stepIndex === steps.length - 1 ? "Done" : "Next");
      const next = makeButton(nextLabel, "tour-btn-primary", advance);
      nav.append(next);
      actions.append(skip, nav);
      card.append(counter, title, body, actions);

      // Layout has to exist before the card can be measured, so position and
      // focus happen on the next frame rather than inline.
      requestAnimationFrame(() => {
        position();
        next.focus({ preventScroll: true });
      });
    }

    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        finish({ markDone: true });
        return;
      }
      if (event.key === "ArrowRight") {
        if (stepIndex < steps.length - 1) {
          event.preventDefault();
          stepIndex += 1;
          render();
        }
        return;
      }
      if (event.key === "ArrowLeft") {
        if (stepIndex > 0) {
          event.preventDefault();
          stepIndex -= 1;
          render();
        }
        return;
      }
      if (event.key !== "Tab") return;

      // The card is a modal dialog, so Tab stays inside it. Someone who wants
      // the highlighted button can reach it through Next, or click it directly.
      const focusable = Array.from(card.querySelectorAll("button"));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!card.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    activeTour = { finish };
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    document.addEventListener("keydown", onKeyDown);

    render();
    return true;
  }

  window.RemindInTour = { start, isActive: () => Boolean(activeTour) };
})();
