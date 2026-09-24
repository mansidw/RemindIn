const state = {
  posts: [],
  shelves: [],
  sync: null,
  view: "hashtag",
  layout: "posts",
  query: "",
  showRemoved: false,
};

const libraryEl = document.getElementById("library");
const statsEl = document.getElementById("stats");
const statusEl = document.getElementById("status");

document.getElementById("setupBtn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ action: "startScrape", mode: "setup" });
});

document.getElementById("syncBtn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ action: "startScrape", mode: "sync" });
});

document.getElementById("search").addEventListener("input", (event) => {
  state.query = event.target.value.trim().toLowerCase();
  render();
});

document.getElementById("showRemoved").addEventListener("change", (event) => {
  state.showRemoved = event.target.checked;
  refresh();
});

document.getElementById("newShelfBtn").addEventListener("click", () => openShelfEditor(null));
document.getElementById("shelfDialogClose").addEventListener("click", closeShelfEditor);
document.getElementById("shelfDialogBackdrop").addEventListener("click", closeShelfEditor);
document.getElementById("shelfForm").addEventListener("submit", saveShelfEditor);
document.getElementById("shelfDeleteBtn").addEventListener("click", confirmDeleteShelf);
document.getElementById("bookFiling").addEventListener("submit", saveBookFiling);
document.getElementById("bookShelfSelect").addEventListener("change", () => {
  document.getElementById("bookNewShelfFields").hidden =
    document.getElementById("bookShelfSelect").value !== "__new__";
});

document.getElementById("layoutToggle").addEventListener("click", () => {
  const shelvesOn = state.layout !== "shelves";
  state.layout = shelvesOn ? "shelves" : "posts";
  document.body.classList.toggle("layout-shelves", shelvesOn);
  document.getElementById("layoutToggle").setAttribute("aria-checked", shelvesOn ? "true" : "false");
  document.getElementById("layoutPostsLabel").classList.toggle("is-current", !shelvesOn);
  document.getElementById("layoutShelvesLabel").classList.toggle("is-current", shelvesOn);
  render();
});

document.querySelectorAll(".views button").forEach((button) => {
  button.addEventListener("click", () => {
    state.view = button.dataset.view;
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
    if (request.action === "libraryUpdated") refresh();
  });
}

refresh();

async function refresh() {
  state.posts = await SaveKaroDB.getAllPosts({ includeRemoved: state.showRemoved });
  state.shelves = await SaveKaroDB.getShelves();
  state.sync = await SaveKaroDB.getSyncState();
  render();
}

function render() {
  renderStatus();
  renderStats();
  renderLibrary();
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
    statusEl.textContent = "Saved posts may be out of date. Run Sync recent or Fetch all.";
    return;
  }

  if (sync.lastFullSync) {
    statusEl.textContent = `Last full fetch ${formatTime(sync.lastFullSync)}.`;
    return;
  }

  statusEl.textContent = state.posts.length
    ? "Posts are stored in this browser."
    : "Fetch your saved posts to fill this library.";
}

function renderStats() {
  if (state.layout === "shelves") {
    const shelved = filteredPosts().filter((post) => post.shelfId);
    const unfiled = state.posts.filter((post) => !post.removed && !post.shelfId).length;
    statsEl.replaceChildren(
      stat(String(state.shelves.length), "Shelves"),
      stat(String(shelved.length), "On shelves"),
      stat(String(unfiled), "Not filed")
    );
    return;
  }

  const posts = filteredPosts();
  const authors = new Set(posts.map((post) => post.authorName).filter(Boolean));
  const tags = new Set(posts.flatMap((post) => post.hashtags || []));
  statsEl.replaceChildren(
    stat(String(posts.length), "Posts"),
    stat(String(authors.size), "Authors"),
    stat(String(tags.size), "Hashtags")
  );
}

