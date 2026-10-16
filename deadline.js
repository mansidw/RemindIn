const SavedInDeadline = (() => {
  function parseDay(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
    if (!match) return null;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function plan(dateValue, when) {
    const day = parseDay(dateValue);
    if (!day) return { error: "Choose a date." };
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (day < today) return { error: "That date has passed." };

    const deadlineAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 0, 0).getTime();
    let remindAt;
    if (sameDay(day, today)) {
      remindAt = now.getTime() + 2 * 60 * 60 * 1000;
      if (remindAt >= deadlineAt) return { error: "That time has already passed." };
    } else if (when === "morning") {
      remindAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0, 0, 0).getTime();
      if (remindAt <= now.getTime()) return { error: "That reminder time has passed." };
    } else {
      remindAt = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1, 9, 0, 0, 0).getTime();
      if (remindAt <= now.getTime()) {
        remindAt = now.getTime() + 2 * 60 * 60 * 1000;
        if (remindAt >= deadlineAt) return { error: "That reminder time has passed." };
      }
    }

    return { deadlineAt, remindAt };
  }

  function formatWhen(timestamp) {
    return new Date(timestamp).toLocaleString(undefined, {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function formatDay(timestamp) {
    return new Date(timestamp).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
    });
  }

  function dateInputValue(timestamp) {
    if (!timestamp) return "";
    const date = new Date(timestamp);
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
  }

  function isClosed(post) {
    return Boolean(post?.reminderSentAt);
  }

  function kindLabel(kind) {
    if (kind === "job") return "Job";
    if (kind === "hackathon") return "Hackathon";
    if (kind === "competition") return "Competition";
    return "Deadline";
  }

  function summary(post) {
    const kind = post?.deadlineKind || post?.kind || "";
    if (!kind && !post?.deadlineAt) return "";
    const label = kindLabel(kind);
    if (post.deadlineAt) return `${label} · ${formatDay(post.deadlineAt)}`;
    if (post.remindAt) return `${label} · ${formatDay(post.remindAt)}`;
    return label;
  }

  function eventTime(deadlineAt, now = Date.now()) {
    if (typeof deadlineAt === "number" && deadlineAt > now) {
      return { at: deadlineAt, fallback: false };
    }
    return { at: now + 24 * 60 * 60 * 1000, fallback: true };
  }

  return { plan, formatWhen, formatDay, dateInputValue, isClosed, kindLabel, summary, eventTime };
})();
