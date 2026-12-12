// Builds src/templates.json from imgflip's public template pages.
// Run with: node scripts/fetch-templates.mjs   (takes about an hour, it's gentle on purpose)
//
// 1. The template listings, a few sort orders (each only goes ~50 pages deep). File types get checked for these.
// 2. Template search, lots of queries, each followed until it stops turning up new templates.
//    Whatever a pack's queries find gets tagged with that pack. There are far too many results to check
//    one by one, so for those the game tries .jpg and falls back to .png.
//
// Output is compact: { i: id, n: name, w, h, e: 'p' when it's a png / 'u' when unknown, p: [pack ids] }
// The file gets rewritten as it goes, so stopping it early still leaves a usable list.
//
// --gifs only grabs the animated templates (imgflip serves those as mp4) into src/gifs.json: { i, n }
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const OUT = new URL('../src/templates.json', import.meta.url);
const UA = 'Mozilla/5.0 (meme-brawl template list builder)';
const SORTS = ['', 'top-all-time', 'top-year', 'top-new'];
const MAX_PAGES = 30;
const DRY_PAGES = 3; // give up on a query after this many pages in a row with nothing new
const WORKERS = 3;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const SEARCH = {
  oldschool: ['advice animal', 'rage comic', 'trollface', 'success kid', 'scumbag', 'futurama fry', 'philosoraptor', 'y u no', 'forever alone', 'me gusta', 'grumpy cat', 'bad luck brian', 'good guy greg', 'overly attached', 'first world problems', 'ancient aliens', 'morpheus', 'picard', 'ermahgerd', 'wonka'],
  wojak: ['wojak', 'pepe', 'chad', 'gigachad', 'doomer', 'npc', 'soyjak', 'brainlet', 'apu', 'feels guy'],
  spongebob: ['spongebob', 'squidward', 'patrick star', 'mr krabs', 'plankton', 'sandy cheeks', 'krusty krab', 'bikini bottom'],
  simpsons: ['simpsons', 'homer simpson', 'bart simpson', 'lisa simpson', 'marge simpson', 'milhouse', 'ned flanders', 'mr burns', 'principal skinner', 'ralph wiggum', 'krusty the clown'],
  anime: ['anime', 'naruto', 'dragon ball', 'goku', 'one piece', 'jojo', 'attack on titan', 'demon slayer', 'my hero academia', 'death note', 'pokemon', 'jujutsu kaisen', 'chainsaw man', 'spy x family', 'evangelion', 'one punch man', 'hunter x hunter', 'sailor moon', 'bleach', 'ghibli'],
  gaming: ['minecraft', 'mario', 'sonic', 'among us', 'fortnite', 'roblox', 'gta', 'skyrim', 'halo', 'call of duty', 'zelda', 'kirby', 'undertale', 'fnaf', 'god of war', 'elden ring', 'dark souls', 'team fortress', 'terraria', 'valorant', 'league of legends', 'overwatch', 'gamer', 'xbox', 'playstation', 'nintendo', 'half life', 'portal', 'red dead', 'fallout', 'geometry dash', 'angry birds', 'plants vs zombies', 'clash royale', 'pacman'],
  cartoons: ['cartoon', 'scooby doo', 'gravity falls', 'adventure time', 'regular show', 'avatar aang', 'phineas and ferb', 'fairly odd parents', 'jimmy neutron', 'rugrats', 'courage the cowardly dog', 'powerpuff', 'ed edd n eddy', 'tom and jerry', 'looney tunes', 'bugs bunny', 'garfield', 'snoopy', 'winnie the pooh', 'mickey mouse', 'family guy', 'peter griffin', 'south park', 'rick and morty', 'futurama', 'king of the hill', 'bobs burgers', 'teen titans', 'ben 10', 'shrek', 'despicable me', 'minions', 'toy story', 'lion king', 'disney', 'pixar', 'monsters inc', 'kung fu panda', 'my little pony', 'muppets', 'sesame street', 'bluey', 'peppa pig', 'gumball'],
  movies: ['star wars', 'lord of the rings', 'harry potter', 'the office', 'breaking bad', 'game of thrones', 'matrix', 'titanic', 'godfather', 'john wick', 'terminator', 'star trek', 'friends tv show', 'seinfeld', 'always sunny', 'parks and rec', 'brooklyn 99', 'stranger things', 'squid game', 'the boys', 'better call saul', 'mr bean', 'sopranos', 'peaky blinders', 'walking dead', 'sherlock', 'doctor who', 'jurassic park', 'back to the future', 'pirates of the caribbean', 'the shining', 'american psycho', 'fight club', 'wolf of wall street', 'interstellar', 'oppenheimer', 'barbie', 'dune', 'gladiator', 'forrest gump', 'home alone', 'kill bill', 'the room'],
  heroes: ['marvel', 'avengers', 'thanos', 'iron man', 'spiderman', 'thor', 'loki', 'hulk', 'captain america', 'deadpool', 'wolverine', 'x-men', 'doctor strange', 'black panther', 'batman', 'joker', 'superman', 'wonder woman', 'the flash', 'harley quinn', 'homelander', 'invincible', 'venom', 'jonah jameson'],
  animals: ['cat', 'dog', 'doge', 'frog', 'monkey', 'bird', 'duck', 'goose', 'penguin', 'bear', 'raccoon', 'possum', 'squirrel', 'rabbit', 'hamster', 'rat', 'horse', 'cow', 'goat', 'capybara', 'otter', 'seal', 'shark', 'crab', 'snail', 'turtle', 'lizard', 'snake', 'owl', 'parrot', 'seagull', 'pigeon', 'fish', 'lion', 'fox', 'wolf', 'panda', 'sloth', 'chicken', 'floppa'],
  sports: ['football', 'soccer', 'basketball', 'nba', 'nfl', 'baseball', 'hockey', 'tennis', 'golf', 'boxing', 'ufc', 'wrestling', 'wwe', 'john cena', 'ronaldo', 'messi', 'lebron', 'michael jordan', 'formula 1', 'referee', 'olympics', 'gym'],
  politics: ['trump', 'biden', 'obama', 'bush', 'bernie', 'putin', 'kim jong un', 'boris johnson', 'trudeau', 'president', 'politics', 'soviet', 'communist', 'lenin', 'stalin', 'napoleon', 'churchill', 'lincoln', 'roman', 'history', 'medieval'],
  celebs: ['elon musk', 'zuckerberg', 'bill gates', 'kanye', 'keanu reeves', 'nicolas cage', 'gordon ramsay', 'jim carrey', 'will smith', 'the rock', 'kardashian', 'taylor swift', 'steve harvey', 'oprah', 'joe rogan', 'mrbeast', 'pewdiepie', 'morgan freeman', 'samuel l jackson', 'tom cruise', 'brad pitt', 'leonardo dicaprio', 'ryan gosling', 'ryan reynolds', 'christian bale', 'danny devito', 'jack black', 'jackie chan', 'chuck norris', 'arnold schwarzenegger', 'stallone', 'vin diesel', 'eminem', 'snoop dogg', 'michael jackson', 'bob ross', 'steve irwin', 'guy fieri', 'kevin hart', 'markiplier', 'ishowspeed', 'jerma'],
};


