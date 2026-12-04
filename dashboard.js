const state = {
  posts: [],
  shelves: [],
  sync: null,
  view: "label",
  openLabelId: null,
  query: "",
  showRemoved: false,
  sort: "newest",
};

const libraryEl = document.getElementById("library");
const statsEl = document.getElementById("stats");
const statusEl = document.getElementById("status");
let toastTimer = 0;
let disconnectTimer = 0;
let showedSyncSuggestion = false;

const topbarEl = document.querySelector(".topbar");
const setupBtn = document.getElementById("setupBtn");
const syncBtn = document.getElementById("syncBtn");
const replayTourBtn = document.getElementById("btn-replay-tour");
// Kept in sync with background.js and tour.js: false is written once, by the
// browser's install event, and means "this person has not seen the walkthrough".
const TOUR_DONE_KEY = "remindin_tour_done";
const SYNC_TIP = syncBtn.dataset.tip;
const SYNC_TIP_GUARDED = "Run 'Fetch all saved posts' first to import your backlog.";
let tourDone = null;
let autoTourChecked = false;

// The sort choice is a view preference, so it lives next to the theme instead of
// in IndexedDB with the library. One small button flips it: the bars swap ends and
// the tooltip names the order that is showing, so nothing else has to be on screen.
const SORT_KEY = "remindin-sort";
const sortToggle = document.getElementById("sortToggle");

function readSort() {
  try {
    return localStorage.getItem(SORT_KEY) === "oldest" ? "oldest" : "newest";
  } catch {
    return "newest";
  }
}

function sortName(sort) {
  return sort === "oldest" ? "oldest saved first" : "newest saved first";
}

function syncSortToggle() {
  const other = state.sort === "oldest" ? "newest" : "oldest";
  const current = sortName(state.sort);
  const next = sortName(other);
  sortToggle.dataset.sort = state.sort;
  sortToggle.dataset.tip = `Showing ${current}. Click to flip to ${next}.`;
  sortToggle.setAttribute("aria-label", `Sort: ${current}. Click for ${next}.`);
}

state.sort = readSort();
syncSortToggle();
sortToggle.addEventListener("click", () => {
  state.sort = state.sort === "oldest" ? "newest" : "oldest";
  try {
    localStorage.setItem(SORT_KEY, state.sort);
  } catch {
    // A blocked store still sorts this view.
  }
  syncSortToggle();
  render();
});

function syncTopbarState() {
  topbarEl.classList.toggle("is-stuck", window.scrollY > 4);
}

window.addEventListener("scroll", syncTopbarState, { passive: true });
syncTopbarState();

function startFullFetch() {
  chrome.runtime.sendMessage({ action: "startScrape", mode: "setup" });
}

function startSyncRecent() {
  chrome.runtime.sendMessage({ action: "startScrape", mode: "sync" });
}

setupBtn.addEventListener("click", startFullFetch);
syncBtn.addEventListener("click", startSyncRecent);

replayTourBtn.addEventListener("click", () => {
  window.RemindInTour?.start({
    isReplay: true,
    postCount: state.posts.length,
    firstFetchPending: needsFirstFetch(),
    onDone: markTourDone,
  });
});

document.getElementById("search").addEventListener("input", (event) => {
  state.query = event.target.value.trim().toLowerCase();
  render();
});

document.getElementById("showRemoved").addEventListener("change", (event) => {
  state.showRemoved = event.target.checked;
  refresh();
});

document.getElementById("newLabelBtn").addEventListener("click", () => openShelfEditor(null));
document.getElementById("exportBtn").addEventListener("click", downloadExcel);
document.getElementById("disconnectBtn").addEventListener("click", disconnectCalendar);
document.getElementById("shelfDialogClose").addEventListener("click", closeShelfEditor);
document.getElementById("shelfDialogBackdrop").addEventListener("click", closeShelfEditor);
document.getElementById("shelfForm").addEventListener("submit", saveShelfEditor);
document.getElementById("shelfDeleteBtn").addEventListener("click", confirmDeleteShelf);
document.getElementById("bookFiling").addEventListener("submit", saveBookFiling);
let clearBookDeadline = false;
document.getElementById("bookClearDeadline").addEventListener("click", () => {
  clearBookDeadline = true;
  document.getElementById("bookDeadlineFields").hidden = true;
  const reminded = document.getElementById("bookReminded");
  reminded.hidden = false;
  reminded.textContent = "Deadline removed";
});
document.getElementById("bookShelfSelect").addEventListener("change", () => {
  document.getElementById("bookNewShelfFields").hidden =
    document.getElementById("bookShelfSelect").value !== "__new__";
});

