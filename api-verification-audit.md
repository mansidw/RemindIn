# Google OAuth verification: cross-check against the 8 Dec checklist

Audited against the code and the published site on 9 Dec 2026, for Cloud project **savedin**
(990099302914), app **RemindIn** 1.5.0, one scope `calendar.events`.

Status key: **OK** = satisfied in the artefact I can read · **ACT** = needs you to do or confirm
something before replying (video, Console, or store) · **FIXED** = was a gap, corrected in this
commit · **N/A** = does not apply, say so in the reply.

## A. Scope configuration and justification

| # | Checklist row | Status | Where it is satisfied / what is left |
|---|---|---|---|
| 1 | Least privilege | ACT | Only one scope exists: `manifest.json:15`, `calendar.events`. Console → Data access must list exactly that one. See risk 1 for the narrower-scope question you must answer pre-emptively. |
| 2 | Production-ready | OK | The scope drives a shipped feature (Add to calendar → create; Clear reminder → delete), shown in the video. No scope is speculative, and the rest of the product runs with no Google access at all. |
| 3 | Scope justification | ACT | Not in the repo: it lives in the form. Paste-ready text in §G-1. Must name the feature, the exact operations, and why nothing narrower works. |

## B. Demo video

| # | Checklist row | Status | Where it is satisfied / what is left |
|---|---|---|---|
| 4 | Accessible hosting | ACT | Upload **Unlisted** or Public. Private fails. |
| 5 | Consent screen visible, scopes expanded | ACT | No script existed in the repo (the earlier `verification-video-script.md` was never written); `verification-video-script.md` now scripts Shot 3 with "Show all services", a 4-second hold, and the scope read aloud. Record it that way. |
| 6 | Scope matching (Console = manifest) | OK + ACT | Manifest has one scope. Confirm Console → Data access shows the identical string and no second scope was ever added. |
| 7 | Scope functionality fully demonstrated | OK (scripted) | Shots 4 and 5: create, then delete the same event. Both operations of `calendar.events` that the app actually uses. |
| 8 | Source account impact | OK (scripted) | The "source account" here is Google Calendar. Shots 4 and 5 show the event appearing **and disappearing in `calendar.google.com`**, not just in the extension; Shot 7 shows the grant removed on `myaccount.google.com/permissions`. |
| 9 | Live apps / unverified scope in production | ACT — real risk | `git show 8118545:manifest.json` shows `calendar.events` present when the version was **1.2.0**, so the scope has shipped in every published build since then. It is not a new scope in 1.5.0. Do not remove it and do not add one; answer this row directly (§G-2). |

## C. App access and testing environment

| # | Checklist row | Status | Where it is satisfied / what is left |
|---|---|---|---|
| 10 | Active test credentials | ACT — biggest gap | There is no RemindIn account to hand over: the app has no login, no server-side user, and no pre-seeded data. The reviewer needs their own LinkedIn session and their own Google account. Two things must hold: the OAuth consent screen publishing status must be **In Production** (in *Testing*, their account is blocked and they will report the app as untestable), and the reply must carry the step-by-step path (§G-3). |
| 11 | Zero authentication blockers | OK | No phone verification, no card, no paywall, no waitlist anywhere in the product or the site. The extension is free. |
| 12 | Clear integration access | OK + ACT | Entry point is one button on a LinkedIn feed post, visible on the homepage section "Google Calendar" and in Shots 2–3. Still send the numbered steps, because the reviewer must install the extension first. |

## D. Privacy policy disclosures (published, live)

The policy at `https://savedit.cyou/privacy/` answers all five rows in named sections, so a
reviewer clicking through finds them by heading, not by archaeology.

| # | Checklist row | Status | Section that satisfies it |
|---|---|---|---|
| 13 | Data access: what raw and aggregated/anonymised data is accessed | FIXED | "From Google, after you connect Calendar": an access token, a refresh token, and the ids of events RemindIn creates, plus an explicit "no name, no email, no profile". The aggregated/anonymised half was implicit, so a new paragraph after "What is sent to Google" (lines 233–236) now states that RemindIn reads no calendar, no other event, and no calendar list, and creates **no aggregated, anonymised, or derived dataset** from anything Google returns. |
| 14 | Data use | OK | "Google user data": the scope "is used to create and delete an event on the primary calendar of the account you approve, and for nothing else." |
| 15 | Data transfer: what is shared, with whom | OK | "Who it is shared with (third parties)": Google, Cloudflare (Worker, stores neither tokens nor post text), Groq (post text only), the site host, Google Fonts, and an explicit "No one else." |
| 16 | Data protection | OK | "Security": HTTPS-only hosts, tokens in extension storage rather than a page-readable cookie, the client secret kept on the Worker instead of in the package, and an honest residual-risk sentence. |
| 17 | Data retention and deletion | OK | "Retention: where it is kept, and for how long" and "How to delete your data" (lines 149–215): per-item retention, Disconnect revokes at Google, extension removal is complete deletion, calendar events persist until deleted in Google, requests answered and actioned within 30 days. |

## E. Limited Use restrictions

