if (!window.__saveKaroShelfListener) {
  window.__saveKaroShelfListener = true;
  document.addEventListener("click", onPossibleSave, true);
}

let promptOpen = false;
let lastPromptAt = 0;
let pendingCard = null;

document.addEventListener(
  "pointerdown",
  (event) => {
    const trigger = event.target.closest?.("button, [role='button']");
    const card = trigger && findPostCard(trigger);
    if (card) pendingCard = card;
  },
  true
);

function onPossibleSave(event) {
  if (promptOpen) return;
  if (event.target.closest?.("#savekaro-shelf-root")) return;
  const control = event.target.closest?.(
    "button, [role='menuitem'], [role='button'], .artdeco-dropdown__item"
  );
  if (!control || !isSaveControl(control)) return;
  if (Date.now() - lastPromptAt < 800) return;

  const card = findPostCard(control) || pendingCard;
  const post = card ? readPostCard(card) : null;
  if (!post?.urn) {
    showShelfToast("SaveKaro could not read this post.");
    return;
  }

  lastPromptAt = Date.now();
  window.setTimeout(() => openShelfPrompt(post), 50);
}

function isSaveControl(control) {
  const aria = control.getAttribute("aria-label") || "";
  const text = (control.innerText || "").split("\n")[0] || "";
  const label = `${aria} ${text}`.replace(/\s+/g, " ").trim().toLowerCase();
  if (!label || /unsave|saved|draft/.test(label)) return false;
  return /^(save|save post|save this post|save item|save in your posts)$/.test(label);
}

function findPostCard(node) {
  return node.closest(
    "[data-urn*='urn:li:activity'], [data-chameleon-result-urn], .feed-shared-update-v2, .occludable-update, .entity-result"
  );
}