document.querySelectorAll(".views button").forEach((button) => {
  button.addEventListener("click", () => {
    state.view = button.dataset.view;
    state.openLabelId = null;
    document.getElementById("newLabelBtn").hidden = state.view !== "label";
    document.querySelectorAll(".views button").forEach((item) => {
      const selected = item === button;
      item.classList.toggle("active", selected);
      item.setAttribute("aria-selected", selected ? "true" : "false");
    });
    render();
  });
});

document.getElementById("bookClose").addEventListener("click", closeBook);
document.querySelector(".book-dialog-backdrop").addEventListener("click", closeBook);
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!document.getElementById("shelfDialog").hidden) closeShelfEditor();
  else if (!document.getElementById("bookDialog").hidden) closeBook();
});

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((request) => {
    if (request.action === "libraryUpdated") {
      refresh();
      refreshAccount();
    }
  });
}

refresh().then(maybeStartTour);
refreshAccount();

async function refresh() {
  state.posts = await RemindInDB.getAllPosts({ includeRemoved: state.showRemoved });
  state.shelves = await RemindInDB.getShelves();
  state.sync = await RemindInDB.getSyncState();
  render();
}

// "Pre-first-fetch" is the only state the dashboard has to hold a hand through:
// no posts yet and no completed full fetch. The completed fetch already lives in
// IndexedDB (sync.lastFullSync), so no second flag is needed for it.
function needsFirstFetch() {
  return state.posts.length === 0 && !state.sync?.lastFullSync;
}

async function readTourDone() {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return null;
  try {
    const stored = await chrome.storage.local.get(TOUR_DONE_KEY);
    return stored[TOUR_DONE_KEY] ?? null;
  } catch (error) {
    return null;
  }
}

function markTourDone() {
  if (tourDone === true) return;
  tourDone = true;
  if (typeof chrome === "undefined" || !chrome.storage?.local) return;
  chrome.storage.local.set({ [TOUR_DONE_KEY]: true });
}

// The walkthrough opens itself once: on the first visit after the install. The
// install handler writes false for that case; an unset flag plus an empty library
// is the same situation (nothing imported yet, so nothing to lose by watching it).
// An unset flag is otherwise left alone, so a browser that upgrades with a library
// already in place never sees it.
async function maybeStartTour() {
  if (autoTourChecked) return;
  autoTourChecked = true;
  if (tourDone !== true) {
    const stored = await readTourDone();
    if (tourDone !== true) tourDone = stored;
  }
  const firstVisit = tourDone === false || (tourDone === null && needsFirstFetch());
  if (!firstVisit) return;
  if (!needsFirstFetch() || state.sync?.status === "running") return;
  if (!window.RemindInTour?.start) return;
  // One short beat after the first render lets the sticky header and webfonts
  // settle, so the spotlight measures the final layout instead of a jumping one.
  window.setTimeout(() => {
    if (!needsFirstFetch() || state.sync?.status === "running") return;
    const started = window.RemindInTour.start({
      postCount: state.posts.length,
      firstFetchPending: true,
      onDone: markTourDone,
    });
    // The flag is stored as soon as the first-run tour appears, so someone who
    // closes the tab mid-tour comes back to a quiet dashboard instead of a second
    // interruption. The "?" button brings the walkthrough back on demand.
    if (started) markTourDone();
  }, 400);
}

// The disconnect line only appears when the extension holds a Google sign-in,
// so it shows up only after someone has used Add to calendar.
async function refreshAccount() {
  const panel = document.getElementById("account");
  try {
    const response = await chrome.runtime.sendMessage({ action: "calendarStatus" });
    panel.hidden = !response?.connected;
  } catch (error) {
    panel.hidden = true;
  }
}