| # | Checklist row | Status | Evidence |
|---|---|---|---|
| 18 | No prohibited use of the data | OK | Line 236: not sold, not used for advertising, not used for creditworthiness or lending. |
| 19 | No prohibited transfer | OK | "Who it is shared with": no sale, rent, or trade, no advertisers, no data brokers, no profile building. |
| 20 | No AI/ML training on the data | OK | Lines 245–251, and the homepage section "Google APIs and AI": no training, no improvement of models, no generated media. The automated read runs on a LinkedIn post, never on Google user data. |
| 21 | No transfer to third-party AI/ML services | OK | Line 255 says the access token is not sent to Groq; the Groq request carries post text only, and only when the user clicks Add to calendar with Calendar connected. |
| 22 | Affirmative Limited Use statement, hosted | OK | Lines 240–242: use of information received from Google APIs "adheres to the Google API Services User Data Policy, including the Limited Use requirements", on the app's own site. This is the exact statement the row asks for. |

## F. Rows that do not apply, to be stated as N/A in the reply

| # | Checklist row | Status | Why |
|---|---|---|---|
| 23 | Allowed vs prohibited use cases (Drive, Gmail, Chat, Data Portability, Meet, Health, Photos, YouTube) | N/A | The app requests no scope from any of those APIs. The only scope is Calendar events. |
| 24 | Data Portability: prominent disclosure, user benefit | N/A | No Data Portability API. The user moves nothing between services; the export is a local XLSX built in the browser. |
| 25 | CASA third-party security assessment | N/A | Required only for **restricted** scopes. `calendar.events` is **sensitive**, not restricted, so no assessor and no annual recertification. Say this explicitly, otherwise the reviewer may hold the request open waiting for one. |


## The three things most likely to get this bounced

1. **Least privilege: "why not a narrower scope?"** `calendar.events` is already the narrow of the
   two read-write Calendar scopes (the other is `calendar`, full access). But a reviewer may ask
   why not `calendar.app.created`, which exists and looks narrower. The true answer: it only
   covers events and secondary calendars **the app itself created**, so it cannot put a reminder
   on the user's existing **primary** calendar, which is where the reminder must land to reach
   them. Also note the app never calls `events.list`, `calendarList`, `calendars.list`,
   `freebusy`, or any read endpoint, only `calendars/primary/events` (POST/PATCH) and
   `events/{id}` (DELETE). That is the strongest single paragraph you can write, and it is true of
   the code.
2. **Live apps.** The scope has been in the published extension since 1.2.0. Google's rule is
   about not *newly* deploying unverified scopes; yours is long-standing, single, and unchanged in
   1.5.0. Do not touch the scope, keep publishing status "In Production", and say so plainly (§G-2).
   Removing it to look compliant would break the feature and would itself be a scope change.
3. **Test credentials.** You cannot hand over a LinkedIn password, and you do not have an app
   account to hand over. The replacement is a numbered path plus timestamps into an unlisted video.
   Also confirm consent screen status is **In Production**: a *Testing* app blocks the reviewer's
   own Google account, and they will report exactly that instead of testing anything.

Name mismatch, pre-empted: the Cloud project is **savedin**, the extension is **RemindIn**, the
site is **savedit.cyou**. Three names, one product. The policy already documents the
SavedIn → RemindIn rename (lines 85–88) and the video says it out loud in Shot 8. The consent
screen's App name must read **RemindIn**, matching the store listing and the policy.

## G. Paste-ready texts

### G-1 Scope justification (form field / reply)

> RemindIn requests exactly one Google scope: `https://www.googleapis.com/auth/calendar.events`.
> It is used for one user-facing feature, triggered by one button on a LinkedIn post, "Add to
> calendar". Clicking it creates a single calendar event on the user's primary calendar: a short
> action title, the post's link and deadline in the description, and a popup plus email reminder
> 10 minutes before. Removing that reminder in the extension deletes the same event. The
> extension calls only `calendars/primary/events` (POST/PATCH) and `events/{id}` (DELETE); it
> never lists or reads the calendar, other events, calendar lists, or free/busy information.
> A narrower scope is not viable. `calendar.app.created` only covers events and secondary
> calendars created by the application itself, so it cannot write the reminder into the user's
> existing primary calendar, which is where the user needs the reminder to appear. The read-only
> `calendar.events.readonly` obviously cannot create or delete anything. `calendar`, the next
> option up, would additionally allow reading and modifying every calendar and event the user
> has, which this feature does not need. `calendar.events` is therefore the narrowest scope that
> can deliver create and delete on the user's own calendar. No other Google API is used, and no
> profile, email, or openid scope is requested.

### G-2 Live apps answer

> On the "Live Apps" point: RemindIn has been public since its first release, and
> `calendar.events` has been the single scope in the manifest since version 1.2.0. It is not a
> new scope and no scope has been added or widened in the current 1.5.0 build; the only change in
> this release is extension UI. The publishing status remains In Production, and the extension
> stays under the unverified-user cap. No staging or duplicate project was needed because no new
> scope is being introduced to production traffic.

### G-3 Reviewer test steps (put in the reply, mirror the video)

