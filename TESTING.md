# SavedIn — Local Tester Guide

Thanks for helping test SavedIn. This guide covers loading the unpacked extension and checking its main features in Chrome or Brave.

## Before you share or install it

- Use a current copy of the project and **select the project root folder** (the one containing `manifest.json`) when loading the extension.
- Deadline reading and reminder text come from the SavedIn proxy Worker, so you do not paste any API key. The checked-in `proxy.js` points at the maintainer's Worker. If you are running your own copy, deploy `savedin_proxy/` and put your Worker URL in `proxy.js`.
- Deadline reading needs a Google sign-in. The Worker checks the Google token before it sends the post to Groq, so testers must click **Add to calendar** once and approve Calendar access before the deadline button will work.
- Never put a Groq key or a Google client secret in this folder. They belong on the Worker as secrets: `npx wrangler secret put SAVEDIN_GROQ_KEY` and `npx wrangler secret put SAVEDIN_GOOGLE_CLIENT_SECRET`, run inside `savedin_proxy/`.
- LinkedIn post text used for deadline detection is sent to the proxy Worker on Cloudflare and forwarded to Groq. Please test with posts you are comfortable sending to those services.
- Add to calendar also needs a Google OAuth client. In Google Cloud Console, enable the Google Calendar API, set the consent screen to **External**, and add your Gmail address as a test user. An Internal consent screen blocks personal Gmail with `org_internal`. Create an OAuth client of type **Web application**. Add one Authorized redirect URI: `https://<extension-id>.chromiumapp.org/`, where `<extension-id>` is the ID shown on `chrome://extensions` or `brave://extensions`. Keep the final slash. Put that client ID in `oauth2.client_id` in `manifest.json`, and put the matching client secret on the Worker with `npx wrangler secret put SAVEDIN_GOOGLE_CLIENT_SECRET`. The first **Add to calendar** click asks you to sign in with Google and allow Calendar access. Later clicks reuse that sign-in. A Chrome Extension client is not enough: Google rejects its custom redirect scheme.

## Install the unpacked extension

1. Unzip the tester package to a folder on your computer.
2. In Chrome, open `chrome://extensions/`. In Brave, open `brave://extensions/`.
3. Turn on **Developer mode**, choose **Load unpacked**, and select the extracted project root folder.
4. Sign in to LinkedIn in the same browser. Refresh any LinkedIn tabs that were already open before loading or reloading SavedIn.
5. Pin SavedIn from the browser’s Extensions menu if you want quick access. Click its toolbar icon to open the library.

Posts, labels, and reminder status are stored in that browser profile, not in a shared SavedIn account. Removing the extension or clearing browser data may remove the test library.

## Feature walkthrough and live checks

### 1. Open the library and manage labels

- Click the SavedIn toolbar icon. Check the **Labels** and **All posts** views and the post/label/unlabeled counters.
- Choose **New label**, create a label, then use its **Edit** control to rename it or delete it. Deleting a label should leave its posts in the library as unlabeled.
- Open a post card to change its label, edit its note, open its LinkedIn post, or remove its deadline. Removing the deadline also removes the Google Calendar event.

**Expected:** The library updates in the current browser. Search should match post text, author names, and hashtags.

### 2. Fetch saved LinkedIn posts

- From the library, choose **Fetch all saved posts**. SavedIn opens LinkedIn’s saved-posts page and reads the cards it can load as it scrolls.
- Keep that tab open until the progress panel says the fetch is complete. A first full fetch can take a few minutes.
- Return to the library and check **Unlabeled** or **All posts**. Try **Sync recent** separately; it checks only the top/recent portion and does not remove older entries. After a finished full fetch, the longer button reads **Scan entire list**.

**Expected:** Captured cards show available author, headline, text, hashtags, and a link. LinkedIn may change its page structure, so some cards or fields may not be captured. Fetching happens only when requested; it is not a background scrape.

### 3. File a post from LinkedIn’s Save menu

- On a LinkedIn post, open its **···** menu and choose **Save**.
- SavedIn should open its **Save to a label** panel. Choose an existing label or create one, add an optional note, and choose **Save label**.
- Verify the post in that label in SavedIn. Close the panel without saving to check that LinkedIn’s own Save remains separate from SavedIn filing.

### 4. Add a feed post to Google Calendar

- On the LinkedIn home feed, find SavedIn’s **Add to calendar** button just left of the post’s **···** menu. Click it. The first time, sign in with Google when Chrome asks and allow Calendar access. The button then says **Reading the post…** and **Adding to Google Calendar…**.
- With a working Groq key, SavedIn should classify the post and look for a deadline. Check that the post appears under **Added to calendar**.
- Open Google Calendar for that same account. The event name should be a short action from the post, such as “Apply at” the company that is hiring, not the author’s name. If the post had a future deadline, the event is at the end of that day. If it had no date, or the date has passed, the event is 24 hours after the click. SavedIn should say when that reminder is, without saying that the post had no date. The event description includes the LinkedIn link. Google reminds you 10 minutes before, by popup and by email.
- On the same feed page, click **Added to calendar** again. The event should disappear from Google Calendar. The post should remain in the library.

### 5. Check Save-panel deadline handling

- Choose LinkedIn’s **Save** on a post, then use **Add to calendar** in SavedIn’s panel.
- Confirm the deadline or the reminder time is shown, then finish filing the post or close the panel. Check that the post is available from the library and that the event is on Google Calendar.

### 6. Download the library as Excel

- On the library page, click **Download Excel** at the right of the search row.
- Open the downloaded `.xlsx` file. It should list the stored posts, including author, text, label, note, calendar event name, and link.
- With an empty library, the page should say there is nothing to download and should not save a file.

## Troubleshooting

- **SavedIn UI is missing on LinkedIn:** Reload the extension from the extensions page, then refresh the LinkedIn tab.
- **“SavedIn could not read this post” / deadline errors:** The proxy Worker needs a valid Google sign-in. Click **Add to calendar**, approve Calendar access, then try again. If it still fails, open `chrome://extensions` → SavedIn → **service worker** and look for a 401 or 500 from `savedin-proxy`. Testers running their own Worker should check that `SAVEDIN_GROQ_KEY`, `GOOGLE_CLIENT_ID`, and `SAVEDIN_GOOGLE_CLIENT_SECRET` are set with `npx wrangler secret list`.
- **Fetch seems stuck or captures nothing:** Stay signed in, keep the saved-posts tab open, and try again. LinkedIn’s markup and network conditions can affect results.
- **Google sign-in shows invalid_request or “Custom URI scheme”:** The client must be a **Web application** client, and its Authorized redirect URI must be exactly `https://<extension-id>.chromiumapp.org/`. Put that client ID in `manifest.json`, reload SavedIn, and refresh LinkedIn. Your Gmail address must also be a test user on the consent screen.
- **The event is missing:** Open the Google Calendar for the account you approved, and check the day of the deadline or 24 hours ahead. If you cancelled the Google prompt, click **Add to calendar** again.

Please report the browser/version, the feature tested, what you expected, what happened, and any error text. Do not include API keys, private LinkedIn content, or personal account details in bug reports.
