const RemindInLlm = (() => {
  function promptFor(postText, authorName) {
    const today = new Date();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");
    const iso = `${today.getFullYear()}-${month}-${day}`;
    return [
      "Read this LinkedIn post and reply with JSON only.",
      '{"kind":"job|hackathon|competition|other","date":"YYYY-MM-DD","label":"short action"}',
      "kind is the deadline this post is about: a job application, a hackathon, a competition, or other.",
      "date is the application or submission deadline written in the post.",
      `Today is ${iso}. Turn phrases like "this Friday" or "15 Oct" into that calendar date.`,
      "If the post has no deadline date, set date to an empty string.",
      "label is the Google Calendar event name. Keep it under 60 characters.",
      "Name the company, role, hackathon, or competition in the post. Never use the author's name.",
      "A hiring post looks like: Apply at Stripe. A role looks like: Apply for SDE at Amazon.",
      "Several companies look like: Apply at Amazon, Google and more.",
      "A hackathon looks like: Register for HackMIT. A competition looks like: Submit to Kaggle Titanic.",
      "Anything else is a short action from the post, such as: Attend the system design webinar.",
      `Author: ${authorName || "Unknown"}`,
      "Post:",
      (postText || "").slice(0, 6000),
    ].join("\n");
  }

  function parseDeadline(raw, authorName) {
    const match = String(raw || "").match(/\{[\s\S]*\}/);
    if (!match) return null;
    let data;
    try {
      data = JSON.parse(match[0]);
    } catch (error) {
      return null;
    }
    const kind = String(data.kind || "other").toLowerCase();
    const allowed = ["job", "hackathon", "competition", "other"];
    const date = String(data.date || "").trim();
    let deadlineAt = null;
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (parts) {
      const parsed = new Date(
        Number(parts[1]),
        Number(parts[2]) - 1,
        Number(parts[3]),
        23,
        59,
        0,
        0,
      );
      if (!Number.isNaN(parsed.getTime())) deadlineAt = parsed.getTime();
    }
    const resolvedKind = allowed.includes(kind) ? kind : "other";
    return {
      kind: resolvedKind,
      deadlineAt,
      label: eventLabel(resolvedKind, data.label, authorName),
    };
  }

  function eventLabel(kind, raw, authorName) {
    let text = String(raw || "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^["'“”]+|["'“”]+$/g, "")
      .trim();
    if (text.length > 80) text = `${text.slice(0, 79).trim()}`;
    const author = String(authorName || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (!text || (author && text.toLowerCase() === author)) return defaultEventLabel(kind);
    return text;
  }

  function defaultEventLabel(kind) {
    if (kind === "job") return "Apply";
    if (kind === "hackathon") return "Register for hackathon";
    if (kind === "competition") return "Submit entry";
    return "Revisit this post";
  }

  let tokenSource = null;

  function setTokenProvider(source) {
    tokenSource = source;
  }

  async function googleToken() {
    if (!tokenSource || typeof tokenSource.get !== "function")
      throw new Error("Reload RemindIn, then try again.");
    return tokenSource.get();
  }

  async function dropToken() {
    if (tokenSource && typeof tokenSource.invalidate === "function") {
      await tokenSource.invalidate();
    }
  }

  async function askProxy(token, body) {
    return fetch(`${REMINDIN_PROXY_BASE}/api/parse-post`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
  }

  async function groq(system, user, maxTokens, temperature) {
    const ask = async (tokens) => {
      const body = {
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature,
        max_tokens: tokens,
        reasoning_effort: "low",
      };
      let response = await askProxy(await googleToken(), body);
      if (response.status === 401) {
        // Google ended the token before its reported expiry: ask for a fresh
        // one and retry once, the same way the token-bump retry below works.
        await dropToken();
        response = await askProxy(await googleToken(), body);
      }
      const payload = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          payload?.error?.message ||
            payload?.error ||
            "RemindIn could not read this post.",
        );
      return payload;
    };
    let payload = await ask(maxTokens);
    let content = payload?.choices?.[0]?.message?.content || "";
    if (
      !String(content).trim() &&
      payload?.choices?.[0]?.finish_reason === "length"
    ) {
      payload = await ask(Math.max(maxTokens * 4, 800));
      content = payload?.choices?.[0]?.message?.content || "";
    }
    if (!String(content).trim())
      throw new Error("Groq did not return reminder text.");
    return content;
  }

  async function readFromGroq(prompt) {
    return groq(
      "Reply with one JSON object only. No markdown.",
      prompt,
      220,
      0,
    );
  }

  async function readDeadline(postText, authorName) {
    try {
      const parsed = parseDeadline(
        await readFromGroq(promptFor(postText, authorName)),
        authorName,
      );
      if (!parsed)
        return {
          ok: false,
          error: "Groq replied, but no deadline details came back.",
        };
      return { ok: true, ...parsed };
    } catch (error) {
      return {
        ok: false,
        error: error.message || "Groq could not read this post.",
      };
    }
  }

  return { readDeadline, setTokenProvider };
})();
