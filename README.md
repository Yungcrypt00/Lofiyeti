# Yeti Flurry and Yeti Dash

Two polished browser mini-games built for **CLAY Hackathon III** (Lofi the Yeti, Sui Network), mini-game track. Both star the official Lofi head sprite supplied by Cipher, with a code-drawn fallback if the image fails to load.

Catch the flurry. Dodge the FUD. Then dash the mountain.

## Yeti Flurry (index.html)

Catch falling drops and dodge hazards. Use the game switcher at the top of the page to jump to Yeti Dash.

### How to play

- Move the yeti left and right to catch falling items.
- **Keyboard:** left and right arrow keys, or A and D. Space pauses and resumes.
- **Mouse:** move to slide the yeti. **Mobile:** drag anywhere on the game.
- **SUI drops** score 10 points. **Snowflakes** score 5 points and build your combo.
- Every 5 catches in a row raises your combo multiplier, up to x8. Points are multiplied.
- Missing a SUI drop breaks your combo streak.
- **FUD bombs** and **red candles** cost one life. You start with 3 lives.
- Fall speed and spawn rate increase as your score climbs.
- Enter a name before playing to save your score. The live global leaderboard updates in real time through Firebase, with local scores kept in your browser as a fallback. Top 10 shown.
- After game over, use **Copy score** to copy a share message and challenge friends.

## Yeti Dash (dash.html)

An endless runner. The yeti runs automatically across a snowy Sui-blue landscape with parallax mountains, pines, and falling snow. Use the game switcher to return to Yeti Flurry.

### How to play

- **Jump:** Space, W, up arrow, tap, or the Jump button. Press jump again in the air for a double jump.
- **Slide:** S, down arrow, swipe down, or the Slide button. Slide under low branches. Sliding in the air slams you down fast.
- **Pause:** P, Escape, or the Pause button.
- **Obstacles:** ice spikes and snowmen (jump them) and low branches (slide under).
- **Pickups:** SUI coins score 25, snowflakes score 10, both multiplied by your combo. Every 6 pickups in a row raises the multiplier, up to x6.
- **Hearts and shield:** you start with 3 hearts. A shield pickup blocks one hit. Brief invincibility and screen shake follow every hit.
- Distance also scores, speed rises as you run, and your best score persists in localStorage. The live global leaderboard updates in real time through Firebase, with local scores kept as a fallback. Top 10 shown.
- After game over, use **Copy score** to copy a share message and challenge friends.

## Live leaderboard setup

Both games use Firebase Realtime Database. Yeti Flurry scores are pushed to `yetiScores/flurry` and Yeti Dash scores to `yetiScores/dash` as `{name, score, ts}` entries. Each page listens to the top 10 scores with `orderByChild("score")` and `limitToLast(10)`, so the board updates in real time. If Firebase or the rules are unavailable, the panel honestly switches to the local leaderboard stored in the browser.

Cipher must publish these Realtime Database rules in the Firebase console for the Study Arena project, keeping the existing StudyArena rooms rule:

```json
{"rules":{"rooms":{".read":true,".write":true},"yetiScores":{".read":true,".write":true}}}
```

Note: these are open demo rules. Anyone can read and write room data and leaderboard scores, so tighten them with Firebase Authentication and validation before using the board for prizes. Names are sanitized, scores above 1,000,000 are rejected by the client, and leaderboard names are rendered as text, not HTML.

## Run it

No build step. Open `index.html` in a browser, or serve the folder:

```bash
cd lofi-yeti-game
python3 -m http.server 8000
# then open http://localhost:8000
```

GitHub Pages ready: push this folder to a public repo and enable Pages on the branch root.

## Tech

- Static HTML, CSS, and JavaScript. No build step. Firebase Realtime Database compat SDK loads from CDN for the live leaderboards.
- Canvas rendering with an original yeti character drawn entirely in code (white fluffy yeti, blue hands and feet, goggles, scarf). No official artwork is used or copied.
- Responsive layout with touch, mouse, and keyboard controls.
- Pure game logic functions (combo multiplier, scoring, spawn mix, difficulty curves, collision, leaderboard sorting) are exported for Node unit tests when `app.js` is loaded outside the browser. Leaderboard sanitize, merge, and sort helpers in `leaderboard.js` are also exported for Node tests.

