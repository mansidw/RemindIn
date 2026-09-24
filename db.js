// IndexedDB lives on the extension origin. The content script must not
// write here directly: its storage APIs belong to linkedin.com.

const SAVEKARO_DB_NAME = "savekaro";
const SAVEKARO_DB_VERSION = 2;

const SaveKaroDB = (() => {
  let dbPromise = null;

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(SAVEKARO_DB_NAME, SAVEKARO_DB_VERSION);

        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains("posts")) {
            const posts = db.createObjectStore("posts", { keyPath: "urn" });
            posts.createIndex("capturedAt", "capturedAt");
          }
          if (!db.objectStoreNames.contains("syncState")) {
            db.createObjectStore("syncState", { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains("shelves")) {
            db.createObjectStore("shelves", { keyPath: "id" });
          }
        };

        request.onsuccess = () => {
          const db = request.result;
          db.onclose = () => {
            dbPromise = null;
          };
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          resolve(db);
        };

        request.onerror = () => {
          dbPromise = null;
          reject(request.error);
        };
      });
    }
    return dbPromise;
  }

  function requestToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function transactionDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  }

  function emptySyncState() {
    return {
      id: "current",
      status: "idle",
      mode: null,
      lastFullSync: null,
      lastDeltaSync: null,
      lastError: null,
      lastRunCount: 0,
      removedCount: 0,
      syncSuggested: false,
      legacyMigrated: false,
    };
  }

  function cleanText(value) {
    if (typeof value !== "string") return "";
    return value
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/[ \t]{2,}/g, " ")
      .trim();
  }

  function mergePost(existing, incoming) {
    const text = cleanText(incoming.text);
    const existingText = existing?.text || "";
    const hashtags =
      Array.isArray(incoming.hashtags) && incoming.hashtags.length
        ? incoming.hashtags
        : existing?.hashtags || [];

    return {
      urn: incoming.urn,
      url: incoming.url || existing?.url || "",
      authorName: cleanText(incoming.authorName) || existing?.authorName || "",
      authorProfileUrl: incoming.authorProfileUrl || existing?.authorProfileUrl || "",
      headline: cleanText(incoming.headline) || existing?.headline || "",
      text: text.length >= existingText.length ? text : existingText,
      hashtags,
      capturedAt: incoming.capturedAt || Date.now(),
      source:
        incoming.source && incoming.source !== "legacy"
          ? incoming.source
          : existing?.source || incoming.source || "setup",
      removed: false,
      shelfId: Object.prototype.hasOwnProperty.call(incoming, "shelfId")
        ? incoming.shelfId || ""
        : existing?.shelfId || "",
      shelfNote: Object.prototype.hasOwnProperty.call(incoming, "shelfNote")
        ? cleanText(incoming.shelfNote)
        : existing?.shelfNote || "",
      shelvedAt: Object.prototype.hasOwnProperty.call(incoming, "shelfId")
        ? Date.now()
        : existing?.shelvedAt || null,
    };
  }

  async function getAllPosts({ includeRemoved = false } = {}) {
    const db = await openDb();
    const posts = await requestToPromise(
      db.transaction("posts", "readonly").objectStore("posts").getAll()
    );
    const visible = includeRemoved ? posts : posts.filter((post) => !post.removed);
    visible.sort((a, b) => (b.capturedAt || 0) - (a.capturedAt || 0));
    return visible;
  }

  async function upsertPosts(posts, source) {
    const list = (posts || []).filter(
      (post) => post && typeof post.urn === "string" && post.urn.startsWith("urn:li:activity")
    );
    if (!list.length) return 0;

    const db = await openDb();
    const existing = await requestToPromise(
      db.transaction("posts", "readonly").objectStore("posts").getAll()
    );

    const byUrn = new Map(existing.map((post) => [post.urn, post]));
    const writeTx = db.transaction("posts", "readwrite");
    const store = writeTx.objectStore("posts");

    for (const incoming of list) {
      store.put(
        mergePost(byUrn.get(incoming.urn), {
          ...incoming,
          source: source || incoming.source,
        })
      );
    }

    await transactionDone(writeTx);
    return list.length;
  }

  async function markMissingRemoved(seenUrns) {
    const seen = new Set(seenUrns || []);
    if (!seen.size) {
      return { removed: 0, skipped: true };
    }

    const db = await openDb();
    const existing = await requestToPromise(
      db.transaction("posts", "readonly").objectStore("posts").getAll()
    );

    const updates = [];
    let removed = 0;
    for (const post of existing) {
      const shouldRemove = !seen.has(post.urn);
      if (Boolean(post.removed) !== shouldRemove) {
        updates.push({ ...post, removed: shouldRemove });
        if (shouldRemove) removed += 1;
      }
    }

    if (updates.length) {
      const writeTx = db.transaction("posts", "readwrite");
      const store = writeTx.objectStore("posts");
      updates.forEach((post) => store.put(post));
      await transactionDone(writeTx);
    }

    return { removed, skipped: false };
  }

  async function getSyncState() {
    const db = await openDb();
    const row = await requestToPromise(
      db.transaction("syncState", "readonly").objectStore("syncState").get("current")
    );
    return { ...emptySyncState(), ...(row || {}) };
  }

  async function setSyncState(patch) {
    const next = { ...(await getSyncState()), id: "current" };
    Object.entries(patch || {}).forEach(([key, value]) => {
      if (value !== undefined) next[key] = value;
    });
    const db = await openDb();
    const tx = db.transaction("syncState", "readwrite");
    tx.objectStore("syncState").put(next);
    await transactionDone(tx);
    return next;
  }

  async function getShelves() {
    const db = await openDb();
    const shelves = await requestToPromise(
      db.transaction("shelves", "readonly").objectStore("shelves").getAll()
    );
    shelves.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    return shelves;
  }

  async function createShelf({ name, description, hue }) {
    const shelfName = cleanText(name).replace(/\s+/g, " ");
    if (!shelfName) throw new Error("Shelf name is required");
    const shelf = {
      id: crypto.randomUUID(),
      name: shelfName,
      description: cleanText(description || "").replace(/\s+/g, " "),
      hue: Number.isFinite(hue) ? hue : Math.floor(Math.random() * 360),
      createdAt: Date.now(),
    };
    const db = await openDb();
    const tx = db.transaction("shelves", "readwrite");
    tx.objectStore("shelves").put(shelf);
    await transactionDone(tx);
    return shelf;
  }

  async function updateShelf(id, { name, description }) {
    const shelf = (await getShelves()).find((item) => item.id === id);
    if (!shelf) throw new Error("Shelf not found");
    const next = {
      ...shelf,
      name: cleanText(name).replace(/\s+/g, " ") || shelf.name,
      description: cleanText(description || "").replace(/\s+/g, " "),
    };
    const db = await openDb();
    const tx = db.transaction("shelves", "readwrite");
    tx.objectStore("shelves").put(next);
    await transactionDone(tx);
    return next;
  }

  async function deleteShelf(id) {
    const posts = await getAllPosts({ includeRemoved: true });
    const released = posts
      .filter((post) => post.shelfId === id)
      .map((post) => ({ ...post, shelfId: "" }));
    if (released.length) await upsertPosts(released);

    const db = await openDb();
    const tx = db.transaction("shelves", "readwrite");
    tx.objectStore("shelves").delete(id);
    await transactionDone(tx);
  }

  async function shelvePost({ post, shelfId, newShelf, note }) {
    if (!newShelf && !shelfId) {
      await upsertPosts(
        [{ ...post, shelfId: "", shelfNote: note || "" }],
        post?.source || "save"
      );
      return null;
    }
    const shelf = newShelf
      ? await createShelf(newShelf)
      : (await getShelves()).find((item) => item.id === shelfId);
    if (!shelf) throw new Error("Choose a shelf or create one");
    await upsertPosts(
      [
        {
          ...post,
          shelfId: shelf.id,
          shelfNote: note || "",
        },
      ],
      post?.source || "save"
    );
    return shelf;
  }

  return {
    openDb,
    getAllPosts,
    upsertPosts,
    markMissingRemoved,
    getSyncState,
    setSyncState,
    getShelves,
    createShelf,
    updateShelf,
    deleteShelf,
    shelvePost,
  };
})();
