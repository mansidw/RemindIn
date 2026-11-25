if (!window.__remindInShelfListener) {
  window.__remindInShelfListener = true;
  document.addEventListener("click", onPossibleSave, true);
}

let promptOpen = false;
let lastPromptAt = 0;
let pendingCard = null;

let pendingTrigger = null;

document.addEventListener(
  "pointerdown",
  (event) => {
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    const menuButton = target?.closest?.(
      '[data-view-name="feed-control-menu"], button[aria-label*="control menu" i], button[aria-label*="more actions" i], button.feed-shared-control-menu__trigger'
    );
    if (menuButton) {
      pendingTrigger = menuButton;
      pendingCard = cardAround(menuButton) || menuButton.closest?.(POST_ROOT) || pendingCard;
      return;
    }
    const card = cardAround(target) || findPostCard(target);
    if (card) pendingCard = card;
  },
  true
);

function onPossibleSave(event) {
  if (promptOpen) return;
  if (event.target.closest?.("#remindin-shelf-root")) return;
  const control = event.target.closest?.(
    "button, [role='menuitem'], [role='button'], .artdeco-dropdown__item"
  );
  if (!control || !isSaveControl(control)) return;
  if (Date.now() - lastPromptAt < 800) return;

  const card = resolvePostCard(control);
  if (!card) {
    showShelfToast("RemindIn could not read this post.");
    return;
  }

  expandSeeMore(card);
  lastPromptAt = Date.now();
  window.setTimeout(() => {
    const post = readPostCard(card);
    if (!post?.urn) {
      showShelfToast("RemindIn could not read this post.");
      return;
    }
    openShelfPrompt(post).catch(() => {
      showShelfToast("Refresh this LinkedIn tab, then save the post again.");
    });
  }, 300);
}

function isSaveControl(control) {
  const aria = control.getAttribute("aria-label") || "";
  const text = (control.innerText || "").split("\n")[0] || "";
  const label = `${aria} ${text}`.replace(/\s+/g, " ").trim().toLowerCase();
  if (!label || /unsave|saved|draft/.test(label)) return false;
  return /^(save|save post|save this post|save item|save in your posts)$/.test(label);
}

const POST_URN = /urn:li:(?:activity|ugcPost|share|groupPost):\d+/;

function activityUrn(value) {
  const raw = value || "";
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch (error) {
    decoded = raw;
  }
  const urn = decoded.match(POST_URN);
  if (urn) return urn[0];
  const activity = decoded.match(/activity[-:](\d{10,})/i);
  if (activity) return `urn:li:activity:${activity[1]}`;
  return "";
}

function resolvePostCard(control) {
  const trigger = openControlTrigger() || pendingTrigger;
  const around =
    cardAround(trigger) ||
    cardAround(pendingCard) ||
    cardAround(control);
  if (around) return around;

  const starts = [trigger, pendingCard, control].filter(Boolean);
  for (const start of starts) {
    const known = start.closest?.(POST_ROOT);
    if (known) return known;
  }
  return findPostCard(trigger || control) || cardFromOpenMenu(control) || pendingCard;
}

function cardAround(node) {
  let current = node instanceof Element ? node : node?.parentElement;
  let best = null;
  while (current && current !== document.body && current !== document.documentElement) {
    if (current.matches?.("main, [role='main']")) break;
    const text = current.querySelector?.(
      '[data-testid="expandable-text-box"], [data-view-name="feed-commentary"], .update-components-text, .feed-shared-update-v2__description, .feed-shared-inline-show-more-text'
    );
    const menus = current.querySelectorAll?.(
      '[data-view-name="feed-control-menu"], button[aria-label*="control menu" i], button.feed-shared-control-menu__trigger'
    );
    if (text && (menus?.length || 0) <= 1) best = current;
    else if (best && (menus?.length || 0) > 1) break;
    current = current.parentElement;
  }
  return best;
}

