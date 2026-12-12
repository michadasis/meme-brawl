# Meme Brawl

An online meme party game for 2 to 10 people. Everyone gets a random meme template from the packs the host picked and a timer, writes their captions, then the memes come up one at a time with no names on them and everyone rates them. Most points after the last round wins.

Plain JavaScript + Vite, PeerJS for online play. No backend and no accounts, so it deploys to Vercel as a static site.

## How a game goes

1. The host creates a room and sends the invite link (or the 4 letter code).
2. **Make**: each player gets a template and has until the timer runs out to caption it. Text boxes can be dragged around and stretched, recoloured, resized, and you can add up to 6. Don't like the template? Reroll it (the host sets how many rerolls you get).
3. **Rate**: memes are shown one by one, anonymously. Rate each one:

   | Rating | Author gets |
   | --- | --- |
   | Like | +100 |
   | Mid | 0 |
   | Dislike | -50 |

4. **Meme buddy**: once per round you can back someone else's meme while it's up. If it ends up with more likes than dislikes you get +100, if it has more dislikes you lose 100. You can take it back while the meme is still on screen.
5. After each round there's a leaderboard and a recap of that round's memes. After the last round there's a podium and a gallery of every meme from the game, each one downloadable as a PNG.

### Settings (host only)

| Setting | Options |
| --- | --- |
| Meme packs | Any mix of the packs below |
| Templates | Everyone different, or the same template for everybody |
| Rounds | 1 to 5 |
| Time to make | 45, 60, 90 or 120 seconds |
| Rerolls | 0 to 3 per round |
| Time to rate | 10, 15 or 20 seconds per meme |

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

The host picks which packs the templates come from:

Hall of Fame (the 300 most used, on by default), Old School, Wojak & Pepe, SpongeBob, Simpsons, Cartoons, Anime, Gaming, Movies & TV, Superheroes, Animals, Sports, Politics & History, Famous People, and Everything.

Templates don't have tags. A template goes in a pack if one of that pack's searches found it, or if its name matches the pack's keywords (`src/pack-rules.js`). One template can be in several packs.

The full list is way too big to send to every browser, so `npm run dev` and `npm run build` first split it into pack files of 5000 templates each (`scripts/build-packs.mjs`, output in `public/packs/`). When a game starts, the host downloads the picked packs, up to 3 files per pack: the most popular one plus two random ones, so big packs still mix it up between games. Guests never download a list. The host sends the template for each meme along with the game state.