// not tied to a pack, just more templates for Everything
const GENERIC = ['reaction', 'face', 'happy', 'sad', 'angry', 'crying', 'laughing', 'shocked', 'surprised', 'confused', 'thinking', 'scared',
  'disgusted', 'proud', 'tired', 'bored', 'excited', 'nervous', 'sweating', 'smug', 'cool', 'stare', 'side eye', 'smile', 'pointing',
  'running', 'dancing', 'sleeping', 'eating', 'drinking', 'screaming', 'yelling', 'whisper', 'hug', 'slap', 'punch', 'fight', 'falling',
  'jumping', 'walking', 'driving', 'school', 'teacher', 'student', 'exam', 'homework', 'math', 'science', 'chemistry', 'work', 'boss',
  'office', 'job', 'money', 'rich', 'poor', 'bank', 'food', 'pizza', 'burger', 'cooking', 'chef', 'coffee', 'beer', 'car', 'truck',
  'train', 'plane', 'bus', 'police', 'doctor', 'hospital', 'baby', 'kid', 'mom', 'dad', 'grandma', 'grandpa', 'old man', 'old lady',
  'girl', 'boy', 'woman', 'man', 'guy', 'friends', 'couple', 'wedding', 'party', 'birthday', 'music', 'guitar', 'piano', 'rapper',
  'singer', 'concert', 'meme', 'template', 'when', 'me', 'nobody', 'bro', 'vs', 'versus', 'two', 'three', 'four panel', 'comparison',
  'expanding', 'button', 'choice', 'sign', 'paper', 'reading', 'book', 'computer', 'phone', 'internet', 'tiktok', 'youtube', 'discord',
  'reddit', 'twitter', 'instagram', 'chatgpt', 'robot', 'alien', 'space', 'astronaut', 'moon', 'earth', 'fire', 'water', 'ocean',
  'explosion', 'sword', 'knight', 'pirate', 'ninja', 'zombie', 'ghost', 'skeleton', 'clown', 'devil', 'angel', 'wizard', 'witch',
  'vampire', 'monster', 'halloween', 'christmas', 'santa', 'summer', 'winter', 'beach', 'rain', 'night', 'morning', 'programmer',
  'coding', 'linux', 'windows', 'apple', 'iphone', 'android', 'tesla', 'wifi', 'chair', 'bed', 'house', 'kitchen', 'toilet', 'shower',
  'mirror', 'door', 'window', 'tree', 'flower', 'wait', 'stop', 'no', 'yes', 'why', 'what', 'bruh', 'oh no', 'hmm', 'shrug', 'facepalm',
  'thumbs up', 'clapping', 'think about it', 'trust me', 'change my mind', 'this is fine', 'is this', 'they dont know', 'look at this',
  'meanwhile', 'starter pack', 'before after', 'expectation reality', 'distracted', 'drake', 'gru', 'buttons', 'brain', 'handshake',
  'uno', 'scroll', 'trade offer', 'panik', 'stonks', 'sus', 'sigma', 'skibidi', 'rizz', 'ohio', 'gyatt', 'cringe', 'based', 'ratio',
  'emoji', 'smiley', 'cursed', 'blursed', 'deep fried', 'surreal', 'vintage', 'painting', 'medieval painting', 'statue', 'museum',
  'army', 'soldier', 'war', 'tank', 'ship', 'castle', 'king', 'queen', 'prince', 'princess', 'country', 'flag', 'map', 'europe',
  'america', 'usa', 'uk', 'germany', 'france', 'italy', 'spain', 'russia', 'china', 'japan', 'india', 'brazil', 'mexico', 'canada',
  'australia', 'greece', 'ireland', 'poland', 'turkey', 'news', 'reporter', 'interview', 'speech', 'crowd', 'meeting', 'presentation',
  'chart', 'graph', 'whiteboard', 'tv', 'movie', 'show', 'actor', 'singer', 'youtuber', 'streamer', 'twitch', 'podcast',
  'drawing', 'sketch', 'comic', 'webcomic', 'manga panel', 'pixel', '3d', 'minecraft steve', 'lego', 'toy', 'barbie doll', 'robot',
];

