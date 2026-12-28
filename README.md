# Yeti Flurry

A polished browser mini-game built for **CLAY Hackathon III** (Lofi the Yeti, Sui Network), mini-game track.

Catch the flurry. Dodge the FUD.

## How to play

- Move the yeti left and right to catch falling items.
- **Keyboard:** left and right arrow keys, or A and D. Space pauses and resumes.
- **Mouse:** move to slide the yeti. **Mobile:** drag anywhere on the game.
- **SUI drops** score 10 points. **Snowflakes** score 5 points and build your combo.
- Every 5 catches in a row raises your combo multiplier, up to x8. Points are multiplied.
- Missing a SUI drop breaks your combo streak.
- **FUD bombs** and **red candles** cost one life. You start with 3 lives.
- Fall speed and spawn rate increase as your score climbs.
- Enter a name before playing to save your score on the local leaderboard (stored in your browser with localStorage, top 10 shown).
- After game over, use **Copy score** to copy a share message and challenge friends.

## Run it

No build step. Open `index.html` in a browser, or serve the folder:

```bash
cd lofi-yeti-game
python3 -m http.server 8000
# then open http://localhost:8000
```

GitHub Pages ready: push this folder to a public repo and enable Pages on the branch root.

## Tech

- Static HTML, CSS, and JavaScript only. No dependencies, no build step.
- Canvas rendering with an original yeti character drawn entirely in code (white fluffy yeti, blue hands and feet, goggles, scarf). No official artwork is used or copied.
- Responsive layout with touch, mouse, and keyboard controls.
- Pure game logic functions (combo multiplier, scoring, spawn mix, difficulty curves, collision, leaderboard sorting) are exported for Node unit tests when `app.js` is loaded outside the browser.

## Hackathon submission description (draft)

**Yeti Flurry** is a winter arcade mini-game celebrating Lofi the Yeti and the Sui community. You play as a cute goggled yeti sliding across a snowy Sui mountain, catching glowing SUI drops and snowflakes while dodging FUD bombs and red candles raining from the sky. Chain catches to build a combo multiplier up to x8, protect your three lives, and survive as the flurry speeds up. It runs instantly in any browser on desktop and mobile, with keyboard, mouse, and touch controls, a local top 10 leaderboard, and one-tap score sharing to challenge friends. Built solo with vanilla HTML, CSS, and canvas JavaScript, with all artwork drawn in code. The roadmap brings it fully on-chain: Sui wallet connect for player identity and a Move-powered leaderboard so top scores live on Sui testnet, then mainnet.

## Sui integration roadmap

1. **Wallet connect:** add Sui wallet connection (for example with the Sui dApp Kit or a lightweight wallet-standard integration) so players sign in with their Sui address instead of typing a name. The address becomes the leaderboard identity, with an optional display name.
2. **On-chain leaderboard (Move package):** publish a Move package on Sui testnet with a shared `Leaderboard` object storing the top scores (player address, score, best combo, timestamp). A `submit_score` entry function validates and inserts a score, keeping only the top entries. The game reads the shared object for the global board and submits a transaction at game over.
3. **Anti-cheat hardening:** sign the score payload client side as a first step, then move toward verifiable sessions (seeded spawn sequences, replay checks) before any prize-bearing mainnet board.
4. **Walrus and community features:** store player avatars and share cards on Walrus, add weekly seasons, and reward top players with community perks or NFT badges minted through the same Move package.

## Files

- `index.html` page structure, HUD, overlay, leaderboard
- `styles.css` Sui-blue winter theme, responsive layout
- `app.js` game engine, canvas artwork, input, leaderboard, share copy
- `README.md` this file