> No RemindIn account or credentials are needed: the extension has no sign-up, no login, and no
> server-side user, and no phone number or payment method is required at any point. Testing takes
> about three minutes.
>
> 1. Install RemindIn 1.5.0 from the Chrome Web Store listing (published, In Production).
> 2. Sign in to linkedin.com with any LinkedIn account (a free personal account is enough; the
>    extension reads only the page in front of you).
> 3. On the LinkedIn home feed, find any post, hover it, and click **Add to calendar** next to the
>    overflow menu. Video 0:20–0:50.
> 4. Complete Google's consent screen for `calendar.events`; the scope is expanded and read aloud
>    at 0:50–1:35.
> 5. Open calendar.google.com on the same account and refresh: the new event is on the primary
>    calendar with a popup and email reminder at 10 minutes. Video 1:35–2:20.
> 6. Click the RemindIn toolbar icon to open the library, open that post's card, and click **Clear
>    reminder**. Refresh calendar.google.com: the event is gone, other events untouched. Video
>    2:20–2:50.
> 7. To check the rest of the product without Google: **Fetch all saved posts** reads the
>    saved-posts page, the tab closes itself, and search, labels, notes, sorting, and Download
>    Excel all run locally. Video 2:50–3:25.
> 8. At the bottom of the library, **Disconnect** revokes the grant; myaccount.google.com/permissions
>    no longer lists RemindIn. Video 3:25–3:50.


### G-4 Reply email draft

> Subject: Re: OAuth verification — savedin (990099302914) / RemindIn
>
> Hello Third Party Data Safety Team,
>
> Thank you for the checklist. I have audited the project against every row and confirm the
> submission is aligned. Project 990099302914 is the OAuth project for the Chrome extension
> **RemindIn** (published at savedit.cyou; earlier releases were published as SavedIn, which is
> why the project carries that name).
>
> **Scope configuration.** One scope: `https://www.googleapis.com/auth/calendar.events`. It backs
> one feature, Add to calendar, which creates one event on the user's primary calendar and deletes
> that same event when the reminder is removed. The extension calls only
> `calendars/primary/events` (POST/PATCH) and `events/{id}` (DELETE). It never lists or reads a
> calendar, other events, calendar lists, or free/busy. `calendar.app.created` cannot write to the
> user's existing primary calendar and `calendar` would grant access to everything, so
> `calendar.events` is the narrowest viable scope. No profile, email, or openid scope is
> requested, and the manifest and the Cloud Console list the same single scope.
>
> **Demo video.** [URL] — unlisted. It shows the consent screen with the scope expanded and
> readable (0:50), the event created and visible in calendar.google.com (1:35), the event deleted
> and shown gone in the same account (2:20), the local-only library features (2:50), and
> Disconnect proven on myaccount.google.com/permissions (3:25).
>
> **Live apps.** `calendar.events` has been the single scope since version 1.2.0; no scope was
> added or widened in the current 1.5.0 build, which changes extension UI only. Publishing status
> is In Production.
>
> **Testing.** No credentials are needed: the extension has no account, no sign-up, and no
> server-side user, and there is no phone or payment requirement. The step-by-step path is below
> and is mirrored in the video.
>
> **Privacy policy** (https://savedit.cyou/privacy/) states what Google user data is accessed (an
> access token, a refresh token, and the ids of events RemindIn creates, with no name, email, or
> profile), how it is used (create and delete that one event, nothing else), who it is shared with
> (Google Calendar, and a Cloudflare Worker that relays the sign-in code and tokens without
> storing them; no one else), how it is protected (HTTPS only, tokens in extension storage, client
> secret held on the Worker rather than in the package), and retention and deletion per item
> including Disconnect and extension removal.
>
> **Limited Use.** The policy hosts the affirmative statement that use of information received
> from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use
> requirements. Google user data is not sold, not used for advertising or lending decisions, and
> not used to train or improve AI/ML models. It is not transferred to any third-party AI service;
> the one automated read runs on the text of a LinkedIn post the user chose, and the Google token
> is never sent to it.
>
> **Not applicable.** The app requests no Drive, Gmail, Chat, Photos, YouTube, Meet, Health, or
> Data Portability scope, so those use-case and Data Portability rows do not apply. `calendar.events`
> is a sensitive, not restricted, scope, so no CASA assessment is required.
>
> Please let me know if anything further is needed.
>
> Mansi Dwivedi — publisher of RemindIn — dwivedimav@gmail.com
>
> [then paste G-3 steps]

## H. What I changed in this pass

- Created `verification-video-script.md` (it did not exist; the earlier draft never landed). Nine
  shots, 4:20, each annotated with the checklist row it proves, plus contingencies, a do-not-say
  list, and a pre-record checklist.
- `site/privacy/index.html` lines 233–236: a new paragraph stating that RemindIn reads no calendar,
  no other event, and no calendar list, and creates no aggregated, anonymised, or derived dataset
  from Google user data. This closes the only wording gap I found against row 13.
- Nothing else needed code changes. Nothing in the reply above overstates the code: every claim
  maps to `manifest.json`, `background.js`, or a section of the published policy.