function openControlTrigger() {
  const named = document.querySelector(
    '[data-view-name="feed-control-menu"][aria-expanded="true"], button[aria-expanded="true"][aria-label*="control menu" i], button[aria-expanded="true"][aria-label*="more actions" i], button.feed-shared-control-menu__trigger[aria-expanded="true"]'
  );
  if (named) return named;
  return [...document.querySelectorAll("[aria-expanded='true']")].find((node) => cardAround(node)) || null;
}

const POST_ROOT =
  '[data-view-name="feed-full-update"], [data-view-name="feed-update"], .feed-shared-update-v2, .update-components-update, .occludable-update, .entity-result';

function findPostCard(node) {
  let current = node instanceof Element ? node : node?.parentElement;
  let seed = null;
  let urn = "";
  while (current && current !== document.body && current !== document.documentElement) {
    const found = urnOnElement(current) || urnInLinks(current);
    if (found) {
      seed = current;
      urn = found;
      break;
    }
    current = current.parentElement;
  }
  if (!seed) return null;

  let best = seed;
  let parent = seed.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    if (parent.matches?.("main, [role='main']")) break;
    const urns = urnsInHtml(parent);
    if (!urns.has(urn) || urns.size > 4) break;
    best = parent;
    parent = parent.parentElement;
  }
  return best;
}

function urnInLinks(element) {
  const links = element.querySelectorAll?.("a[href]") || [];
  for (const link of links) {
    const raw = `${link.getAttribute("href") || ""} ${link.href || ""}`;
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch (error) {
      decoded = raw;
    }
    const match = activityUrn(decoded);
    if (match) return match;
  }
  return "";
}

function urnsInHtml(element) {
  const html = element.innerHTML || "";
  let decoded = html;
  try {
    decoded = decodeURIComponent(html);
  } catch (error) {
    decoded = html;
  }
  return new Set(decoded.match(/urn:li:(?:activity|ugcPost|share|groupPost):\d+/g) || []);
}

function expandSeeMore(card) {
  card.querySelectorAll("button").forEach((button) => {
    const label = `${button.getAttribute("aria-label") || ""} ${button.innerText || ""}`;
    if (/see more/i.test(label) && !/see less/i.test(label)) button.click();
  });
}

function cardFromOpenMenu(control) {
  let node = control;
  while (node && node !== document.body) {
    if (node.id) {
      const trigger = document.querySelector(`[aria-controls="${CSS.escape(node.id)}"]`);
      const card = trigger && findPostCard(trigger);
      if (card) return card;
    }
    node = node.parentElement;
  }
  return null;
}