async function disconnectCalendar() {
  const button = document.getElementById("disconnectBtn");
  // Two clicks on the same control, so a stray click does not revoke access.
  if (button.dataset.armed !== "yes") {
    button.dataset.armed = "yes";
    button.textContent = "Click again to disconnect";
    clearTimeout(disconnectTimer);
    disconnectTimer = setTimeout(resetDisconnectButton, 6000);
    return;
  }

  clearTimeout(disconnectTimer);
  button.disabled = true;
  button.textContent = "Disconnecting…";
  let response = null;
  try {
    response = await chrome.runtime.sendMessage({ action: "disconnectCalendar" });
  } catch (error) {
    response = { ok: false, error: "RemindIn could not be reached. Try again." };
  }
  button.disabled = false;
  resetDisconnectButton();
  document.getElementById("account").hidden = true;

  statusEl.classList.remove("error");
  if (!response?.ok) {
    statusEl.textContent = response?.error || "Could not disconnect Google Calendar.";
    statusEl.classList.add("error");
    return;
  }
  statusEl.textContent = response.revoked
    ? "Google Calendar disconnected. RemindIn will remind you in this browser instead."
    : "Google Calendar disconnected here. Your Google Account may still list RemindIn: remove it at myaccount.google.com/permissions.";
}

function resetDisconnectButton() {
  const button = document.getElementById("disconnectBtn");
  button.dataset.armed = "";
  button.textContent = "Disconnect";
}