// keeps user uploaded stuff that's clearly not for a party game out of the list
const BLOCK = /(^|[^a-z])(nsfw|porn|nude|naked|sex|sexy|hentai|rule ?34|boob|tits|dick|penis|cock|pussy|vagina|cum|horny|onlyfans|nigg|fag|retard|tranny|kys|kill yourself|suicide|rape|nazi|hitler|isis|9\/11|school shooting|shooter|gore|loli|furry porn|white power|kkk|heil|swastika|1488|rapist|pedo)/i;
// --spicy lets suggestive stuff through ("sexy", "horny jail") but still drops anything actually explicit or hateful
const HARD_BLOCK = /(^|[^a-z])(nsfw|porn|nude|naked|sex|hentai|rule ?34|boob|tits|dick|penis|cock|pussy|vagina|cum|onlyfans|milf|nipple|nigg|fag|retard|tranny|kys|kill yourself|suicide|rape|nazi|hitler|isis|9\/11|school shooting|shooter|gore|loli|furry porn|xxx|strip ?club|stripper|white power|kkk|heil|swastika|1488|rapist|pedo)/i;
const SPICY_QUERIES = ['thicc', 'gyatt', 'rizz', 'rizzler', 'simp', 'flirting', 'pickup line', 'down bad', 'horny jail', 'bonk', 'sexy', 'seductive',
  'hottie', 'baddie', 'booty', 'bikini', 'swimsuit', 'beach body', 'twerk', 'zesty', 'freaky', 'nice 69',
  'e girl', 'femboy', 'shirtless', 'make out', 'tinder', 'body count', 'situationship', 'sugar daddy',
  'suggestive', 'lewd', 'thirsty', 'thirst trap', 'hot girl', 'hot guy', 'flirt', 'seduce'];

