const RemindInDeadline = (() => {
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

  const DAY = 24 * 60 * 60 * 1000;

  // A reminder exists to leave time to act, so the event sits one day before
  // the deadline instead of on it. A deadline less than a day away cannot move
  // earlier than now, so that one keeps the deadline itself. With no date, or a
  // date that has already passed, the reminder is 24 hours from now, as before.
  function eventTime(deadlineAt, now = Date.now()) {
    if (typeof deadlineAt === "number" && deadlineAt > now) {
      const dayBefore = deadlineAt - DAY;
      return { at: dayBefore > now ? dayBefore : deadlineAt, fallback: false };
    }
    return { at: now + DAY, fallback: true };
  }

  return { formatWhen, formatDay, isClosed, kindLabel, summary, eventTime };
})();