async function downloadExcel() {
  const button = document.getElementById("exportBtn");
  button.disabled = true;
  const previous = button.textContent;
  button.textContent = "Preparing…";
  try {
    const posts = await RemindInDB.getAllPosts({ includeRemoved: true });
    if (!posts.length) {
      statusEl.classList.remove("error");
      statusEl.textContent = "No posts to download yet.";
      return;
    }
    const shelves = await RemindInDB.getShelves();
    const labels = new Map(shelves.map((shelf) => [shelf.id, shelf.name]));
    const rows = [
      [
        "Author",
        "Headline",
        "Post",
        "Hashtags",
        "Label",
        "Note",
        "Calendar event",
        "Deadline",
        "Reminder",
        "Link",
        "Saved",
        "Removed from LinkedIn saves",
      ],
    ];
    posts.forEach((post) => {
      rows.push([
        post.authorName || "",
        post.headline || "",
        post.text || "",
        (post.hashtags || []).map((tag) => `#${tag}`).join(" "),
        labels.get(post.shelfId) || "",
        post.shelfNote || "",
        post.eventLabel || "",
        post.deadlineAt ? RemindInDeadline.formatDay(post.deadlineAt) : "",
        post.remindAt ? RemindInDeadline.formatWhen(post.remindAt) : "",
        post.url || "",
        post.capturedAt ? new Date(post.capturedAt).toLocaleString() : "",
        post.removed ? "Yes" : "",
      ]);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const bytes = RemindInExcel.build(rows);
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `remindin-posts-${stamp}.xlsx`;
    link.click();
    URL.revokeObjectURL(url);
    statusEl.classList.remove("error");
    statusEl.textContent = `Downloaded ${posts.length} ${posts.length === 1 ? "post" : "posts"}.`;
  } catch (error) {
    statusEl.textContent = error.message || "Could not download the Excel file.";
    statusEl.classList.add("error");
  } finally {
    button.disabled = false;
    button.textContent = previous;
  }
}

function render() {
  updateFetchActions();
  renderStatus();
  renderStats();
  renderLibrary();
}

function updateFetchActions() {
  const fetched = Boolean(state.sync?.lastFullSync);
  const needsFirst = needsFirstFetch();
  syncBtn.classList.toggle("primary", fetched);
  setupBtn.classList.toggle("primary", !fetched);
  setupBtn.textContent = fetched ? "Scan entire list" : "Fetch all saved posts";

  // Until the backlog exists, Sync recent has nothing to compare against, so it
  // is disabled and pointed at the full fetch. The pulse marks that full fetch
  // as the next step even when the walkthrough was skipped.
  setupBtn.classList.toggle("needs-first-fetch", needsFirst);
  syncBtn.disabled = needsFirst;
  if (needsFirst) {
    syncBtn.setAttribute("aria-disabled", "true");
    syncBtn.dataset.tip = SYNC_TIP_GUARDED;
  } else {
    syncBtn.removeAttribute("aria-disabled");
    syncBtn.dataset.tip = SYNC_TIP;
  }

  // A finished full fetch is the other way onboarding ends, so record it even
  // if the walkthrough was never opened (or was dismissed early).
  if (fetched) markTourDone();
}

function renderStatus() {
  const sync = state.sync;
  statusEl.classList.remove("error");

  if (!sync) {
    statusEl.textContent = "";
    return;
  }

  if (sync.status === "running") {
    const label = sync.mode === "sync" ? "Syncing recent posts" : "Fetching saved posts";
    statusEl.textContent = `${label}… ${sync.lastRunCount || 0} captured in this run. Keep the LinkedIn tab open.`;
    return;
  }

  if (sync.status === "error" && sync.lastError) {
    statusEl.classList.add("error");
    statusEl.textContent = sync.lastError;
    return;
  }

  if (sync.syncSuggested) {
    statusEl.textContent = "";
    if (!showedSyncSuggestion) {
      showedSyncSuggestion = true;
      const message = state.sync?.lastFullSync
        ? "Saved posts may be out of date. Run Sync recent, or scan the entire list."
        : "Saved posts may be out of date. Run Sync recent or Fetch all saved posts.";
      showToast(message);
    }
    return;
  }
  showedSyncSuggestion = false;

  if (sync.lastFullSync) {
    statusEl.textContent = `Last full fetch ${formatTime(sync.lastFullSync)}.`;
    return;
  }

  statusEl.textContent = state.posts.length
    ? "Posts are stored in this browser."
    : "Fetch your saved posts to fill this library.";
}

function showToast(message) {
  let toast = document.getElementById("libraryToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "libraryToast";
    toast.setAttribute("role", "status");
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 5000);
}

function renderStats() {
  const posts = filteredPosts();
  const labeled = posts.filter((post) => post.shelfId).length;
  statsEl.replaceChildren(
    stat(String(posts.length), "Posts"),
    stat(String(state.shelves.length), "Labels"),
    stat(String(posts.length - labeled), "Unlabeled")
  );
}

function renderLibrary() {
  document.getElementById("newLabelBtn").hidden = state.view !== "label";
  libraryEl.replaceChildren();

  if (state.view === "all") {
    renderPostList(filteredPosts());
    return;
  }

  if (state.openLabelId !== null) {
    renderLabelPosts();
    return;
  }

  renderLabelList();
}

function renderLabelList() {
  const posts = filteredPosts();
  const unlabeled = posts.filter((post) => !post.shelfId);
  const labels = state.shelves
    .map((shelf) => ({
      shelf,
      posts: posts.filter((post) => post.shelfId === shelf.id),
    }))
    .filter(({ shelf, posts: items }) => {
      if (!state.query) return true;
      return items.length > 0 || shelf.name.toLowerCase().includes(state.query);
    });

  if (!state.posts.length && !state.shelves.length) {
    libraryEl.appendChild(
      emptyMessage(
        "No saved posts stored yet. Use Fetch all saved posts, then leave the LinkedIn tab open until the corner panel says the fetch is done.",
        { fetchCta: true }
      )
    );
    return;
  }

  const grid = document.createElement("div");
  grid.className = "label-grid";
  if (unlabeled.length || (!state.shelves.length && state.posts.length)) {
    grid.appendChild(labelCard({ id: "", name: "Unlabeled", description: "Posts that do not have a label yet." }, unlabeled.length, true));
  }
  labels.forEach(({ shelf, posts: items }) => grid.appendChild(labelCard(shelf, items.length, false)));
  libraryEl.appendChild(grid);

  if (!grid.childElementCount) {
    libraryEl.appendChild(emptyMessage("Nothing matches that search."));
  }
}

function labelCard(shelf, count, fixed) {
  const card = document.createElement("article");
  card.className = "label-card";
  const open = document.createElement("button");
  open.type = "button";
  open.className = "label-open";
  const name = document.createElement("strong");
  name.textContent = shelf.name;
  const meta = document.createElement("span");
  meta.textContent = `${count} post${count === 1 ? "" : "s"}`;
  open.append(name, meta);
  if (shelf.description) {
    const about = document.createElement("p");
    about.textContent = shelf.description;
    open.appendChild(about);
  }
  open.addEventListener("click", () => {
    state.openLabelId = shelf.id;
    render();
  });
  card.appendChild(open);
  if (!fixed) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "label-edit";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => openShelfEditor(shelf));
    card.appendChild(edit);
  }
  return card;
}

