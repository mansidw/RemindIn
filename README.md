# RemindIn

Link to the extension directly - https://chromewebstore.google.com/detail/remindin/afnklbkjifkbjmnmelbicpoobhhbnhln?authuser=0&hl=en-GB

RemindIn is a Chrome extension that keeps your LinkedIn posts in this browser, lets you file them under labels, and reminds you once about a job, hackathon, or competition you meant to come back to.

LinkedIn’s own Save and RemindIn’s library are separate. A post can sit in RemindIn even when you never click Save on LinkedIn.

To run it while developing, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select this folder.

## Features

- **Library** — The toolbar icon opens RemindIn. The main screen lists your labels. Open a label to see its posts, or switch to **All posts**.
- **Search** — The search box matches post text, hashtags, and the author’s name.
- **Sort by date saved** — The sort button next to the Labels/All posts switch flips the library between newest saved first and oldest saved first. The bars swap ends and the tooltip on the button says which order is showing. LinkedIn does not print when a post was saved, so RemindIn takes the date from the order of your saved list as it reads it: the top card is the most recently saved. The choice is remembered in this browser.
- **Fetch all saved posts** — Opens your LinkedIn saved-posts page, scrolls it, and stores each card: author, headline, text, hashtags, and link.
- **Sync recent** — A shorter pass over the latest saved posts. It adds what it sees and does not remove older posts.
- **Labels** — Create, rename, and delete labels. Each post can use a label you already have, or a new one. Deleting a label leaves the posts in the library as unlabeled.
- **Save on LinkedIn** — Clicking Save on a LinkedIn post opens a RemindIn panel. Pick a label or create one, then add a short note about why the post is worth keeping. You can close the panel without choosing a label.
- **Add to calendar on the feed** — Every post on the LinkedIn feed has an **Add to calendar** button, just left of the **···** menu. This does not use LinkedIn’s Save. The post is filed under a label named **Added to calendar**, which RemindIn creates the first time you need it. If that post already has another label, the other label stays. The button belongs to the feed only: a post opened on LinkedIn’s single-post page, which **Open on LinkedIn** in the library opens, does not get one.
- **One Google Calendar reminder** — RemindIn reads the post, decides whether it is a job, hackathon, competition, or something else, and looks for a deadline date. The first time, Chrome asks you to sign in with Google and allow Calendar access. Later clicks reuse that sign-in. RemindIn then creates one event on that account’s primary calendar. The event name is a short action from the post, such as “Apply at Stripe” or “Register for HackMIT”, rather than the person who posted it. If the post has a future deadline, the event is a day before that deadline, so the reminder arrives while there is still time to act; a deadline less than a day away keeps the deadline itself. If it has no date, or the date has already passed, the event is 24 hours from when you add it. The message then says only when the reminder is, and does not say that a date was missing. Google sends a popup and an email 10 minutes before the event, so the browser does not have to stay open. The event description starts with a line saying it was added by RemindIn, so the reminder email and the Calendar entry are recognisable.
- **Download Excel** — **Download Excel** on the library page saves every stored post as an `.xlsx` file on this computer. Columns include author, headline, post text, hashtags, label, note, calendar event name, deadline, reminder, and the LinkedIn link. The file is built in the browser.
- **Local storage** — Posts, labels, and reminders stay in this browser. The library reads that store and does not call LinkedIn on its own.

## User journey

### Set it up

