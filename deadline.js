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

  function eventTime(deadlineAt, now = Date.now()) {
    if (typeof deadlineAt === "number" && deadlineAt > now) {
      return { at: deadlineAt, fallback: false };
    }
    return { at: now + 24 * 60 * 60 * 1000, fallback: true };
  }

  return { formatWhen, formatDay, isClosed, kindLabel, summary, eventTime };
})();