function renderLabelPosts() {
  const shelf =
    state.openLabelId === ""
      ? { id: "", name: "Unlabeled", description: "Posts that do not have a label yet." }
      : state.shelves.find((item) => item.id === state.openLabelId);
  if (!shelf) {
    state.openLabelId = null;
    renderLabelList();
    return;
  }

  const posts = filteredPosts().filter((post) => (post.shelfId || "") === shelf.id);
  const bar = document.createElement("div");
  bar.className = "label-bar";
  const back = document.createElement("button");
  back.type = "button";
  back.className = "label-back";
  back.textContent = "All labels";
  back.addEventListener("click", () => {
    state.openLabelId = null;
    render();
  });
  const heading = document.createElement("h2");
  heading.textContent = shelf.name;
  bar.append(back, heading);
  if (shelf.id) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "label-edit";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => openShelfEditor(shelf));
    bar.appendChild(edit);
  }
  libraryEl.appendChild(bar);
  if (shelf.description) {
    const about = document.createElement("p");
    about.className = "label-about";
    about.textContent = shelf.description;
    libraryEl.appendChild(about);
  }
  if (!posts.length) {
    libraryEl.appendChild(emptyMessage(state.query ? "Nothing matches that search." : "No posts with this label yet."));
    return;
  }
  libraryEl.appendChild(postGrid(posts));
}

function renderPostList(posts) {
  if (!posts.length) {
    libraryEl.appendChild(
      emptyMessage(
        state.posts.length
          ? "Nothing matches that search."
          : "No saved posts stored yet. Use Fetch all saved posts, then leave the LinkedIn tab open until the corner panel says the fetch is done.",
        { fetchCta: !state.posts.length }
      )
    );
    return;
  }
  libraryEl.appendChild(postGrid(posts));
}

function emptyMessage(text, { fetchCta = false } = {}) {
  const empty = document.createElement("div");
  empty.className = "empty";
  const line = document.createElement("p");
  line.textContent = text;
  empty.appendChild(line);
  // Someone who skipped the walkthrough still gets an obvious primary action
  // instead of a sentence pointing at a button in the header.
  if (fetchCta) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "primary empty-fetch";
    const running = state.sync?.status === "running";
    button.disabled = running;
    button.textContent = running ? "Fetching saved posts…" : "Fetch all saved posts";
    button.addEventListener("click", startFullFetch);
    empty.appendChild(button);
  }
  return empty;
}

let bookReturnFocus = null;
let openPostUrn = "";
let editingShelfId = "";
let shelfDeleteArmed = false;

function openBook(post, source) {
  bookReturnFocus = source;
  openPostUrn = post.urn;
  const dialog = document.getElementById("bookDialog");
  const panel = dialog.querySelector(".book-open");
  const label = state.shelves.find((item) => item.id === post.shelfId);
  document.getElementById("bookShelf").textContent = label?.name || "Unlabeled";
  document.getElementById("bookTitle").textContent = post.authorName || "Saved post";
  document.getElementById("bookHeadline").textContent = post.headline || "";
  document.getElementById("bookBody").textContent =
    post.text || "The post text was not captured. Open it on LinkedIn.";
  fillShelfSelect(post.shelfId || "");
  document.getElementById("bookNoteInput").value = post.shelfNote || "";
  fillBookDeadline(post);
  document.getElementById("bookNewShelfName").value = "";
  document.getElementById("bookNewShelfAbout").value = "";
  document.getElementById("bookNewShelfFields").hidden = true;
  const link = document.getElementById("bookLink");
  if (post.url) {
    link.hidden = false;
    link.href = post.url;
  } else {
    link.hidden = true;
  }

  const origin = source.getBoundingClientRect();
  const dx = origin.left + origin.width / 2 - window.innerWidth / 2;
  const dy = origin.top + origin.height / 2 - window.innerHeight / 2;
  panel.style.setProperty("--dx", `${dx}px`);
  panel.style.setProperty("--dy", `${dy}px`);
  dialog.hidden = false;
  panel.classList.add("is-opening");
  requestAnimationFrame(() => {
    requestAnimationFrame(() => panel.classList.remove("is-opening"));
  });
  document.getElementById("bookClose").focus();
}

