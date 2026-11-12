const SavedInLlm = (() => {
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
      throw new Error("Reload SavedIn, then try again.");
    return tokenSource.get();
  }

  async function dropToken() {
    if (tokenSource && typeof tokenSource.invalidate === "function") {
      await tokenSource.invalidate();
    }
  }

  async function askProxy(token, body) {
    return fetch(`${SAVEDIN_PROXY_BASE}/api/parse-post`, {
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
            "SavedIn could not read this post.",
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

  function clip(value, max) {
    const text = String(value || "")
      .replace(/\s+/g, " ")
      .trim();
    return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
  }

  async function reminderCopy(post) {
    const kind = post?.deadlineKind || "other";
    const note = post?.shelfNote || "";
    const headline = post?.headline || "";
    const text = (post?.text || "").slice(0, 2500);
    const raw = await groq(
      "Reply with one JSON object only. No markdown. Put the finished JSON in the reply, not in private reasoning. The title and message must both name the company, competition, or hackathon. If a job role appears, name the role too.",
      [
        "Write a short phone notification for a post this person saved.",
        "Use the company, competition, or hackathon named in the Headline or Post. The person who posted is not the company.",
        "If one company or event is named, use that one.",
        'If several are named, put the first three in the title and the message. When more than three are named, end that list with "and more". When three or fewer are named, include every one.',
        "If this is a job, the title must look like: SDE 2 at Amazon, Google, Microsoft and more.",
        "The message must repeat those same names and the role. Opening the post can be the last few words, not the whole message.",
        'JSON shape: {"title":"...","message":"..."}',
        "title is under 64 characters. message is under 160 characters. Keep the company list short enough to fit.",
        `Label: ${kind}`,
        post?.authorName
          ? `Person who posted, not the company: ${post.authorName}`
          : "",
        headline ? `Headline: ${headline}` : "",
        note ? `Why they saved it: ${note}` : "",
        "Post:",
        text || "(no post text was captured)",
      ]
        .filter(Boolean)
        .join("\n"),
      180,
      0.2,
    );
    const match = String(raw).match(/\{[\s\S]*\}/);
    const data = match ? JSON.parse(match[0]) : {};
    const title = clip(data.title, 64);
    const message = clip(data.message, 160);
    if (!title || !message)
      throw new Error("Groq did not return reminder text.");
    return { title, message };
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

  return { readDeadline, reminderCopy, setTokenProvider };
})();