## Hackathon submission description (draft)

**Yeti Flurry** is a winter arcade mini-game celebrating Lofi the Yeti and the Sui community. You play as a cute goggled yeti sliding across a snowy Sui mountain, catching glowing SUI drops and snowflakes while dodging FUD bombs and red candles raining from the sky. Chain catches to build a combo multiplier up to x8, protect your three lives, and survive as the flurry speeds up. It runs instantly in any browser on desktop and mobile, with keyboard, mouse, and touch controls, a live global top 10 leaderboard with local fallback, and one-tap score sharing to challenge friends. Built solo with vanilla HTML, CSS, and canvas JavaScript, with the official Lofi head as the player sprite and the world drawn in code. The roadmap brings it fully on-chain: Sui wallet connect for player identity and a Move-powered leaderboard so top scores live on Sui testnet, then mainnet.

## Sui integration roadmap

1. **Wallet connect:** add Sui wallet connection (for example with the Sui dApp Kit or a lightweight wallet-standard integration) so players sign in with their Sui address instead of typing a name. The address becomes the leaderboard identity, with an optional display name.
2. **On-chain leaderboard (Move package):** publish a Move package on Sui testnet with a shared `Leaderboard` object storing the top scores (player address, score, best combo, timestamp). A `submit_score` entry function validates and inserts a score, keeping only the top entries. The game reads the shared object for the global board and submits a transaction at game over.
3. **Anti-cheat hardening:** sign the score payload client side as a first step, then move toward verifiable sessions (seeded spawn sequences, replay checks) before any prize-bearing mainnet board.
4. **Walrus and community features:** store player avatars and share cards on Walrus, add weekly seasons, and reward top players with community perks or NFT badges minted through the same Move package.

## Files

- `index.html` Yeti Flurry page, HUD, overlay, leaderboard, link to Yeti Dash
- `styles.css` Yeti Flurry theme and game switcher
- `app.js` Yeti Flurry engine, sprite drawing with fallback, input, leaderboard, share copy
- `dash.html` Yeti Dash page, HUD, overlay, touch controls, link back to Yeti Flurry
- `dash.css` Yeti Dash theme, game switcher, touch controls
- `dash.js` Yeti Dash runner engine, parallax, obstacles, pickups, leaderboard, share copy
- `firebase-config.js` public Firebase web config for the live leaderboards
- `leaderboard.js` shared Firebase live leaderboard, local fallback, name and score sanitizing, merge and sort helpers
- `yeti-image.js` official Lofi head sprite as a transparent PNG data URI, loaded before both game scripts
- `README.md` this file

## Sui testnet anchored scores (live)

Move package `yeti_arcade::leaderboard` is published on Sui testnet. One shared
Leaderboard object per game keeps a top 10 with personal best per address and
emits ScoreSubmitted events. The site reads the on-chain board with no wallet
needed. Players with a desktop Sui wallet on testnet can anchor a finished run.
Anchoring proves who claimed what score and when. It does not prove the run was
legitimate. The Firebase live global leaderboard stays primary.

- Package: `0x6197b822dded418f6d581c7b8c2a82765160c299a7c7e4f2c099b33caafa4717`
  https://suiscan.xyz/testnet/package/0x6197b822dded418f6d581c7b8c2a82765160c299a7c7e4f2c099b33caafa4717
- Flurry board: `0x6bef978c2acde657ce4c8bd4a015afdb1577c86b1c868995fc7cb1b356bc340c`
- Dash board: `0x258f1413de7a00727521b3fd71d03da2b9fd45bf4b4369a0e8070a729b3df47a`
- Publish tx: https://suiscan.xyz/testnet/tx/5m2bNGihanAUSZmDhpmsZNUTZ15n3wA1CtRs1P6Q9mZQ
- First anchored score tx: https://suiscan.xyz/testnet/tx/FhQo3MM83XFiQzt2VyCqgowodgdnmegca9zazFT19emG
- Move source: `move/yeti_arcade/sources/leaderboard.move`
