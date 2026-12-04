// IndexedDB lives on the extension origin. The content script must not
// write here directly: its storage APIs belong to linkedin.com.

const REMINDIN_DB_NAME = "remindin";
const REMINDIN_DB_VERSION = 2;

// The library lived under these names before the 1.4.0 rename ("savekaro" was
// the first release, "savedin" is 1.3.0 and earlier). They are frozen strings:
// renaming one here would make an upgrade look like data loss. Oldest first, so
// the newest previous library wins when two of them exist.
const PREVIOUS_DB_NAMES = ["savekaro", "savedin"];

const RemindInDB = (() => {
  let dbPromise = null;

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(REMINDIN_DB_NAME, REMINDIN_DB_VERSION);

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
          copyPreviousLibrary(db).then(() => resolve(db)).catch(() => resolve(db));
        };

        request.onerror = () => {
          dbPromise = null;
          reject(request.error);
        };
      });
    }
    return dbPromise;
  }

  function copyPreviousLibrary(db) {
    return requestToPromise(db.transaction("posts", "readonly").objectStore("posts").count())
      .then((count) => (count ? null : copyFromPreviousDatabases(db)))
      .then(() => undefined);
  }

  async function copyFromPreviousDatabases(db) {
    const existing = await existingDatabaseNames();
    for (const name of PREVIOUS_DB_NAMES) {
      if (existing && !existing.includes(name)) continue;
      const previous = await openPreviousDatabase(name);
      if (!previous) continue;
      try {
        for (const storeName of ["posts", "shelves", "syncState"]) {
          if (!previous.objectStoreNames.contains(storeName)) continue;
          const rows = await requestToPromise(previous.transaction(storeName, "readonly").objectStore(storeName).getAll());
          if (!rows.length) continue;
          const tx = db.transaction(storeName, "readwrite");
          rows.forEach((row) => tx.objectStore(storeName).put(row));
          await transactionDone(tx);
        }
      } finally {
        previous.close();
      }
    }
  }

  // indexedDB.databases() is the cheap way to skip names that were never used;
  // without it every upgrade would create empty leftover databases.
  function existingDatabaseNames() {
    if (typeof indexedDB.databases !== "function") return Promise.resolve(null);
    return indexedDB
      .databases()
      .then((list) => list.map((entry) => entry.name))
      .catch(() => null);
  }

  function openPreviousDatabase(name) {
    return new Promise((resolve) => {
      let request;
      try {
        request = indexedDB.open(name);
      } catch {
        resolve(null);
        return;
      }
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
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
      // Both stamps are "first seen wins": a later pass must not move a post to
      // the top of the library just because it saw it again.
      capturedAt: existing?.capturedAt || incoming.capturedAt || Date.now(),
      // LinkedIn does not print when a post was saved, so content.js derives this
      // from the order of the saved list. Posts stored before that existed, and
      // posts saved through the LinkedIn panel, fall back to their capture time.
      savedAt: existing?.savedAt || incoming.savedAt || incoming.capturedAt || Date.now(),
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
      reminderOnly: reminderOnlyValue(existing, incoming),
      localOnly: incoming.localOnly === false ? false : incoming.localOnly === true || Boolean(existing?.localOnly),
      ...deadlineFields(existing, incoming),
    };
  }

  function reminderOnlyValue(existing, incoming) {
    if (incoming.reminderOnly === false) return false;
    if (incoming.shelfId) return false;
    if (incoming.reminderOnly === true) {
      const alreadySaved =
        existing &&
        !existing.reminderOnly &&
        (existing.shelfId || existing.shelvedAt || existing.source === "setup" || existing.source === "sync");
      return !alreadySaved;
    }
    return Boolean(existing?.reminderOnly);
  }

  function deadlineFields(existing, incoming) {
    const times = ["deadlineAt", "remindAt", "reminderSentAt"];
    const text = ["deadlineKind", "eventLabel", "calendarEventId", "calendarEventUrl"];
    const fields = {};
    times.forEach((key) => {
      fields[key] = Object.prototype.hasOwnProperty.call(incoming, key)
        ? incoming[key] || null
        : existing?.[key] || null;
    });
    text.forEach((key) => {
      fields[key] = Object.prototype.hasOwnProperty.call(incoming, key)
        ? incoming[key] || ""
        : existing?.[key] || "";
    });
    return fields;
  }

  async function getPost(urn) {
    const db = await openDb();
    return requestToPromise(db.transaction("posts", "readonly").objectStore("posts").get(urn));
  }

  async function patchPost(urn, patch) {
    const existing = await getPost(urn);
    if (!existing) return null;
    const next = { ...existing, ...patch };
    const db = await openDb();
    const tx = db.transaction("posts", "readwrite");
    tx.objectStore("posts").put(next);
    await transactionDone(tx);
    return next;
  }

  // The library is stored as one flat list and sorted here, so both the service
  // worker and the dashboard read it newest-saved-first.
  function savedStamp(post) {
    return post.savedAt || post.capturedAt || 0;
  }

  async function getAllPosts({ includeRemoved = false } = {}) {
    const db = await openDb();
    const posts = await requestToPromise(
      db.transaction("posts", "readonly").objectStore("posts").getAll()
    );
    const visible = includeRemoved ? posts : posts.filter((post) => !post.removed);
    visible.sort((a, b) => savedStamp(b) - savedStamp(a));
    return visible;
  }

  async function upsertPosts(posts, source) {
    const list = (posts || []).filter(
      (post) =>
      post &&
      typeof post.urn === "string" &&
      /^urn:li:(?:activity|ugcPost|share|groupPost):\d+$/.test(post.urn)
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
      if (post.reminderOnly || post.localOnly) continue;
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

  async function ensureShelf(name, description) {
    const shelfName = cleanText(name).replace(/\s+/g, " ");
    const existing = (await getShelves()).find((shelf) => shelf.name.toLowerCase() === shelfName.toLowerCase());
    if (existing) return existing;
    return createShelf({ name: shelfName, description, hue: 35 });
  }

  async function createShelf({ name, description, hue }) {
    const shelfName = cleanText(name).replace(/\s+/g, " ");
    if (!shelfName) throw new Error("Label name is required");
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
    if (!shelf) throw new Error("Label not found");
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

  async function shelvePost({ post, shelfId, newShelf, note, deadline }) {
    const saved = await getPost(post?.urn);
    const extra = Object.prototype.hasOwnProperty.call(arguments[0] || {}, "deadline")
      ? deadlinePatch(deadline, saved)
      : {};
    if (!newShelf && !shelfId) {
      await upsertPosts(
        [{ ...post, shelfId: "", shelfNote: note || "", reminderOnly: false, ...extra }],
        post?.source || "save"
      );
      return null;
    }
    const shelf = newShelf
      ? await createShelf(newShelf)
      : (await getShelves()).find((item) => item.id === shelfId);
    if (!shelf) throw new Error("Choose a label or create one");
    await upsertPosts(
      [
        {
          ...post,
          shelfId: shelf.id,
          shelfNote: note || "",
          reminderOnly: false,
          ...extra,
        },
      ],
      post?.source || "save"
    );
    return shelf;
  }

  function deadlinePatch(deadline, saved) {
    if (saved?.reminderSentAt) {
      return {
        deadlineAt: saved.deadlineAt || null,
        remindAt: null,
        reminderSentAt: saved.reminderSentAt,
        deadlineKind: saved.deadlineKind || "",
        eventLabel: saved.eventLabel || "",
        calendarEventId: saved.calendarEventId || "",
        calendarEventUrl: saved.calendarEventUrl || "",
      };
    }
    if (!deadline) {
      return {
        deadlineAt: null,
        remindAt: null,
        reminderSentAt: null,
        deadlineKind: "",
        eventLabel: "",
        calendarEventId: saved?.calendarEventId || "",
        calendarEventUrl: saved?.calendarEventUrl || "",
      };
    }
    return {
      deadlineAt: deadline.deadlineAt || null,
      remindAt: saved?.remindAt && saved.remindAt > Date.now() ? saved.remindAt : null,
      reminderSentAt: null,
      deadlineKind: deadline.kind || "",
      eventLabel: deadline.label || "",
      calendarEventId: saved?.calendarEventId || "",
      calendarEventUrl: saved?.calendarEventUrl || "",
    };
  }

  return {
    openDb,
    getAllPosts,
    getPost,
    patchPost,
    upsertPosts,
    markMissingRemoved,
    getSyncState,
    setSyncState,
    getShelves,
    ensureShelf,
    createShelf,
    updateShelf,
    deleteShelf,
    shelvePost,
  };
})();