function readPostCard(card) {
  const text = [readPostText(card), readOpportunity(card)].filter(Boolean).join("\n");
  const found = firstRealUrn(card) || urnFrom(card) || urnFromComponentKey(card);
  const urn = isRealUrn(found) ? found : fallbackUrn(card, text);
  if (!urn) return null;
  return {
    urn,
    url: postUrl(card, urn),
    authorName: readAuthor(card),
    headline: readHeadline(card),
    text,
    hashtags: Array.from(text.matchAll(/#([\p{L}\p{N}_]+)/gu)).map((match) => match[1]),
    capturedAt: Date.now(),
    source: "save",
  };
}

function readAuthor(card) {
  const menu = card.querySelector(
    '[data-view-name="feed-control-menu"], button[aria-label*="control menu" i], button[aria-label*="more actions" i]'
  );
  const menuLabel = menu?.getAttribute("aria-label") || "";
  const fromMenu = menuLabel.match(/(?:post by|more actions for)\s+(.+)$/i);
  if (fromMenu) return cleanLine(fromMenu[1]);

  const labels = [
    ...card.querySelectorAll(".visually-hidden, .a11y-text, [class*='visually-hidden']"),
  ].map((node) => node.textContent || "");
  for (const label of labels) {
    const match = label.match(/View (.+?)['’]s profile/i);
    if (match) return cleanLine(match[1]);
  }
  const named = card.querySelector(
    ".update-components-actor__name span[aria-hidden='true'], .update-components-actor__title span[aria-hidden='true'], .feed-shared-actor__name span[aria-hidden='true'], .entity-result__content-actor a span[aria-hidden='true'], a[href*='/in/'] span[aria-hidden='true']"
  );
  return cleanLine(named?.textContent || "");
}

function readOpportunity(card) {
  const lines = [];
  card.querySelectorAll("a[href]").forEach((link) => {
    const href = link.getAttribute("href") || "";
    if (!/\/company\/|\/jobs\/|\/showcase\/|\/school\//.test(href)) return;
    const line = cleanLine(link.innerText);
    if (line && line.length > 1 && line.length < 160 && !lines.includes(line)) lines.push(line);
  });
  return lines.join("\n");
}

function readHeadline(card) {
  const node = card.querySelector(
    ".update-components-actor__description, .feed-shared-actor__description, .entity-result__content-actor .t-14.t-black.t-normal"
  );
  return cleanLine(node?.textContent || "");
}

function readPostText(card) {
  const selectors = [
    '[data-testid="expandable-text-box"]',
    '[data-view-name="feed-commentary"]',
    '[componentkey^="feed-commentary"]',
    ".update-components-text",
    ".feed-shared-update-v2__description",
    ".feed-shared-inline-show-more-text",
    "[class*='update-components-update-v2__commentary']",
    "[class*='commentary']",
    "[class*='entity-result__content-summary']",
    ".break-words",
  ];
  for (const selector of selectors) {
    const text = cleanPostText(card.querySelector(selector)?.innerText);
    if (text.length > 20) return text;
  }

  let best = "";
  card.querySelectorAll("span[dir='ltr'], span, p").forEach((node) => {
    if (node.closest("button, [role='menu'], .artdeco-dropdown__content")) return;
    if (node.querySelector("button")) return;
    const text = cleanPostText(node.innerText);
    if (text.length > best.length && text.length < 8000) best = text;
  });
  return best;
}

function isRealUrn(urn) {
  const id = String(urn || "").match(/:(\d+)$/)?.[1] || "";
  return id.length >= 15;
}

function decodeDeep(value) {
  let current = String(value || "");
  for (let i = 0; i < 2; i += 1) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch (error) {
      break;
    }
  }
  return current;
}

function realUrnsIn(value) {
  const decoded = decodeDeep(value);
  const found = [];
  const add = (urn) => {
    if (isRealUrn(urn) && !found.includes(urn)) found.push(urn);
  };
  for (const match of decoded.matchAll(/urn:li:(?:activity|ugcPost|share|groupPost):\d{15,}/g)) add(match[0]);
  for (const match of decoded.matchAll(/activity[-:](\d{15,})/gi)) add(`urn:li:activity:${match[1]}`);
  return found;
}

function firstRealUrn(card) {
  const chunks = [card.innerHTML || ""];
  card.querySelectorAll("a[href], [componentkey], [data-urn], [data-id], [data-view-tracking-scope]").forEach((node) => {
    chunks.push(node.getAttribute("href") || "", node.getAttribute("componentkey") || "", node.href || "");
  });
  for (const chunk of chunks) {
    const urn = realUrnsIn(chunk)[0];
    if (urn) return urn;
  }
  return "";
}

function postUrl(card, urn) {
  const permalink = [...card.querySelectorAll("a[href]")]
    .map((anchor) => anchor.href)
    .find((href) => realUrnsIn(href).length || /\/posts\/|\/feed\/update\//i.test(href));
  if (permalink && /^https?:/i.test(permalink)) return permalink.split("?")[0];
  if (isRealUrn(urn)) return `https://www.linkedin.com/feed/update/${urn}/`;
  return "";
}

function urnFromComponentKey(card) {
  const keys = [
    card.getAttribute?.("componentkey"),
    ...[...card.querySelectorAll("[componentkey]")].map((node) => node.getAttribute("componentkey")),
  ].filter(Boolean);
  for (const key of keys) {
    const activity = key.match(/activity[:_-](\d{15,})/i);
    if (activity) return `urn:li:activity:${activity[1]}`;
  }
  return "";
}

function fallbackUrn(card, text) {
  const author = readAuthor(card);
  const basis = `${author}|${(text || "").slice(0, 240)}`;
  if (basis === "|") return "";
  let hash = 0;
  for (const char of basis) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return `urn:li:activity:${hash}`;
}

function urnFrom(card) {
  if (!card || card === document.body || card === document.documentElement) return "";
  return urnOnElement(card) || [...distinctUrns(card)][0] || "";
}

function urnOnElement(element) {
  const own = [
    element.getAttribute?.("data-urn"),
    element.getAttribute?.("data-id"),
    element.getAttribute?.("data-chameleon-result-urn"),
    element.getAttribute?.("data-activity-urn"),
  ]
    .filter(Boolean)
    .join(" ");
  return own.match(POST_URN)?.[0] || "";
}

function distinctUrns(element) {
  const urns = new Set();
  const own = urnOnElement(element);
  if (own) urns.add(own);
  element
    .querySelectorAll(
      "[data-urn], [data-id], [data-chameleon-result-urn], a[href*='urn:li:activity'], a[href*='urn:li:ugcPost'], a[href*='urn:li:share'], a[href*='/feed/update/']"
    )
    .forEach((node) => {
      const urn = urnOnElement(node) || activityUrn(node.href || node.getAttribute?.("href") || "");
      if (urn) urns.add(urn);
    });
  return urns;
}

function cleanLine(value) {
  return (value || "").replace(/\s+/g, " ").trim();
}

function cleanPostText(value) {
  return (value || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s*…?\s*see more\s*$/i, "")
    .trim();
}

async function openShelfPrompt(post) {
  promptOpen = true;
  const root = document.createElement("div");
  root.id = "remindin-shelf-root";
  document.body.appendChild(root);

  const response = await sendMessage({ action: "getShelves" });
  if (!response?.ok) {
    root.remove();
    promptOpen = false;
    showShelfToast("Refresh this LinkedIn tab, then save the post again.");
    return;
  }
  const shelves = response.shelves || [];
  const draft = { shelfId: shelves[0]?.id || "", newShelf: null, note: "", deadline: null };
  let deadlineTouched = false;

  renderChoose();

  function close() {
    const remindWithoutLabel = Boolean(draft.deadline) && !draft.savedLabel;
    root.remove();
    promptOpen = false;
    if (remindWithoutLabel) {
      showShelfToast(
        draft.reminder?.channel === "browser"
          ? `RemindIn will remind you here. It's under ${calendarShelf(draft.reminder)}.`
          : `It's on your Google Calendar, under ${calendarShelf(draft.reminder)}.`
      );
    }
  }

  function renderChoose() {
    root.replaceChildren();
    const panel = panelShell(close);
    const title = el("h2", "Save to a label");
    const hint = el("p", "Choose a label, or add it to the calendar and close this.");
    panel.append(title, hint);

    if (shelves.length) {
      const list = document.createElement("div");
      list.className = "remindin-shelf-choices";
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
      panel.appendChild(el("p", "You don't have a label yet. Create one for this post."));
    }

    const create = document.createElement("button");
    create.type = "button";
    create.className = "remindin-text-btn";
    create.textContent = "Create a new label";
    create.addEventListener("click", () => {
      renderCreate();
    });
    panel.appendChild(create);
    panel.appendChild(deadlineControl());
    root.appendChild(panel);
  }

  function deadlineControl() {
    const wrap = document.createElement("div");
    wrap.className = "remindin-deadline";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "remindin-text-btn";
    toggle.textContent = draft.deadline
      ? reminderButtonLabel(draft.reminder)
      : "Add to calendar";
    const status = el("p", draft.deadline ? calendarStatus(draft.deadline, draft.reminder) : "");
    status.className = draft.deadline ? "remindin-deadline-note" : "remindin-deadline-error";
    toggle.addEventListener("click", async () => {
      if (draft.deadline) {
        toggle.disabled = true;
        const cleared = await sendMessage({ action: "clearReminder", urn: post.urn });
        toggle.disabled = false;
        if (!cleared?.ok) {
          status.className = "remindin-deadline-error";
          status.textContent =
            cleared?.error ||
            (draft.reminder?.channel === "browser"
              ? "Could not remove this reminder."
              : "Could not remove this from Google Calendar.");
          return;
        }
        draft.deadline = null;
        draft.reminder = null;
        deadlineTouched = true;
        toggle.textContent = "Add to calendar";
        status.className = "remindin-deadline-error";
        status.textContent = "";
        return;
      }
      toggle.disabled = true;
      toggle.textContent = "Connecting Google Calendar…";
      status.className = "remindin-deadline-error";
      status.textContent = "";
      const connected = await sendMessage({ action: "connectCalendar" });
      if (connected?.stale) {
        toggle.disabled = false;
        toggle.textContent = "Add to calendar";
        status.textContent = connected.error;
        return;
      }
      // Declining Google Calendar must not lose the reminder. Reading the
      // deadline needs the Google account too, so without it RemindIn sets a
      // plain reminder for tomorrow and keeps it in this browser.
      const calendarReady = Boolean(connected?.ok);
      toggle.textContent = calendarReady ? "Reading the post…" : "Setting a reminder…";
      const result = calendarReady
        ? await sendMessage({
            action: "readDeadline",
            text: post.text,
            authorName: post.authorName,
          })
        : { ok: true, deadlineAt: null, kind: "", label: "" };
      if (!result?.ok) {
        toggle.disabled = false;
        toggle.textContent = "Add to calendar";
        status.textContent = result?.error || "Could not read a deadline from this post.";
        return;
      }
      if (calendarReady) toggle.textContent = "Adding to Google Calendar…";
      const scheduled = await sendMessage({
        action: "scheduleReminder",
        post,
        deadline: { deadlineAt: result.deadlineAt, kind: result.kind, label: result.label },
      });
      toggle.disabled = false;
      if (!scheduled?.ok) {
        toggle.textContent = "Add to calendar";
        status.textContent =
          scheduled?.error ||
          (calendarReady ? "Could not add this to Google Calendar." : "Could not set a reminder.");
        return;
      }
      deadlineTouched = true;
      draft.deadline = { deadlineAt: result.deadlineAt, kind: result.kind, label: result.label };
      draft.reminder = scheduled.reminder;
      toggle.textContent = reminderButtonLabel(draft.reminder);
      status.className = "remindin-deadline-note";
      status.textContent = calendarStatus(draft.deadline, draft.reminder);
    });
    wrap.append(toggle, status);
    return wrap;
  }

  function renderCreate() {
    root.replaceChildren();
    const panel = panelShell(close);
    panel.append(el("h2", "New label"), el("p", "Name the label, and add a line about what belongs there."));

    const name = field("Label name", "Example: Companies to explore");
    const details = field("What is this label for?", "Roles you may want to apply to", true);
    const row = document.createElement("div");
    row.className = "remindin-shelf-actions";
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = "Back";
    back.addEventListener("click", () => (shelves.length ? renderChoose() : close()));
    const next = document.createElement("button");
    next.type = "button";
    next.className = "remindin-primary";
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
    const shelfLabel = draft.newShelf?.name || shelves.find((shelf) => shelf.id === draft.shelfId)?.name || "this label";
    root.replaceChildren();
    const panel = panelShell(close);
    panel.append(
      el("h2", "Why save this?"),
      el("p", `A short note for “${shelfLabel}”. What is useful here, or what matters most?`)
    );
    if (draft.deadline) {
      panel.append(el("p", calendarWhen(draft.deadline, draft.reminder)));
    }
    const note = field("Your note", "The company name, the diagram, the question to revise…", true);
    note.input.value = draft.note;
    const row = document.createElement("div");
    row.className = "remindin-shelf-actions";
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = "Back";
    back.addEventListener("click", () => (draft.newShelf ? renderCreate() : renderChoose()));
    const save = document.createElement("button");
    save.type = "button";
    save.className = "remindin-primary";
    save.textContent = "Save label";
    save.addEventListener("click", async () => {
      draft.note = note.input.value.trim();
      save.disabled = true;
      const result = await sendMessage({
        action: "shelvePost",
        post,
        shelfId: draft.shelfId,
        newShelf: draft.newShelf,
        note: draft.note,
        ...(deadlineTouched ? { deadline: draft.deadline } : {}),
      });
      if (!result) {
        close();
        showShelfToast("Refresh this LinkedIn tab, then save the post again.");
        return;
      }
      if (!result.ok) {
        save.disabled = false;
        panel.appendChild(el("p", result?.error || "Could not store this label."));
        return;
      }
      draft.savedLabel = true;
      close();
      showShelfToast(savedToast(result));
    });
    row.append(back, save);
    panel.append(note.wrap, row);
    root.appendChild(panel);
    note.input.focus();
  }
}

function calendarWhen(deadline, reminder) {
  const when = reminder?.remindAt ? RemindInDeadline.formatWhen(reminder.remindAt) : "";
  const at = when ? ` for ${when}` : "";
  if (reminder?.channel === "browser") {
    const lead = "Google Calendar was not connected, so RemindIn will remind you here";
    if (reminder.fallback && deadline?.deadlineAt) {
      return `That deadline has already passed. ${lead}${at}.`;
    }
    return `${lead}${at}.`;
  }
  if (reminder?.fallback) {
    if (deadline?.deadlineAt) {
      return `That deadline has already passed. I put a reminder on your Google Calendar${at}.`;
    }
    return when
      ? `It's on your Google Calendar for ${when}.`
      : "It's on your Google Calendar.";
  }
  const line = RemindInDeadline.summary({
    deadlineKind: deadline.kind,
    deadlineAt: deadline.deadlineAt,
  });
  return `${line}. It's on your Google Calendar${at}.`;
}

function reminderButtonLabel(reminder) {
  return reminder?.channel === "browser" ? "Reminder set" : "Added to calendar";
}

function calendarShelf(reminder) {
  return reminder?.shelfName || "Added to calendar";
}

function calendarStatus(deadline, reminder) {
  return `${calendarWhen(deadline, reminder)} It's under ${calendarShelf(
    reminder
  )}, or you can still pick another label.`;
}

function savedToast(result) {
  const name = result.shelf?.name || "your label";
  const reminder = result.reminder;
  if (reminder?.channel === "browser") {
    const when = reminder.remindAt ? RemindInDeadline.formatWhen(reminder.remindAt) : "";
    return `Saved to ${name}. RemindIn will remind you here${when ? ` for ${when}` : ""}.`;
  }
  if (reminder?.calendar) {
    const when = reminder.remindAt ? RemindInDeadline.formatWhen(reminder.remindAt) : "";
    return `Saved to ${name}. It's on your Google Calendar${when ? ` for ${when}` : ""}.`;
  }
  return `Saved to ${name}.`;
}

function panelShell(onClose) {
  const panel = document.createElement("section");
  panel.className = "remindin-shelf-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Choose a label for this post");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "remindin-shelf-close";
  close.setAttribute("aria-label", "Close");
  close.textContent = "×";
  close.addEventListener("click", onClose);
  panel.appendChild(close);
  return panel;
}

function field(labelText, placeholder, multiline) {
  const wrap = document.createElement("label");
  wrap.className = "remindin-field";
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
  document.getElementById("remindin-shelf-toast")?.remove();
  const toast = document.createElement("div");
  toast.id = "remindin-shelf-toast";
  toast.textContent = message;
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 3200);
}

const POST_MENU = [
  '[data-view-name="feed-control-menu"]',
  'button[aria-label*="control menu" i]',
  '[role="button"][aria-label*="control menu" i]',
  'button[aria-label*="more actions" i]',
  '[role="button"][aria-label*="more actions" i]',
  'button[aria-label="More" i]',
  '[role="button"][aria-label="More" i]',
  'button.feed-shared-control-menu__trigger',
  'button:has([data-test-icon*="overflow"])',
  'button:has(use[href*="overflow"])',
].join(", ");

const SHARE_COMPOSER = [
  ".share-box",
  ".share-box-feed-entry",
  ".share-creation-state",
  ".share-box__wrapper",
  "[data-view-name='share-box']",
  "[data-view-name='share-creation-state']",
  "[data-view-name='share-compose']",
].join(", ");

function isShareComposer(node) {
  if (!node?.closest) return false;
  if (node.closest(SHARE_COMPOSER)) return true;
  const dialog = node.closest("[role='dialog']");
  if (!dialog || dialog.querySelector(POST_ROOT)) return false;
  return /share your thoughts|post to anyone|start a post/i.test(dialog.innerText || "");
}

function isDismissControl(menu) {
  const label = `${menu.getAttribute?.("aria-label") || ""} ${menu.innerText || ""}`;
  if (/control menu|more actions|^more$/i.test(label.trim())) return false;
  return /dismiss|close|hide post/i.test(label);
}

// The library's "Open on LinkedIn" link opens a post permalink, which shows
// one post with the same ··· control menu as a feed card. That page is for
// reading one post, not the feed, so it gets no Add to calendar button.
// LinkedIn changes pages without a reload, so this is re-checked on every scan:
// the button is removed when a permalink opens and comes back on the feed.
const SINGLE_POST_PATH = /^\/(?:feed\/update|posts)\//i;

function onSinglePostPage() {
  return SINGLE_POST_PATH.test(window.location.pathname);
}

function feedPostForMenu(menu) {
  if (!(menu instanceof HTMLElement)) return null;
  if (menu.closest("#remindin-shelf-root") || isShareComposer(menu) || isDismissControl(menu)) return null;
  if (onSinglePostPage()) return null;
  const card = menu.closest(POST_ROOT) || findPostCard(menu) || cardAround(menu);
  if (!card || card === document.body || isShareComposer(card)) return null;
  if (card.matches?.("main, [role='main']")) return null;
  // A post card never wraps the page. A global More or overflow control in the
  // ribbon resolves to the wrapper around <main> instead, because that wrapper
  // also holds the post links, and the button used to land in the ribbon. Skip
  // anything that wraps the page so only a control inside a post gets a button.
  if (card.querySelector?.("main, [role='main']")) return null;
  return card;
}

function watchFeedCalendar() {
  const scan = () => {
    document.querySelectorAll(".remindin-calendar-btn").forEach((button) => {
      const menu = button.nextElementSibling;
      if (menu && feedPostForMenu(menu)) return;
      if (!feedPostForMenu(button)) button.remove();
    });
    document.querySelectorAll(POST_MENU).forEach((menu) => {
      if (!menu.offsetParent && !menu.getClientRects().length) return;
      const card = feedPostForMenu(menu);
      if (!card || card.querySelector(".remindin-calendar-btn")) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "remindin-calendar-btn";
      button.textContent = "Add to calendar";
      button.addEventListener("pointerdown", (event) => event.stopPropagation());
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        addPostToCalendar(card, button);
      });
      menu.before(button);
    });
  };

  scan();
  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(() => {
      queued = false;
      scan();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

async function addPostToCalendar(card, button) {
  if (button.dataset.busy === "1") return;
  const removing = button.dataset.added === "1";
  button.dataset.busy = "1";
  button.disabled = true;
  if (!removing) button.textContent = "Connecting Google Calendar…";
  const connected = removing ? null : sendMessage({ action: "connectCalendar" });
  expandSeeMore(card);
  await new Promise((resolve) => window.setTimeout(resolve, 350));
  const post = readPostCard(card);
  if (!post?.urn) {
    button.dataset.busy = "";
    button.disabled = false;
    if (!removing) button.textContent = "Add to calendar";
    showShelfToast("RemindIn could not read this post.");
    return;
  }
  if (removing) {
    const cleared = await sendMessage({ action: "clearReminder", urn: post.urn });
    button.dataset.busy = "";
    button.disabled = false;
    if (!cleared?.ok) {
      button.textContent = "Added to calendar";
      showShelfToast(cleared?.error || "Could not remove this from Google Calendar.");
      return;
    }
    button.dataset.added = "";
    button.textContent = "Add to calendar";
    showShelfToast("Removed from your Google Calendar.");
    return;
  }

  const signedIn = await connected;
  if (signedIn?.stale) {
    button.dataset.busy = "";
    button.disabled = false;
    button.textContent = "Add to calendar";
    showShelfToast(signedIn.error);
    return;
  }
  // Same rule as the save panel: a declined Google account still gets a
  // reminder, kept in this browser.
  const calendarReady = Boolean(signedIn?.ok);
  button.textContent = calendarReady ? "Reading the post…" : "Setting a reminder…";
  const result = calendarReady
    ? await sendMessage({
        action: "readDeadline",
        text: post.text,
        authorName: post.authorName,
      })
    : { ok: true, deadlineAt: null, kind: "", label: "" };
  if (!result?.ok) {
    button.dataset.busy = "";
    button.disabled = false;
    button.textContent = "Add to calendar";
    showShelfToast(result?.error || "Could not read a deadline from this post.");
    return;
  }
  if (calendarReady) button.textContent = "Adding to Google Calendar…";
  const scheduled = await sendMessage({
    action: "scheduleReminder",
    post,
    deadline: { deadlineAt: result.deadlineAt, kind: result.kind, label: result.label },
  });
  button.dataset.busy = "";
  button.disabled = false;
  if (!scheduled?.ok) {
    button.textContent = "Add to calendar";
    showShelfToast(
      scheduled?.error ||
        (calendarReady ? "Could not add this to Google Calendar." : "Could not set a reminder.")
    );
    return;
  }
  button.dataset.added = "1";
  button.textContent = reminderButtonLabel(scheduled.reminder);
  showShelfToast(feedCalendarToast(result, scheduled.reminder));
}

function feedCalendarToast(result, reminder) {
  return `${calendarWhen(
    { kind: result.kind, deadlineAt: result.deadlineAt },
    reminder
  )} It's under ${calendarShelf(reminder)}.`;
}

watchFeedCalendar();

if (chrome?.runtime?.id) {
  chrome.runtime.sendMessage({ action: "remindNextDeadline" }, () => {
    void chrome.runtime.lastError;
  });
}

const PAGE_RELOAD_HINT =
  "RemindIn could not be reached from this tab, probably because it was reloaded. Refresh this LinkedIn tab, then try again.";

// A tab left open across an extension reload keeps its old script, and every
// message from it goes nowhere. Chrome answers with nothing at all, which used
// to reach the caller as undefined and turn into a vague "Could not set a
// reminder." Naming the tab as the broken half is the only useful thing here.
function unreachable(detail) {
  const text = String(detail || "");
  const stale =
    !text ||
    /context invalidated|receiving end does not exist|message port closed|disconnected port/i.test(
      text
    );
  return { ok: false, stale, error: stale ? PAGE_RELOAD_HINT : text };
}

function sendMessage(message) {
  return new Promise((resolve) => {
    let runtime;
    try {
      runtime = chrome.runtime;
    } catch (error) {
      resolve(unreachable(""));
      return;
    }
    if (!runtime?.id || typeof runtime.sendMessage !== "function") {
      resolve(unreachable(""));
      return;
    }
    try {
      runtime.sendMessage(message, (response) => {
        if (runtime.lastError) {
          resolve(unreachable(runtime.lastError.message));
          return;
        }
        resolve(response || unreachable(""));
      });
    } catch (error) {
      resolve(unreachable(error.message));
    }
  });
}