const decode = (s) => s
  .replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

async function get(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA } });
      if (res.ok) return await res.text();
      if (res.status === 404) return '';
    } catch { /* retry */ }
    await wait(2000 * (i + 1));
  }
  return '';
}

function parse(html) {
  const out = [];
  const re = /<div class="mt-box">[\s\S]*?<a title="([^"]*?) Meme" href="([^"]+)">[\s\S]*?style="width:([\d.]+)px;height:([\d.]+)px"[^>]*src="\/\/i\.imgflip\.com\/4\/([a-z0-9]+)\.(\w+)"/g;
  let m;
  while ((m = re.exec(html))) out.push({ name: decode(m[1]).trim(), tw: +m[3], th: +m[4], key: m[5] });
  return out;
}

if (process.argv.includes('--gifs')) {
  const gifs = new Map();
  for (let page = 1; page < 1000; page++) {
    const html = await get(`https://imgflip.com/gif-templates?page=${page}`);
    const re = /<a title="([^"]*?) Meme" href="\/memetemplate\/[^"]+">[\s\S]*?src="\/\/i\.imgflip\.com\/2\/([a-z0-9]+)\.jpg"/g;
    let m;
    let n = 0;
    while ((m = re.exec(html))) {
      n++;
      const name = decode(m[1]).trim();
      if (!BLOCK.test(name) && !gifs.has(m[2])) gifs.set(m[2], { i: m[2], n: name });
    }
    if (!n) break;
    process.stdout.write(`\rgif page ${page}: ${gifs.size}   `);
    await wait(700);
  }
  writeFileSync(new URL('../src/gifs.json', import.meta.url), '[\n' + [...gifs.values()].map((t) => JSON.stringify(t)).join(',\n') + '\n]\n');
  console.log(`\nwrote ${gifs.size} gif templates`);
  process.exit(0);
}

// what an earlier run already worked out about file types
const known = new Map();
if (existsSync(OUT)) {
  for (const t of JSON.parse(readFileSync(OUT, 'utf8'))) {
    if (t.url) known.set(t.id, t.url.endsWith('.png') ? 'png' : 'jpg');
    else if (t.i && t.e !== 'u') known.set(t.i, t.e === 'p' ? 'png' : 'jpg');
  }
}

// --resume picks up from the current templates.json instead of starting over,
// --done <file> keeps a list of finished queries there so they get skipped next time
const args = process.argv.slice(2);
const SPICY = args.includes('--spicy');
const RESUME = args.includes('--resume') || SPICY;
const DONE_FILE = args.includes('--done') ? args[args.indexOf('--done') + 1] : null;
const doneQueries = new Set(DONE_FILE && existsSync(DONE_FILE) ? readFileSync(DONE_FILE, 'utf8').split('\n').filter(Boolean) : []);

const found = new Map();
const add = (it, pack, listed) => {
  if (!it.tw || !it.th || (SPICY ? HARD_BLOCK : BLOCK).test(it.name)) return false;
  let t = found.get(it.key);
  const fresh = !t;
  if (!t) { t = { ...it, rank: found.size, packs: new Set(), listed }; found.set(it.key, t); }
  // spicy searches also turn up plenty of normal popular memes, only what they newly find counts as spicy
  if (pack && (pack !== 'spicy' || fresh)) t.packs.add(pack);
  return fresh;
};

