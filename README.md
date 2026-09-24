# SaveKaro

Chrome extension that stores your LinkedIn saved posts in this browser and lets you file them on shelves.

## Features

- **Library tab** — The toolbar icon opens SaveKaro. Posts can be grouped by hashtag, author, or listed all together.
- **Fetch all saved posts** — Opens your LinkedIn saved-posts page, scrolls it, and stores each card (author, headline, text, hashtags, and link).
- **Sync recent** — A shorter pass over the latest saved posts. It adds what it sees and does not remove older posts.
- **Shelves** — A switch in the library changes the view from a post list to shelves. Posts sit on the ledge like books. Open a book to read it.
- **The Side Table** — Posts that are not on a shelf yet. Open a book to choose a shelf, create one, and write why you saved it.
- **Shelf editing** — Create a shelf, rename it, change its description, or delete it. Deleting a shelf returns its books to The Side Table. The posts stay in the library.
- **Save on LinkedIn** — Clicking Save on a LinkedIn post opens a small panel. Pick a shelf or create one, then add a short note about why the post is worth keeping.
- **Local storage** — Posts and shelves stay in this browser. The library reads that store and does not call LinkedIn on its own.

## Installation

1. Clone or download this repository.
2. Open Chrome and go to `chrome://extensions/`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select this folder.
5. If SaveKaro was already loaded, click the reload icon on its card.

## Usage

1. Sign in to LinkedIn in that browser.
2. Click the SaveKaro toolbar icon.
3. Click **Fetch all saved posts** and leave that LinkedIn tab open until the corner panel says the fetch is done.
4. Use the **Posts / Shelves** switch to move between the list and the shelves.
5. On a shelf, click a book to read the post, change its shelf, or edit the note.
6. Click **New shelf** to create an empty shelf. **Edit** on a shelf renames it or deletes it.
7. On LinkedIn, click **Save** on a post to file it immediately. Closing that panel still leaves the post saved on LinkedIn. It will wait on The Side Table until you file it.

**Sync recent** checks the latest saved posts. Only a finished full fetch can mark posts that never appeared as no longer saved.

An hourly reminder can suggest a sync. It does not scrape in the background.

## How it is built

- `manifest.json` — Extension configuration. The toolbar icon opens the library.
- `dashboard.html`, `dashboard.js`, `dashboard.css` — Library and shelves.
- `content.js` — Scrolls the saved-posts page and reads each card.
- `save-prompt.js` — Asks for a shelf and a note when you click Save on LinkedIn.
- `content.css` — Styles for the progress panel and the save prompt.
- `background.js` — Stores posts, opens the library, and keeps sync state.
- `db.js` — IndexedDB store used by the service worker and the library page.

## Notes

- You must be logged in to LinkedIn.
- Posts are stored only in this browser.
- A full fetch stops after several scrolls in a row add nothing new, or after a fixed number of scrolls. It does not receive a complete count from LinkedIn.
- The first fetch can take several minutes. Sync recent is shorter and only covers the top of the list.

## License

MIT License — Feel free to modify and use as you like.
