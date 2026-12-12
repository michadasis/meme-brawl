# Meme Brawl

An online meme party game for 2 to 15 people. Everyone gets a random meme template from the packs the host picked and a timer, writes their captions, then the memes come up one at a time with no names on them and everyone rates them. Most points after the last round wins.

React + Vite, PeerJS for online play. The screens are in `src/ui`, everything about rooms and the game itself (`room.js`, `game.js`, `net.js`) is plain JS and doesn't know React is there. No backend and no accounts, so it deploys to Vercel as a static site.

## How a game goes

1. The host creates a room and sends the invite link (or the 4 letter code). There's a chat for the lobby and the game, and some chill music while you wait (made on the fly in the browser, toggle it in the top bar).
2. **Make**: each player gets a template and has until the timer runs out to caption it. Text boxes can be dragged around and stretched, recoloured, resized, and you can add up to 6. Don't like the template? Change it (the host sets how many changes you get).
3. **Rate**: memes are shown one by one, anonymously, and it goes straight to the next one once everyone has rated:

   | Rating | Maker gets |
   | --- | --- |
   | Like | +1,000 |
   | Mid | 0 |
   | Dislike | -1,000 |

4. **Meme buddy**: once per round you can back someone else's meme while it's up. You get half of whatever it ends up with, good or bad, and the maker gets +10 for every buddy. You can take it back while the meme is still on screen.
5. **Round results**: every meme from the round with who made it, its points, ratings and buddies, next to a leaderboard that splits each player's round into meme points, buddy points and buddies bonus.
6. After the last round there's a podium and every meme from the game, best to worst, each one downloadable as a PNG.

### Settings (host only)

| Setting | Options |
| --- | --- |
| Game mode | Normal, Same meme (everybody gets the same template), Relaxed (no points) |
| Rounds | 1 to 100 |
| Time to make | 45, 60, 90 or 120 seconds |
| Meme changes | 0 to 50 per round |
| Time to rate | 10, 15 or 20 seconds per meme |
| Meme packs | Any mix of the packs below |

### Rules (host only, on/off)

| Rule | What it does |
| --- | --- |
| Family friendly mode | Blanks out swear words in memes, chat and names |
| Host decides when to continue | No timer while rating or on the results, the host clicks Next |
| Start the game automatically | Starts 10 seconds after there are 2+ players |
| Allow joining while the game is in progress | On by default. Off means new people can only join in the lobby |
| Dynamic voting time | On by default. Moves to the next meme as soon as everyone has rated |
| Disable Meme Buddy | No buddies, no buddy points |
| Spicy memes | Off by default. Lets in templates that are a bit more suggestive (thicc, rizz, horny jail...). Anything actually explicit isn't in the list at all |
| GIF memes | Animated templates can come up too (about 1 in 4) |

## Run locally

```bash
npm install
npm run dev
```

Testing without friends:

- `?net=tabs` runs rooms over a BroadcastChannel instead of the internet, so you can open the game in a couple of tabs and play against yourself.
- `?bots=4` (works with either) fills your room with bots that caption with canned lines and vote randomly.

`npm run dev` builds the pack files first, so the first start takes a few seconds.

For example `http://localhost:5173/?net=tabs&bots=4`.

## Deploy

It's a static Vite build, Vercel picks it up with no config (build `npm run build`, output `dist`).

```bash
vercel --prod
```

## How online play works

The host's browser runs the game. Everyone else connects straight to the host over WebRTC, PeerJS's free broker is only used for the handshake. Guests send what they did (a draft, a vote, a reroll), the host checks it and sends everyone a fresh snapshot of the game.

- Room codes are 4 consonants so they never spell anything.
- Guests that drop (phone locked, wifi hiccup) keep their seat and score, reloading the page or reopening the invite link puts them back in.
- If the host leaves, the room ends. Keep the host tab open and in the foreground, browsers slow down timers in background tabs.

## Templates and packs

`src/templates.json` holds every template the fetch script could find on imgflip: the whole public template list, plus a few hundred searches followed until they stop turning up anything new. That's a couple hundred thousand templates, most popular first. Images load from imgflip directly. To refresh it (takes about an hour and a half, it's slow on purpose):

```bash
npm run fetch-templates
```

It saves as it goes. If it gets interrupted, `node scripts/fetch-templates.mjs --resume --done done.txt` picks up where it left off.

Templates that are suggestive but not explicit are tagged spicy, either by name or because the spicy searches found them (`node scripts/fetch-templates.mjs --spicy`), and they only come up when the host turns on Spicy memes. Names with anything explicit or hateful get dropped when fetching.

There are also 6,700+ animated templates (`src/gifs.json`, imgflip serves them as mp4). They're split into the same packs and only load when the host turns on GIF memes. `node scripts/fetch-templates.mjs --gifs` refreshes them.

The host picks which packs the templates come from:

Hall of Fame (the 300 most used, on by default), Old School, Wojak & Pepe, SpongeBob, Simpsons, Cartoons, Anime, Gaming, Movies & TV, Superheroes, Animals, Sports, Politics & History, Famous People, and Everything.

Templates don't have tags, so packs go by the template's name: each pack has keywords, plus a list of names that look like they match but don't (Patrick Bateman isn't SpongeBob, Krusty Krab isn't the Simpsons, Wolf of Wall Street isn't an animal). It's all in `src/pack-rules.js`. One template can be in several packs.

The full list is way too big to send to every browser, so `npm run dev` and `npm run build` first split it into pack files of 5000 templates each (`scripts/build-packs.mjs`, output in `public/packs/`). When a game starts, the host downloads the picked packs, up to 3 files per pack: the most popular one plus two random ones, so big packs still mix it up between games. Guests never download a list. The host sends the template for each meme along with the game state.
