# UrjaRise redesign: what changed

## New shared files (upload these as well)
- `urja.css`: the design system (colours, buttons, cards, tab bar, sheets, toasts). Includes automatic dark mode.
- `urja-core.js`: shared helpers (dates, avatars, safety, toasts, dialogs, presence).
- `firebase-config.js`: the Firebase config, now kept in one place.

## Bugs fixed
1. **Chat text messages had no styling.** chat.js used `.message-bubble` but the CSS only styled `.msg-bubble`.
2. **Script injection (XSS).** Names, posts, bios and friend lists were inserted into the page without escaping on the profile, leaderboard, streak and feed pages. "Proof" links could also run `javascript:` code.
3. **Every fallback avatar was broken.** via.placeholder.com has shut down. The app now generates initials avatars instead.
4. **Streaks disagreed between screens.** Some pages used local time and others used IST. Everything now uses IST.
5. **Firestore listener leak in the feed.** Every feed update created new listeners for respects, comments, likes and replies and never closed the old ones, which slowed the app and wasted reads. The feed also wiped open comment boxes on each update.
6. **Points could be double-counted.** Posting now runs in a transaction, so two quick taps or two open tabs can't award points twice.
7. **Deleting a post always took away 8 points,** even when that post had earned none (for example, a second post on the same day). New posts store `pointsAwarded`.
8. **Everyone looked "online" forever.** `isOnline` was never set back to false. Presence now uses `lastSeen` and switches off when the user leaves.
9. **Card images used two different paths.** Profile used `card/card12A.jpg` and chat used `card/12.jpg`. Rarity was spelled both "Mythic" and "Mythical". Both are now unified (`card/card{N}A.jpg`).
10. **Notifications popup emptied itself while you read it.** It also stayed unread after you opened the chat. Opening a chat now marks that person's messages as read.
11. **"Respect" fired twice on phones.** It used both touch and mouse events. It now uses pointer events, and the hold time is 1 second instead of 2.
12. **Profile rank only checked the top 50 users.** It now shows the exact rank.
13. **Smaller fixes:**
    - Chat redirected to `/auth.html` (it now uses `index.html`).
    - The `+` button on other pages didn't open the composer (it now uses `feed.html?compose=1`).
    - There was no way to accept a request from someone's profile.
    - `streak.css` was missing.
    - Font Awesome versions were mixed (6.0, 6.4 and 6.5.1).
    - Pinch-zoom was disabled (an accessibility problem).
14. **style.css (landing page):** removed the duplicated `:root`, `body` and `.post-grid` blocks and the `[cite: 8]` leftovers. All class names are kept.

## New touches
Live "today" status card, streak celebration after posting, 4-week activity heatmap, next-milestone progress bar, a podium with "your rank" bar on the leaderboard, chat day separators with grouped bubbles and quick-reply suggestions, bottom sheets instead of browser `alert()` and `confirm()`, and dark mode.

## Not changed / still to do
- `index.html`, `profile.html`, `inventory.html` and `search bar.html` were not provided, so they keep their old look.
- **Firestore Security Rules:** points are still calculated in the browser. Anyone who knows how could edit their own `urjaPoints`. Rules (or a Cloud Function) are needed to stop that.
- The new query in chat.js (`notifications` where `senderId ==` and `seen ==`) and the existing feed query (`seen ==` plus `orderBy createdAt`) may ask for a Firestore index the first time. If they do, the console shows a link that creates it.

---

# Round 2: profile, inventory and store

## profile.html (now "My profile" plus an edit sheet)
- **Stats were never filled in.** Streak, Posts and Points always showed 0. They now show live values, plus your rank.
- **Bottom nav did nothing.** The items were plain `div`s. It's now the same working tab bar used on every page.
- **The settings gear did nothing.** It's replaced by Share profile and Log out.
- **Any username was accepted.** Empty, duplicate and spaced usernames all saved. Usernames are now checked (3–20 characters: letters, numbers, `_` or `.`), checked live for availability, and stored in lowercase.
- **New users got an incomplete profile.** First-time users now see a setup sheet that can't be skipped, and their account starts with clean stats (0 points, 0 streak).
- **Smaller fixes:**
  - Removed the debug `console.log` lines.
  - Logged-out users go to `index.html` instead of `auth.html`.
  - The Google photo is kept in sync automatically.

## inventory.html
- **Search and filter bar had no styling.** The HTML used `.search-bar` and `.filter-sort-group`, but the CSS styled `.search-wrap` and `.filters-wrap`.
- **The starter pack screen had no CSS at all.** It now opens with an animated gift, cards that flip over when you tap them (or "Reveal all"), and an "Add to collection" button.
- **Rarity sort read a weight table** whose keys didn't match the rarity names. It now uses one shared rarity order.
- **Legendary was missing from the filter.** Filters are now built from your catalogue and include "Mythic"/"Mythical" spellings.
- **Smaller fixes:**
  - The fallback avatar (via.placeholder.com) was broken.
  - The inline script added the store-button click handlers a second time.
- **New:** collection-progress ring, rarity filter chips with counts, "NEW" badge on cards from the last 24 hours, and tap a card to view it full-size.

## store.html
- **SECURITY: the page printed your Firebase login token to the console** and exposed `window.urjaAuth`. Both are removed.
- **Logged-out users stayed on the store.** They now go to `index.html`.
- **The daily deal changed at 5:30 AM IST** while its timer counted down to midnight. Both now use IST midnight.
- **Owned cards were never detected,** so the "duplicate" flag never showed. The deal now shows "In your vault" when you own that card.
- **The rarity guide was hard-coded and out of order,** and it was missing Legendary. It's now built from `cards-catalog.js`.
- **Smaller fixes:**
  - Server error messages were inserted without escaping.
  - There were raw `alert()` popups.
  - The wallet didn't update live.
- **New:** a confirmation before spending points, a shaking pack, a flip-to-reveal animation with NEW / +dust tags, and an "Open another" button.

**Not changed:** the backend URL (`urjarise-backend.vercel.app/buyPack`), the pack prices and odds, and `cards-catalog.js`. Keep your existing `cards-catalog.js` in the same folder.