function readPostCard(card) {
  const urn = urnFrom(card);
  if (!urn) return null;
  const authorNode = card.querySelector(
    ".update-components-actor__name span[aria-hidden='true'], .update-components-actor__title span[aria-hidden='true'], .feed-shared-actor__name, .entity-result__content-actor a span[aria-hidden='true']"
  );
  const headlineNode = card.querySelector(
    ".update-components-actor__description, .feed-shared-actor__description, .entity-result__content-actor .t-14.t-black.t-normal"
  );
  const textNode = card.querySelector(
    ".update-components-text, .feed-shared-update-v2__description, .feed-shared-inline-show-more-text, [class*='entity-result__content-summary']"
  );
  const link = Array.from(card.querySelectorAll("a[href]")).find((anchor) =>
    (anchor.href || "").includes(urn)
  );
  const text = (textNode?.innerText || "")
    .replace(/\s*…?\s*see more\s*$/i, "")
    .trim();
  return {
    urn,
    url: link?.href || `https://www.linkedin.com/feed/update/${urn}/`,
    authorName: (authorNode?.textContent || "").replace(/\s+/g, " ").trim(),
    headline: (headlineNode?.textContent || "").replace(/\s+/g, " ").trim(),
    text,
    hashtags: Array.from(text.matchAll(/#([\p{L}\p{N}_]+)/gu)).map((match) => match[1]),
    capturedAt: Date.now(),
    source: "save",
  };
}

function urnFrom(card) {
  const direct = `${card.getAttribute("data-urn") || ""} ${card.getAttribute("data-chameleon-result-urn") || ""}`;
  const directMatch = direct.match(/urn:li:activity:\d+/);
  if (directMatch) return directMatch[0];
  const link = card.querySelector("a[href*='urn:li:activity']");
  return link?.href?.match(/urn:li:activity:\d+/)?.[0] || "";
}

async function openShelfPrompt(post) {
  promptOpen = true;
  const root = document.createElement("div");
  root.id = "savekaro-shelf-root";
  document.body.appendChild(root);

  const response = await sendMessage({ action: "getShelves" });
  const shelves = response?.shelves || [];
  const draft = { shelfId: shelves[0]?.id || "", newShelf: null, note: "" };

  renderChoose();

  function close() {
    root.remove();
    promptOpen = false;
  }

  function renderChoose() {
    root.replaceChildren();
    const panel = panelShell(close);
    const title = el("h2", "Save to a shelf");
    const hint = el("p", "Choose where this post belongs, or start a new shelf.");
    panel.append(title, hint);

    if (shelves.length) {
      const list = document.createElement("div");
      list.className = "savekaro-shelf-choices";
      shelves.forEach((shelf) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = shelf.id === draft.shelfId ? "is-selected" : "";
        button.textContent = shelf.name;
        button.addEventListener("click", () => {
          draft.shelfId = shelf.id;
          draft.newShelf = null;
          renderNote();
        });
        list.appendChild(button);
      });
      panel.appendChild(list);
    } else {
      panel.appendChild(el("p", "You don't have a shelf yet. Create one for this post."));
    }

    const create = document.createElement("button");
    create.type = "button";
    create.className = "savekaro-text-btn";
    create.textContent = "Create a new shelf";
    create.addEventListener("click", renderCreate);
    panel.appendChild(create);
    root.appendChild(panel);
  }

  function renderCreate() {
    root.replaceChildren();
    const panel = panelShell(close);
    panel.append(el("h2", "New shelf"), el("p", "Name the shelf, and add a line about what belongs there."));

    const name = field("Shelf name", "Example: Companies to explore");
    const details = field("What is this shelf for?", "Roles you may want to apply to", true);
    const row = document.createElement("div");
    row.className = "savekaro-shelf-actions";
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = "Back";
    back.addEventListener("click", () => (shelves.length ? renderChoose() : close()));
    const next = document.createElement("button");
    next.type = "button";
    next.className = "savekaro-primary";
    next.textContent = "Continue";
    next.addEventListener("click", () => {
      const shelfName = name.input.value.trim();
      if (!shelfName) {
        name.input.focus();
        return;
      }
      draft.newShelf = {
        name: shelfName,
        description: details.input.value.trim(),
        hue: Math.floor(Math.random() * 360),
      };
      draft.shelfId = "";
      renderNote();
    });
    row.append(back, next);
    panel.append(name.wrap, details.wrap, row);
    root.appendChild(panel);
    name.input.focus();
  }

  function renderNote() {
    const shelfLabel = draft.newShelf?.name || shelves.find((shelf) => shelf.id === draft.shelfId)?.name || "this shelf";
    root.replaceChildren();
    const panel = panelShell(close);
    panel.append(
      el("h2", "Why save this?"),
      el("p", `A short note for “${shelfLabel}”. What is useful here, or what matters most?`)
    );
    const note = field("Your note", "The company name, the diagram, the question to revise…", true);
    note.input.value = draft.note;
    const row = document.createElement("div");
    row.className = "savekaro-shelf-actions";
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = "Back";
    back.addEventListener("click", () => (draft.newShelf ? renderCreate() : renderChoose()));
    const save = document.createElement("button");
    save.type = "button";
    save.className = "savekaro-primary";
    save.textContent = "Put on shelf";
    save.addEventListener("click", async () => {
      draft.note = note.input.value.trim();
      save.disabled = true;
      const result = await sendMessage({
        action: "shelvePost",
        post,
        shelfId: draft.shelfId,
        newShelf: draft.newShelf,
        note: draft.note,
      });
      if (!result?.ok) {
        save.disabled = false;
        panel.appendChild(el("p", result?.error || "Could not store this shelf."));
        return;
      }
      close();
      showShelfToast(`Saved to ${result.shelf?.name || "your shelf"}.`);
    });
    row.append(back, save);
    panel.append(note.wrap, row);
    root.appendChild(panel);
    note.input.focus();
  }
}

function panelShell(onClose) {
  const panel = document.createElement("section");
  panel.className = "savekaro-shelf-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "File this post on a shelf");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "savekaro-shelf-close";
  close.setAttribute("aria-label", "Close");
  close.textContent = "×";
  close.addEventListener("click", onClose);
  panel.appendChild(close);
  return panel;
}

function field(labelText, placeholder, multiline) {
  const wrap = document.createElement("label");
  wrap.className = "savekaro-field";
  wrap.appendChild(el("span", labelText));
  const input = document.createElement(multiline ? "textarea" : "input");
  if (!multiline) input.type = "text";
  input.placeholder = placeholder;
  wrap.appendChild(input);
  return { wrap, input };
}

function el(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function showShelfToast(message) {
  document.getElementById("savekaro-shelf-toast")?.remove();
  const toast = document.createElement("div");
  toast.id = "savekaro-shelf-toast";
  toast.textContent = message;
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 3200);
}

function sendMessage(message) {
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
