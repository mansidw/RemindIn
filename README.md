# SaveKaro - LinkedIn Saved Posts Analyzer

🎯 AI-powered Chrome extension to fetch, cache, and analyze your LinkedIn saved posts with automatic syncing.

## Features

✅ **One-time Full Setup** - Fetch all your saved posts at once
✅ **Automatic Delta Sync** - Hourly checks for new posts
✅ **Persistent Caching** - Instant access to cached posts
✅ **Manual Sync Option** - Check for new posts on demand
✅ **Privacy-First** - All data stored locally
✅ **Human-like Behavior** - Mimics natural user activity

## Installation

1. Clone or download this repository
2. Open Chrome and go to `chrome://extensions/`
3. Enable "Developer mode" (top right)
4. Click "Load unpacked" and select this folder
5. The SaveKaro extension should now appear in your extensions

## Usage

### First-time Setup

1. Click the SaveKaro extension icon
2. Click "🚀 Initial Setup"
3. You'll be redirected to LinkedIn's saved posts page
4. The extension will automatically scroll and fetch all your saved posts
5. This may take 5-10 minutes depending on how many posts you have
6. Once complete, you'll see the total count of cached posts

### Sync for New Posts

- Click "🔄 Sync Now" anytime to check for newly saved posts
- Or the extension automatically checks every hour in the background
- Only new posts are fetched, making it fast and efficient

### View Cached Posts

- The popup shows the number of cached posts
- Your posts are stored locally in browser storage

## Architecture

- **manifest.json** - Extension configuration
- **background.js** - Service worker handling sync logic and caching
- **content.js** - Script running on LinkedIn saved posts page
- **popup.html** - User interface
- **popup.js** - Popup interactions and messaging

## How It Works

1. **Setup Phase**: Full scrape by scrolling and clicking "Show more" until all posts loaded
2. **Caching Phase**: All post URNs stored in local Chrome storage
3. **Sync Phase**: Background task checks first page of saved posts hourly
4. **Delta Detection**: Compares new posts with cached to find only additions
5. **Smart Update**: Merges new posts with existing cache

## Important Notes

- Extension requires LinkedIn login to work
- All data is stored locally - nothing sent to external servers by default
- First setup may take 5-10 minutes depending on post count
- Subsequent syncs are much faster (usually under 1 minute)
- The `?SaveKaro_setup=true` parameter is used only for initial setup

## Future Features

- 🤖 AI-powered summarization of posts
- 📊 Knowledge graph mapping of topics
- 📚 Smart spaced repetition learning
- 🌍 Multi-language analysis
- 📤 Export to Notion, Obsidian, etc.

## License

MIT License - Feel free to modify and use as you like

## Support

For issues or feature requests, please open an issue on the repository.
