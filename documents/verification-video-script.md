# API OAuth verification video: shot script

Target length **4:20**. One take, one Chrome profile, 1080p, English. Each shot is mapped to the
checklist row it satisfies, so nothing in the email's demo-video section is left to chance. Read
the `Say` lines slowly: the reviewer is reading the screen, not the audio.

Record against the **1.5.0** build, signed in to the same Google account used in the calendar tab.

---

## Shot 1 — 0:00–0:20 · What the app is

**Screen:** Chrome Web Store listing for RemindIn (name and icon), then `chrome://extensions`
showing RemindIn version 1.5.0 installed.

**Say:**
> RemindIn is a Chrome extension published by an individual developer. It saves LinkedIn posts
> in the user's own browser and adds a Google Calendar reminder before the post's deadline. The
> only Google permission it requests is `calendar.events`. I'll show the whole flow, including
> the consent screen and the calendar side.

**Checklist:** Accessible Hosting · Scope Matching (the version shown is the build submitted).

---

## Shot 2 — 0:20–0:50 · Where the permission is triggered

**Screen:** `linkedin.com/feed`, a post with a deadline, hover the post, click **Add to
calendar** next to the overflow menu.

**Say:**
> This is the only place Google is used. On a post in the feed there is an Add to calendar
> button. It is a per-post action, chosen by the user one post at a time. Nothing is sent to
> Google until it is clicked, and there is no background syncing.

**Checklist:** Scope Justification (user-initiated, per-action) · Clear Integration Access (the
entry point is visible on screen).

---

## Shot 3 — 0:50–1:35 · The consent screen, scopes fully expanded

This is the shot Google fails most submissions on. Do not cut it short.

**Screen, in order, without cuts:**
1. Google account chooser: pick the account.
2. If **"Google hasn't verified this app"** appears: **Advanced** → **Go to RemindIn (unsafe)**.
   Do not hide it; this is what users see today.
3. The permission screen. If any **"Show all services"** / "View all" / caret control exists,
   click it so nothing is collapsed, then hold still for 4 full seconds.
4. Read the scope string out loud before clicking anything.
5. Tick the checkbox(es), click **Continue**.

**Say (while the scope is on screen):**
> This is Google's own consent screen. RemindIn is asking for one permission:
> `https://www.googleapis.com/auth/calendar.events`, which is see, create, change and delete
> calendar events on calendars the user can access. It is requested for one purpose: to create
> the single reminder event the user asked for on that post, and to delete that same event if
> the user removes the reminder. Nothing else is requested: no email address, no profile, no
> Drive, no Gmail, and no access to the calendar as a whole.