function fillShelfSelect(selectedId) {
  const select = document.getElementById("bookShelfSelect");
  select.replaceChildren();
  const side = document.createElement("option");
  side.value = "";
  side.textContent = "Unlabeled";
  select.appendChild(side);
  state.shelves.forEach((shelf) => {
    const option = document.createElement("option");
    option.value = shelf.id;
    option.textContent = shelf.name;
    select.appendChild(option);
  });
  const created = document.createElement("option");
  created.value = "__new__";
  created.textContent = "New label…";
  select.appendChild(created);
  select.value = selectedId || "";
}

function fillBookDeadline(post) {
  clearBookDeadline = false;
  const closed = RemindInDeadline.isClosed(post);
  const hasDeadline = Boolean(post.deadlineKind || post.deadlineAt);
  const fields = document.getElementById("bookDeadlineFields");
  const reminded = document.getElementById("bookReminded");
  document.getElementById("bookDeadline").hidden = !hasDeadline && !closed;
  fields.hidden = closed || !hasDeadline;
  reminded.hidden = !closed;
  if (closed) {
    const line = RemindInDeadline.summary(post);
    reminded.textContent = line ? `Reminded · ${line}` : "Reminded";
    return;
  }
  document.getElementById("bookDeadlineSummary").textContent = RemindInDeadline.summary(post);
}

function bookDeadlinePayload(post) {
  if (RemindInDeadline.isClosed(post)) return undefined;
  return clearBookDeadline ? null : undefined;
}

async function saveBookFiling(event) {
  event.preventDefault();
  const post = state.posts.find((item) => item.urn === openPostUrn);
  if (!post) return;
  const choice = document.getElementById("bookShelfSelect").value;
  const note = document.getElementById("bookNoteInput").value.trim();
  const deadline = bookDeadlinePayload(post);
  const submit = event.target.querySelector("button[type='submit']");
  submit.disabled = true;
  try {
    const payload = { post, note };
    if (deadline !== undefined) payload.deadline = deadline;
    if (choice === "__new__") {
      const name = document.getElementById("bookNewShelfName").value.trim();
      if (!name) {
        document.getElementById("bookNewShelfName").focus();
        return;
      }
      payload.newShelf = {
        name,
        description: document.getElementById("bookNewShelfAbout").value.trim(),
      };
    } else {
      payload.shelfId = choice;
    }
    const result = await filePost(payload);
    closeBook();
    await refresh();
    const reminder = result.reminder;
    if (reminder?.channel === "browser") {
      statusEl.classList.remove("error");
      const when = reminder.remindAt ? RemindInDeadline.formatWhen(reminder.remindAt) : "";
      statusEl.textContent = when
        ? `Google Calendar was not connected, so RemindIn will remind you here for ${when}.`
        : "Google Calendar was not connected, so RemindIn will remind you here.";
    } else if (reminder?.calendar) {
      statusEl.classList.remove("error");
      const when = reminder.remindAt ? RemindInDeadline.formatWhen(reminder.remindAt) : "";
      statusEl.textContent = when
        ? `It's on your Google Calendar for ${when}.`
        : "It's on your Google Calendar.";
    }
  } catch (error) {
    statusEl.textContent = error.message || "Could not update this post.";
    statusEl.classList.add("error");
  } finally {
    submit.disabled = false;
  }
}

function filePost(payload) {
  if (!chrome?.runtime?.id) return RemindInDB.shelvePost(payload).then((shelf) => ({ ok: true, shelf }));
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ action: "shelvePost", ...payload }, (response) => {
      if (chrome.runtime.lastError || !response?.ok) {
        reject(new Error(response?.error || chrome.runtime.lastError?.message || "Could not update this post."));
        return;
      }
      resolve(response);
    });
  });
}

function openShelfEditor(shelf) {
  editingShelfId = shelf?.id || "";
  shelfDeleteArmed = false;
  document.getElementById("shelfDialogTitle").textContent = shelf ? "Edit label" : "New label";
  document.getElementById("shelfNameInput").value = shelf?.name || "";
  document.getElementById("shelfAboutInput").value = shelf?.description || "";
  document.getElementById("shelfDeleteBtn").hidden = !shelf;
  document.getElementById("shelfDeleteBtn").textContent = "Delete label";
  document.getElementById("shelfDeleteWarn").hidden = true;
  document.getElementById("shelfSaveBtn").textContent = shelf ? "Save changes" : "Create label";
  document.getElementById("shelfDialog").hidden = false;
  document.getElementById("shelfNameInput").focus();
}