function renderLibrary() {
  if (state.layout === "shelves") {
    renderShelves();
    return;
  }

  const posts = filteredPosts();
  libraryEl.replaceChildren();

  if (!posts.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.posts.length
      ? "Nothing matches that search."
      : "No saved posts stored yet. Use Fetch all saved posts, then leave the LinkedIn tab open until the corner panel says the fetch is done.";
    libraryEl.appendChild(empty);
    return;
  }

  if (state.view === "all") {
    const group = document.createElement("section");
    group.className = "group";
    group.appendChild(postGrid(posts));
    libraryEl.appendChild(group);
    return;
  }

  const groups =
    state.view === "author"
      ? groupPosts(posts, (post) => [post.authorName || "Unknown author"])
      : groupPosts(posts, (post) =>
          post.hashtags && post.hashtags.length ? post.hashtags.map((tag) => `#${tag}`) : ["Untagged"]
        );

  groups.forEach(([label, items]) => {
    const section = document.createElement("section");
    section.className = "group";
    const heading = document.createElement("h2");
    heading.textContent = `${label} · ${items.length}`;
    section.append(heading, postGrid(items));
    libraryEl.appendChild(section);
  });
}

const SIDE_TABLE = {
  id: "",
  name: "The Side Table",
  description: "Not on a shelf yet. Open a book to put it away.",
  hue: 28,
  fixed: true,
};

function renderShelves() {
  libraryEl.replaceChildren();
  if (!state.posts.length && !state.shelves.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent =
      "No saved posts yet. Fetch them, then switch to Shelves. Anything you have not filed waits on The Side Table.";
    libraryEl.appendChild(empty);
    return;
  }

  const posts = filteredPosts();
  const sections = [SIDE_TABLE, ...state.shelves];

  sections.forEach((shelf) => {
    const books = posts.filter((post) => (post.shelfId || "") === shelf.id);
    const query = state.query;
    const nameHit = shelf.name.toLowerCase().includes(query);
    if (query && !books.length && !nameHit) return;
    if (!query && shelf.fixed && !books.length && state.shelves.length) return;

    libraryEl.appendChild(shelfUnit(shelf, books));
  });

  if (!libraryEl.childElementCount) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.posts.length
      ? "Nothing on your shelves matches that search."
      : "No saved posts yet. Fetch them, then switch to Shelves. Anything you have not filed waits on The Side Table.";
    libraryEl.appendChild(empty);
  }
}

function shelfUnit(shelf, books) {
  const unit = document.createElement("section");
  unit.className = shelf.fixed ? "shelf-unit is-side" : "shelf-unit";

  const plate = document.createElement("div");
  plate.className = "shelf-plate";
  const heading = document.createElement("div");
  heading.className = "shelf-heading";
  const name = document.createElement("h2");
  name.textContent = shelf.name;
  heading.appendChild(name);
  if (!shelf.fixed) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "shelf-edit";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => openShelfEditor(shelf));
    heading.appendChild(edit);
  }
  plate.appendChild(heading);
  if (shelf.description) {
    const about = document.createElement("p");
    about.textContent = shelf.description;
    plate.appendChild(about);
  }

  const row = document.createElement("div");
  row.className = "shelf-books";
  if (!books.length) {
    const vacant = document.createElement("p");
    vacant.className = "shelf-empty";
    vacant.textContent = shelf.fixed ? "The side table is clear." : "Nothing on this shelf yet.";
    row.appendChild(vacant);
  } else {
    books.forEach((post, index) => row.appendChild(bookButton(post, shelf, index)));
  }

  const ledge = document.createElement("div");
  ledge.className = "shelf-ledge";
  unit.append(plate, row, ledge);
  return unit;
}

function bookButton(post, shelf, index) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "book";
  const height = 132 + ((hash(post.urn) + index) % 56);
  const hue = (Number(shelf.hue) || 210) + ((hash(post.urn) % 36) - 18);
  button.style.setProperty("--spine", `hsl(${hue} 46% ${34 + (hash(post.urn) % 16)}%)`);
  button.style.height = `${height}px`;
  button.title = post.authorName || "Saved post";

  const spine = document.createElement("span");
  spine.textContent = spineLabel(post);
  button.appendChild(spine);
  button.addEventListener("click", () => openBook(post, shelf, button));
  return button;
}

function spineLabel(post) {
  const source = (post.authorName || post.text || "Saved").replace(/\s+/g, " ").trim();
  const first = source.split(" ")[0];
  return first.slice(0, 14);
}

