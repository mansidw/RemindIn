# SavedIn

SavedIn is a Chrome extension that keeps your LinkedIn posts in this browser, lets you file them under labels, and reminds you once about a job, hackathon, or competition you meant to come back to.

LinkedIn’s own Save and SavedIn’s library are separate. A post can sit in SavedIn even when you never click Save on LinkedIn.

## Features

- **Library** — The toolbar icon opens SavedIn. The main screen lists your labels. Open a label to see its posts, or switch to **All posts**.
- **Search** — The search box matches post text, hashtags, and the author’s name.
- **Fetch all saved posts** — Opens your LinkedIn saved-posts page, scrolls it, and stores each card: author, headline, text, hashtags, and link.
- **Sync recent** — A shorter pass over the latest saved posts. It adds what it sees and does not remove older posts.
- **Labels** — Create, rename, and delete labels. Each post can use a label you already have, or a new one. Deleting a label leaves the posts in the library as unlabeled.
- **Save on LinkedIn** — Clicking Save on a LinkedIn post opens a SavedIn panel. Pick a label or create one, then add a short note about why the post is worth keeping. You can close the panel without choosing a label.
- **Add to calendar on the feed** — Every post on the LinkedIn feed has an **Add to calendar** button, just left of the **···** menu. This does not use LinkedIn’s Save. The post is filed under a label named **Added to calendar**, which SavedIn creates the first time you need it. If that post already has another label, the other label stays.
- **One reminder** — SavedIn reads the post, decides whether it is a job, hackathon, competition, or something else, and looks for a deadline date. It then sets one browser reminder. Right now that reminder fires 30 seconds later, so it can be tested quickly. Each post is reminded only once.
- **The notification** — The title and message name the role and the company, or the competition or hackathon and who is running it. If the post names several companies, the notification lists the first three and adds “and more” when there are others. The person who posted is not used as the title. Clicking the notification opens the post.
- **The reminder does not need LinkedIn** — Chrome or Brave has to be running. You can be on another site or in another app. If the browser was fully quit, a reminder that already came due appears the next time the browser starts, still only once.
- **Local storage** — Posts, labels, and reminders stay in this browser. The library reads that store and does not call LinkedIn on its own.

## User journey

### Set it up

1. Clone or download this repository.
2. Open Chrome or Brave and go to `chrome://extensions/`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select this folder.
5. Put a free Groq key in `groq-key.js` as `SAVEDIN_GROQ_KEY`. Get one from [Groq’s console](https://console.groq.com/keys). That file stays on this machine. People using a finished extension do not paste a key.
6. Reload the extension, then refresh any LinkedIn tab that was already open. An already-open LinkedIn tab keeps the previous copy of SavedIn until you refresh it.

### Bring in posts you already saved on LinkedIn

1. Sign in to LinkedIn in that browser.
2. Click the SavedIn icon.
3. Click **Fetch all saved posts**.
4. Leave that LinkedIn tab open until the corner panel says the fetch is done.
5. Come back to the library. Posts that have no label yet are under **Unlabeled**.

**Sync recent** checks the top of the saved-posts list. Only a finished full fetch can mark posts that never appeared as no longer saved. An hourly nudge can suggest a sync. It does not scrape in the background.

Posts you added only with **Add to calendar** are kept even if they never appear on LinkedIn’s saved-posts page.

### File a post while you save it on LinkedIn

1. On LinkedIn, open the **···** menu on a post and click **Save**.
2. SavedIn opens a panel: **Save to a label**.
3. Choose a label, or create one, then write a short note and click **Save label**.
4. Or click **Add to calendar** and close the panel. The post is stored under **Added to calendar**, and the reminder is set. You can still pick a different label afterward.

Closing the panel without either action leaves LinkedIn’s own Save as it is. SavedIn does not file that post.

### Add a feed post without saving it on LinkedIn

1. On the LinkedIn home feed, click **Add to calendar** on the post.
2. The button changes to **Reading the post…**, then **Added to calendar**.
3. SavedIn stores the post under **Added to calendar** and sets the one reminder.
4. Click **Added to calendar** again on that same page if you want the reminder removed. The post stays in the library.

Scroll away and the button can say **Add to calendar** again. The stored post is still one row, keyed by the post’s LinkedIn id. A second click does not create a second reminder.

### Get the reminder and open the post

1. Keep the browser running. A LinkedIn tab is not required.
2. About 30 seconds after you add the post, a desktop notification appears.
3. For a job, the title looks like **SDE 2 at Company A**. Several companies look like **SDE 2 at Amazon, Google, Microsoft and more**.
4. Click the notification. The post opens in a new tab.

A post that was already reminded will not notify you again. Add a different post when you want to test another notification.

### Come back later

1. Click the SavedIn icon.
2. Open **Added to calendar**, or any other label, or **All posts**.
3. Click a post card to change its label, edit the note, or remove the deadline before the reminder has been sent.
4. Use **New label** to add a label. **Edit** on a label renames it or deletes it. Deleted labels do not delete posts.

## How it is built

- `manifest.json` — Extension configuration. The toolbar icon opens the library.
- `dashboard.html`, `dashboard.js`, `dashboard.css` — Library, labels, and post cards.
- `content.js` — Scrolls the saved-posts page and reads each card.
- `save-prompt.js` — The Save panel, and the **Add to calendar** button on the feed.
- `content.css` — Styles for the progress panel, the save panel, and the feed button.
- `background.js` — Stores posts, opens the library, schedules the one reminder, and shows the notification.
- `db.js` — IndexedDB store used by the service worker and the library page.
- `deadline.js` — How a deadline is described in the library and the panel.
- `llm.js` — Asks Groq to read the deadline and write the notification.
- `groq-key.js` — The Groq key for this copy of the extension. It is not committed.
- `images/savedin_icon.png` — Toolbar and notification icon.

## Notes

- You must be logged in to LinkedIn to fetch saved posts or use the feed button.
- Posts and labels are stored only in this browser.
- A full fetch stops after several scrolls in a row add nothing new, or after a fixed number of scrolls. It does not receive a complete count from LinkedIn.
- The first fetch can take several minutes. Sync recent is shorter and only covers the top of the list.
- After you reload the extension, refresh LinkedIn tabs that were already open.
- The 30-second reminder is the current testing delay. Each post is still reminded only once.

## License

MIT License — Feel free to modify and use as you like.