**Checklist:** Consent Screen Visibility (expanded, readable, held) · Scope Matching (this string
must equal the Console's) · Scope Functionality (introduced here, proven in shots 4–5).

Before recording: Cloud Console → OAuth consent screen → Data access must list **exactly**
`.../auth/calendar.events`. If a second scope was ever added there, remove it; the manifest has
one scope and the video shows one.

---

## Shot 4 — 1:35–2:20 · The event, in the source account

**Screen:** the LinkedIn tab again, the button now reads **Added to calendar**. Switch to
`calendar.google.com` on the same account, **refresh**, open the new event.

**Zoomed in, show:** the title (an action from the post), the date and time, the description
containing the LinkedIn link and the deadline line, and the notification row reading **popup and
email, 10 minutes before**. The event sits on the **primary** calendar, so keep the calendar name
visible in the left rail.

**Say:**
> Back in the extension the button confirms the event exists. On the Google side, here it is on
> the primary calendar: the title is the action from the post, the description carries the link
> back to the post, and Google will send a popup and an email ten minutes before. Google sends
> the reminder, so the user does not need Chrome open.

**Checklist:** Scope Functionality, create half · Source Account Impact (the change is visible in
the user's own Google account) · Production-Ready.

---

## Shot 5 — 2:20–2:50 · Delete, proven in the source account

**Screen:** extension → library → the post's card → **Clear reminder** → confirm. Switch to
`calendar.google.com`, **hard refresh**, show the event is gone while the surrounding events are
still there, so it is clear only that one event was removed.

**Say:**
> The other half of the permission is delete. Removing the reminder in the library deletes the
> event RemindIn created, and only that event: I refresh the calendar and it is gone, while the
> other events on the calendar are untouched. The post itself stays in the library.

**Checklist:** Scope Functionality, delete half · Source Account Impact (exactly the "show the
change reflected in the source account" requirement) · Least Privilege (event-level, not
account-level).

---

## Shot 6 — 2:50–3:25 · The rest of the product, no Google involved

**Screen:** library → **Fetch all saved posts** (the saved-posts tab opens, scrolls, closes
itself, the library comes forward) → **Sync recent** → search a term → change a label → add a
note → sort newest/oldest → **Download Excel** and open the file.

**Say:**
> The library is local. One button reads the saved-posts page the user already has open, the tab
> closes itself, and the posts are stored in this browser. Search, labels, notes, sorting and the
> Excel export all run on this machine. None of this touches Google.

**Checklist:** Production-Ready (the scope belongs to a shipped feature, and the product
demonstrably works without Google) · Prohibited Data Use (the library never leaves).


---

## Shot 7 — 3:25–3:50 · Disconnect, proven at Google

**Screen:** bottom of the library → **Disconnect** → open `myaccount.google.com/permissions` and
show RemindIn is no longer listed (refresh if needed). Optionally start Add to calendar again to
show consent is asked from scratch.

**Say:**
> Disconnect revokes the grant at Google and deletes the tokens from this browser. Google's own
> permissions page no longer lists RemindIn, and the next Add to calendar asks for consent again.

**Checklist:** Data Retention & Deletion, shown rather than described · Source Account Impact for
access removal.

---

## Shot 8 — 3:50–4:05 · The published disclosures

**Screen:** `https://savedit.cyou/privacy/` — hold on the **Google user data** paragraph naming
the Google API Services User Data Policy and the Limited Use requirements, then scroll past
**Retention** and **How to delete your data**, then the homepage section **Google APIs and AI**.

**Say:**
> The same commitments are published at savedit.cyou slash privacy: what is accessed, what it is
> used for, who it is shared with, how it is protected, how long it is kept, and how to delete
> it, plus the affirmative Limited Use statement. Earlier releases were published as SavedIn,
> which is why the Cloud project carries that name.

**Checklist:** Privacy Policy Disclosures (all five rows, pointed at on screen) · Limited Use
Compliance Statement · the name difference, explained by you rather than discovered by the
reviewer.

---

## Shot 9 — 4:05–4:20 · Close

**Say:**
> One scope, `calendar.events`, requested only when the user clicks Add to calendar, used only to
> create and delete that one event, with the creation and the removal both shown on the Google
> side. Thank you.

---

## Contingency lines

- **No "unverified app" warning** (account is an approved test user): say nothing about it and
  continue to the permission screen. Never fake the warning.
- **No "Show all services" control**: with a single scope there may be nothing to expand. Zoom to
  125% so the one scope line fills the frame and hold 4 seconds instead.
- **The deadline read is down**: the event falls back to 24 hours out. Say "the event is created
  from the post either way" and continue; do not retry on camera.
- **Library already has the post**: use a clean profile so Fetch all saved posts is a first run.
- **Event already existed** when Add to calendar is clicked: the button reads *Added to calendar*.
  Remove it first with the Shot 5 flow so Shot 4 shows a fresh creation.

## Do not say

- "It can't read your calendar." The scope permits listing; the app simply never does. Say "the
  extension only ever creates and deletes the one event it made."
- "Nothing ever leaves your browser." The chosen post's text goes to the Worker and Groq, and the
  event goes to Google. Say "the library stays in the browser; only what you ask for leaves."
- "We delete the post for you." No such action exists in the code.
- "Fully Google-verified." Not yet: this video is the request.
- Any user count, revenue, or figure you cannot show on screen.

## Pre-record checklist

- [ ] Upload as YouTube **Unlisted** or **Public**; *Private will be rejected.*
- [ ] English, clear audio, 1080p, cursor visible throughout.
- [ ] Clean Chrome profile: no bookmarks bar, no other extensions, no personal tabs, no
      notification pop-ups, no second Google account signed in.
- [ ] Same Google account in the extension and in the calendar tab.
- [ ] Console → Data access lists one scope, matching `manifest.json` line 15 exactly.
- [ ] Consent screen app name reads **RemindIn**; publishing status **In Production**.
- [ ] Privacy policy URL exactly `https://savedit.cyou/privacy/`; `savedit.cyou` in Authorized
      Domains.
- [ ] Watch the recording once at 1× and confirm all five proofs: scope expanded and readable,
      event created in Calendar, event deleted in Calendar, disconnect gone at Google, library
      still local.