function hash(value) {
  return Array.from(value || "").reduce((sum, char) => sum + char.charCodeAt(0), 0);
}

let bookReturnFocus = null;
let openPostUrn = "";
let editingShelfId = "";
let shelfDeleteArmed = false;

function openBook(post, shelf, source) {
  bookReturnFocus = source;
  openPostUrn = post.urn;
  const dialog = document.getElementById("bookDialog");
  const panel = dialog.querySelector(".book-open");
  document.getElementById("bookShelf").textContent = shelf?.name || SIDE_TABLE.name;
  document.getElementById("bookTitle").textContent = post.authorName || "Saved post";
  document.getElementById("bookHeadline").textContent = post.headline || "";
  document.getElementById("bookBody").textContent =
    post.text || "The post text was not captured. Open it on LinkedIn.";
  fillShelfSelect(post.shelfId || "");
  document.getElementById("bookNoteInput").value = post.shelfNote || "";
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
  side.textContent = "The Side Table";
  select.appendChild(side);
  state.shelves.forEach((shelf) => {
    const option = document.createElement("option");
    option.value = shelf.id;
    option.textContent = shelf.name;
    select.appendChild(option);
  });
  const created = document.createElement("option");
  created.value = "__new__";
  created.textContent = "New shelf…";
  select.appendChild(created);
  select.value = selectedId || "";
}

async function saveBookFiling(event) {
  event.preventDefault();
  const post = state.posts.find((item) => item.urn === openPostUrn);
  if (!post) return;
  const choice = document.getElementById("bookShelfSelect").value;
  const note = document.getElementById("bookNoteInput").value.trim();
  const submit = event.target.querySelector("button[type='submit']");
  submit.disabled = true;
  try {
    if (choice === "__new__") {
      const name = document.getElementById("bookNewShelfName").value.trim();
      if (!name) {
        document.getElementById("bookNewShelfName").focus();
        return;
      }
      await SaveKaroDB.shelvePost({
        post,
        newShelf: {
          name,
          description: document.getElementById("bookNewShelfAbout").value.trim(),
        },
        note,
      });
    } else {
      await SaveKaroDB.shelvePost({ post, shelfId: choice, note });
    }
    closeBook();
    await refresh();
  } catch (error) {
    statusEl.textContent = error.message || "Could not update this post.";
    statusEl.classList.add("error");
  } finally {
    submit.disabled = false;
  }
}

function openShelfEditor(shelf) {
  editingShelfId = shelf?.id || "";
  shelfDeleteArmed = false;
  document.getElementById("shelfDialogTitle").textContent = shelf ? "Edit shelf" : "New shelf";
  document.getElementById("shelfNameInput").value = shelf?.name || "";
  document.getElementById("shelfAboutInput").value = shelf?.description || "";
  document.getElementById("shelfDeleteBtn").hidden = !shelf;
  document.getElementById("shelfDeleteBtn").textContent = "Delete shelf";
  document.getElementById("shelfDeleteWarn").hidden = true;
  document.getElementById("shelfSaveBtn").textContent = shelf ? "Save changes" : "Create shelf";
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
  if (editingShelfId) await SaveKaroDB.updateShelf(editingShelfId, { name, description });
  else await SaveKaroDB.createShelf({ name, description });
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
  await SaveKaroDB.deleteShelf(editingShelfId);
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
  if (!state.query) return state.posts;
  return state.posts.filter((post) => {
    const haystack = [post.authorName, post.headline, post.text, ...(post.hashtags || [])]
      .join(" ")
      .toLowerCase();
    return haystack.includes(state.query);
  });
}

function groupPosts(posts, keyFn) {
  const map = new Map();
  posts.forEach((post) => {
    keyFn(post).forEach((key) => {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(post);
    });
  });
  return Array.from(map.entries()).sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])
  );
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
  body.addEventListener("click", () => body.classList.toggle("expanded"));

  card.append(title, headline, body);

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

  if (post.removed) {
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = "No longer in saved posts";
    card.appendChild(meta);
  }

  if (post.url) {
    const link = document.createElement("a");
    link.href = post.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open on LinkedIn";
    card.appendChild(link);
  }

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