function closeShelfEditor() {
  document.getElementById("shelfDialog").hidden = true;
  editingShelfId = "";
  shelfDeleteArmed = false;
}

async function saveShelfEditor(event) {
  event.preventDefault();
  const name = document.getElementById("shelfNameInput").value.trim();
  const description = document.getElementById("shelfAboutInput").value.trim();
  if (!name) return;
  if (editingShelfId) await RemindInDB.updateShelf(editingShelfId, { name, description });
  else await RemindInDB.createShelf({ name, description });
  closeShelfEditor();
  await refresh();
}

async function confirmDeleteShelf() {
  const button = document.getElementById("shelfDeleteBtn");
  if (!shelfDeleteArmed) {
    shelfDeleteArmed = true;
    document.getElementById("shelfDeleteWarn").hidden = false;
    button.textContent = "Confirm delete";
    return;
  }
  await RemindInDB.deleteShelf(editingShelfId);
  closeShelfEditor();
  await refresh();
}

function closeBook() {
  const dialog = document.getElementById("bookDialog");
  const panel = dialog.querySelector(".book-open");
  panel.classList.add("is-opening");
  window.setTimeout(() => {
    dialog.hidden = true;
    panel.classList.remove("is-opening");
    bookReturnFocus?.focus();
  }, 220);
}

function filteredPosts() {
  const posts = state.posts.filter((post) => !post.reminderOnly);
  if (!state.query) return sortBySaved(posts);
  return sortBySaved(
    posts.filter((post) => {
      const haystack = [post.authorName, post.headline, post.text, ...(post.hashtags || [])]
        .join(" ")
        .toLowerCase();
      return haystack.includes(state.query);
    })
  );
}

// savedAt is the order of the LinkedIn saved list, taken when the post was first
// seen. Nothing is mutated on state.posts: sort works on the filtered copy.
function savedStamp(post) {
  return post.savedAt || post.capturedAt || 0;
}

function sortBySaved(posts) {
  const direction = state.sort === "oldest" ? 1 : -1;
  return posts.sort((a, b) => direction * (savedStamp(a) - savedStamp(b)));
}

function postGrid(posts) {
  const grid = document.createElement("div");
  grid.className = "posts";
  posts.forEach((post) => grid.appendChild(postCard(post)));
  return grid;
}

function postCard(post) {
  const card = document.createElement("article");
  card.className = post.removed ? "post removed" : "post";

  const title = document.createElement("h3");
  title.textContent = post.authorName || "Unknown author";

  const headline = document.createElement("div");
  headline.className = "headline";
  headline.textContent = post.headline || "";

  const body = document.createElement("p");
  body.textContent = post.text || "Text was not captured. Open the post on LinkedIn, or run Fetch all again.";

  card.append(title, headline, body);
  card.tabIndex = 0;
  card.addEventListener("click", (event) => {
    if (event.target.closest("a")) return;
    openBook(post, card);
  });
  card.addEventListener("keydown", (event) => {
    if (event.target !== card) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openBook(post, card);
  });

  if (post.hashtags?.length) {
    const tags = document.createElement("div");
    tags.className = "tags";
    post.hashtags.forEach((tag) => {
      const chip = document.createElement("span");
      chip.className = "tag";
      chip.textContent = `#${tag}`;
      tags.appendChild(chip);
    });
    card.appendChild(tags);
  }

  const foot = document.createElement("div");
  foot.className = "post-foot";

  if (post.deadlineKind || post.deadlineAt) {
    const meta = document.createElement("div");
    meta.className = "meta";
    const line = RemindInDeadline.summary(post);
    meta.textContent = RemindInDeadline.isClosed(post) ? `Reminded · ${line}` : line;
    foot.appendChild(meta);
  }

  if (post.removed) {
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = "No longer in saved posts";
    foot.appendChild(meta);
  }

  if (post.url) {
    const link = document.createElement("a");
    link.href = post.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open on LinkedIn";
    foot.appendChild(link);
  }

  if (foot.childElementCount) card.appendChild(foot);

  return card;
}

function stat(value, label) {
  const node = document.createElement("div");
  node.className = "stat";
  const strong = document.createElement("strong");
  strong.textContent = value;
  const span = document.createElement("span");
  span.textContent = label;
  node.append(strong, span);
  return node;
}

function formatTime(timestamp) {
  return new Date(timestamp).toLocaleString();
}