if (RESUME && existsSync(OUT)) {
  for (const t of JSON.parse(readFileSync(OUT, 'utf8'))) {
    if (!t.i) continue;
    found.set(t.i, { name: t.n, tw: t.w / 10, th: t.h / 10, key: t.i, rank: found.size, packs: new Set(t.p || []), listed: t.e !== 'u' });
  }
  console.log(`resuming with ${found.size} templates, ${doneQueries.size} queries already done`);
}

for (const sort of RESUME ? [] : SORTS) {
  for (let page = 1; page < 200; page++) {
    const items = parse(await get(`https://imgflip.com/memetemplates?${sort ? `sort=${sort}&` : ''}page=${page}`));
    if (!items.length) break;
    items.forEach((it) => add(it, null, true));
    process.stdout.write(`\rlistings ${sort || 'default'} p${page}: ${found.size}   `);
    await wait(700);
  }
}
console.log(`\nlisted: ${found.size}`);

async function resolve(key) {
  for (const ext of ['jpg', 'png']) {
    try {
      const res = await fetch(`https://i.imgflip.com/${key}.${ext}`, { method: 'HEAD', headers: { 'user-agent': UA } });
      if (res.ok) return ext;
    } catch { /* try next */ }
  }
  return null;
}

// file types for the listed ones, before searching, so every save has them
{
  const toCheck = [...found.values()].filter((t) => t.listed && !known.has(t.key));
  let done = 0;
  const worker = async () => {
    while (toCheck.length) {
      const t = toCheck.shift();
      const ext = await resolve(t.key);
      if (ext) known.set(t.key, ext); else t.dead = true;
      if (++done % 100 === 0) process.stdout.write(`\rchecked ${done}   `);
      await wait(100);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}

// user uploads repeat the same picture a lot, same name and same shape means same template
const sameKey = (t) => t.name.toLowerCase().replace(/[^a-z0-9]/g, '') + ':' + Math.round((t.tw / t.th) * 50);

function save() {
  const seen = new Set();
  const out = [];
  for (const t of [...found.values()].sort((a, b) => a.rank - b.rank)) {
    if (t.dead) continue;
    const k = sameKey(t);
    if (!t.listed && seen.has(k)) continue;
    seen.add(k);
    const o = { i: t.key, n: t.name, w: Math.round(t.tw * 10), h: Math.round(t.th * 10) };
    const ext = known.get(t.key);
    if (ext === 'png') o.e = 'p';
    else if (!ext) o.e = 'u';
    if (t.packs.size) o.p = [...t.packs];
    out.push(o);
  }
  writeFileSync(OUT, '[\n' + out.map((t) => JSON.stringify(t)).join(',\n') + '\n]\n');
  return out.length;
}
save();

const jobs = (SPICY
  ? SPICY_QUERIES.map((q) => ({ q, pack: 'spicy' }))
  : [
    ...Object.entries(SEARCH).flatMap(([pack, qs]) => qs.map((q) => ({ q, pack }))),
    ...GENERIC.map((q) => ({ q, pack: null })),
  ]).filter((j) => !doneQueries.has(j.q));
const total = jobs.length;
let finished = 0;

async function searchOne({ q, pack }) {
  let dry = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const items = parse(await get(`https://imgflip.com/memesearch?q=${encodeURIComponent(q)}&page=${page}`));
    await wait(800);
    if (!items.length) break;
    let fresh = 0;
    for (const it of items) if (add(it, pack, false)) fresh++;
    dry = fresh ? 0 : dry + 1;
    if (dry >= DRY_PAGES) break;
  }
}

await Promise.all(Array.from({ length: WORKERS }, async () => {
  while (jobs.length) {
    const job = jobs.shift();
    await searchOne(job);
    finished++;
    if (DONE_FILE) writeFileSync(DONE_FILE, job.q + '\n', { flag: 'a' });
    // writing a few hundred thousand entries every query is wasteful, every 10 is plenty
    if (finished % 10 === 0) save();
    console.log(`[${finished}/${total}] "${job.q}" -> ${found.size} found`);
  }
}));

console.log(`done, wrote ${save()} templates`);