1. Clone or download this repository.
2. Open Chrome or Brave and go to `chrome://extensions/`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select this folder.
5. Point the extension at a proxy Worker. **The Worker is not in this repository.** It holds the Groq key and the Google client secret, so neither sits in this folder. The checked-in value in `proxy.js` is the maintainer’s Worker, which works as it is; if you run your own copy, deploy your own Worker and put its URL there instead. A Worker of your own has to do three things the extension expects: check the Google token it is handed, add the client secret to the token exchange at `/auth/google`, and forward post text to Groq at `/api/parse-post`. Reading a deadline needs a Google sign-in, because the Worker only spends Groq quota for a user whose token it has checked.
6. Connect Google Calendar once. In [Google Cloud Console](https://console.cloud.google.com/), create a project, enable the Google Calendar API, and configure the OAuth consent screen. Add the Gmail account you will test with as a test user. Create an OAuth client of type **Web application**. Under Authorized redirect URIs, add `https://<extension-id>.chromiumapp.org/` using the ID shown for RemindIn on `chrome://extensions/`, including the final slash. Paste that client ID into `oauth2.client_id` in `manifest.json`. Set the client secret on the Worker instead of in this folder: `npx wrangler secret put REMINDIN_GOOGLE_CLIENT_SECRET`, run inside your Worker project. The Worker needs a Groq API key set the same way. The extension never sees either value. A Chrome Extension client uses a custom redirect scheme that Google now rejects.
7. Reload the extension, then refresh any LinkedIn tab that was already open. An already-open LinkedIn tab keeps the previous copy of RemindIn until you refresh it.

### Bring in posts you already saved on LinkedIn

1. Sign in to LinkedIn in that browser.
2. Click the RemindIn icon.
3. Click **Fetch all saved posts**.
4. Leave that LinkedIn tab open until the corner panel says the pass is done. Do not scroll or click that page while it runs: RemindIn scrolls it for you, and stray clicks can make it skip posts. Use another tab instead; this one only has to stay open.
5. When the pass ends, that tab closes itself and the library comes to the front. Posts that have no label yet are under **Unlabeled**.

**Sync recent** checks the top of the saved-posts list. After the first full fetch, that button stays the everyday action and the longer one is labeled **Scan entire list**. It uses the same panel, the same rule, and the same ending: leave that page alone until the panel says it is done, then it closes itself. Only a finished full fetch can mark posts that never appeared as no longer saved. An hourly nudge can suggest a sync. It does not scrape in the background.

Posts you added with **Add to calendar** or **Reminder set** are kept even if they never appear on LinkedIn’s saved-posts page.

### File a post while you save it on LinkedIn

1. On LinkedIn, open the **···** menu on a post and click **Save**.
2. RemindIn opens a panel: **Save to a label**.
3. Choose a label, or create one, then write a short note and click **Save label**.
4. Or click **Add to calendar**. The first time, sign in with Google and allow Calendar access. The post is stored under **Added to calendar**, and the event is added to that Google Calendar. You can still pick a different label afterward.
5. If you decline the Google sign-in, the button still does something useful: RemindIn sets a reminder this browser shows, and files the post under **Reminders in this browser**.

Closing the panel without either action leaves LinkedIn’s own Save as it is. RemindIn does not file that post.

### Add a feed post without saving it on LinkedIn

1. On the LinkedIn home feed, click **Add to calendar** on the post.
2. The button changes to **Connecting Google Calendar…**, then **Reading the post…**, then **Added to calendar**.
3. RemindIn stores the post under **Added to calendar** and creates the Google Calendar event. The event description includes the link back to the post.
4. If the Google sign-in is declined, the button ends at **Reminder set** instead. The post goes under **Reminders in this browser**, and this browser shows the reminder.
5. Click **Added to calendar**, or **Reminder set**, again on that same page if you want the reminder removed. The post stays in the library.

Scroll away and the button can say **Add to calendar** again. The stored post is still one row, keyed by the post’s LinkedIn id. Adding it again replaces the previous event.

### See the reminder on Google Calendar

1. Open Google Calendar for the account you signed in with.
2. The event title is the short action from the post, such as “Apply at Stripe”. If the post had a future deadline, the event is a day before the end of that day, so the reminder comes before the deadline. Otherwise it is 24 hours after you clicked **Add to calendar**.
3. Google reminds you 10 minutes before the event, by popup and by email.
4. Open the event to get the LinkedIn link.

### Disconnect Google Calendar

The library page ends with a line that says whether Google Calendar is connected. **Disconnect** on that line asks for a second click, then revokes RemindIn’s access at Google and forgets the tokens in this browser, so the next **Add to calendar** asks you to sign in again. Events already on your calendar stay there, and Google keeps sending their reminders. If the revoke request cannot reach Google, the tokens are still deleted here, and the message points at Google Account permissions so the grant can be removed by hand.

### If you do not connect Google Calendar

Declining the Google sign-in does not lose the reminder. RemindIn keeps the reminder time in the library and this browser shows the reminder itself, as a Chrome notification. Clicking the notification opens the post.

Chrome wakes RemindIn at the reminder time with an alarm. If Chrome was closed at that moment, RemindIn shows the reminder the next time you open a LinkedIn tab. Without a Google account RemindIn cannot read the deadline from the post, so that reminder is set 24 hours ahead. There is no Google popup or email in this case, because no event exists.

### Come back later

1. Click the RemindIn icon.
2. Open **Added to calendar**, or any other label, or **All posts**.
3. Click a post card to change its label, edit the note, or remove the deadline. Removing the deadline also deletes the Google Calendar event.
4. Use **New label** to add a label. **Edit** on a label renames it or deletes it. Deleted labels do not delete posts.
5. Click **Download Excel** to save the whole library as a spreadsheet. An empty library does not create a file.

## How it is built

- `manifest.json` — Extension configuration. The toolbar icon opens the library. No `tabs` permission: clicking the icon finds an open library tab with `chrome.runtime.getContexts` (Chrome 116+), and an older Chrome just gets a new tab.
- `dashboard.html`, `dashboard.js`, `dashboard.css` — Library, labels, post cards, and the Excel download.
- `excel.js` — Builds the `.xlsx` file in the browser.
- `content.js` — Scrolls the saved-posts page and reads each card.
- `save-prompt.js` — The Save panel, and the **Add to calendar** button on the feed.
- `content.css` — Styles for the progress panel, the save panel, and the feed button.
- `background.js` — Stores posts, opens the library, signs in to Google, creates or removes the Calendar event, and raises the browser reminder when Calendar is not connected.
- `db.js` — IndexedDB store used by the service worker and the library page.
- `deadline.js` — How a deadline is described in the library and the panel.
- `llm.js` — Asks the proxy Worker to read the deadline from the post, sending the Google token from the Calendar sign-in.
- `proxy.js` — The proxy Worker URL, and the only place a Worker address is set. The Groq key and the Google client secret live on that Worker, not in this folder. The Worker itself is not part of this repository; step 5 lists what it has to do. The published one also pins the Groq model, so a client cannot ask for an expensive one.
- `images/icon16.png`, `images/icon48.png`, `images/icon128.png` — Toolbar and notification icons.

## Notes

- You must be logged in to LinkedIn to fetch saved posts or use the feed button.
- Reading a deadline needs a Google sign-in, because the proxy Worker checks the token before it sends anything to Groq. Filing posts under labels and fetching your saved posts work without signing in to Google.
- The post text goes to the proxy Worker on Cloudflare, which forwards it to Groq. Your Google token goes to the Worker to be checked, never to Groq, and your library stays in this browser.
- Posts and labels are stored only in this browser.
- A full fetch stops after several scrolls in a row add nothing new, or after a fixed number of scrolls. It does not receive a complete count from LinkedIn.
- A finished pass closes its own LinkedIn tab and brings the library forward, because that page is left scrolled to the end and can stop answering. A pass that finds no posts keeps the tab open, so its message can be read.
- The first fetch can take several minutes. Sync recent is shorter and only covers the top of the list.
- After you reload the extension, refresh LinkedIn tabs that were already open. Until you do, the feed button cannot reach RemindIn and says so.
- Add to calendar uses the Google account you approve the first time. A later click does not ask you to sign in again unless that access is revoked.
- The event is on your primary Google Calendar. Google’s own reminder settings deliver the popup and the email.
- Without that Google account the reminder is a Chrome notification from this browser. It arrives while Chrome is running, or at the next start or LinkedIn tab if Chrome was closed at that time.

## License

MIT License — Feel free to modify and use as you like. The full text is in [`LICENSE`](LICENSE).

Copyright (c) 2026 Mansi Dwivedi.

That grant covers the code. The RemindIn name and icon are not part of it, so a fork should ship under its own name.

