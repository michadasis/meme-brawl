export const NET = {
  prefix: 'memebrawl-v1-',
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
  pingEvery: 3000,
  // phones put background tabs to sleep, so give people a while before calling them gone
  silentFor: 20000,
};

export const LIMITS = {
  players: 15,
  boxes: 6,
  text: 120,
  name: 16,
};

export const SETTINGS = {
  mode: { options: ['normal', 'same', 'relaxed'], def: 'normal' },
  rounds: { min: 1, max: 100, def: 3 },
  makeTime: { options: [45, 60, 90, 120], def: 90 },
  rerolls: { min: 0, max: 50, def: 5 },
  voteTime: { options: [10, 15, 20], def: 15 },
};

// on/off rules the host can flip in the lobby
export const TOGGLES = {
  family: { def: false, title: 'Family friendly mode', desc: 'Swear words get blanked out in memes, chat and names.' },
  leader: { def: false, title: 'Host decides when to continue', desc: 'No timer while rating or on the results, the host moves things along.' },
  autoStart: { def: false, title: 'Start the game automatically', desc: 'The game starts by itself 10 seconds after there are enough players in the room.' },
  lateJoin: { def: true, title: 'Allow joining while the game is in progress', desc: 'People can jump in while a game is going.' },
  dynamicVote: { def: true, title: 'Dynamic voting time', desc: 'Jump to the next meme as soon as everyone has voted.' },
  noBuddy: { def: false, title: 'Disable Meme Buddy', desc: 'Nobody can back a meme for bonus points.' },
  spicy: { def: false, title: 'Spicy memes', desc: 'Lets in templates that are a bit more suggestive. Still nothing NSFW.' },
  gifs: { def: false, title: 'GIF memes', desc: 'Animated templates show up too. Can take longer to load on a slow connection.' },
};

export const AUTO_START_TIME = 10000;
export const AUTO_START_PLAYERS = 2;

// how often a template is a GIF when GIF memes are on
export const GIF_CHANCE = 0.25;

// what a rating is worth to the meme's author
export const RATINGS = [
  { key: 'dislike', label: 'Dislike', pts: -1000 },
  { key: 'mid', label: 'Mid', pts: 0 },
  { key: 'like', label: 'Like', pts: 1000 },
];

// backing someone else's meme gets you this share of whatever it ends up with, good or bad. once per round.
export const BUDDY_SHARE = 0.5;
// and the meme's maker gets a little something for every buddy it pulls
export const BUDDY_BONUS = 10;

export const CHAT = { keep: 40, length: 200, gap: 600 };

// the podium only sends this many of the game's memes, a 100 round game would be way too much for one message
export const GALLERY_MAX = 60;

export const SCORES_TIME = 18000;
// nothing to look at when nobody made a meme, so don't make people sit there
export const EMPTY_SCORES_TIME = 6000;
// when everyone but the host drops mid game, give them this long to come back (a reload, a flaky connection)
export const ALONE_GRACE = 15000;
// after the host reloads, guests get this long to find their way back before they count as gone
export const RESTORE_WAIT = 30000;
// once everyone has rated, wait this long so people still get a second to hit Meme buddy
export const NEXT_DELAY = 2500;

// fill / outline pairs for caption text
export const TEXT_COLORS = [
  { fill: '#ffffff', stroke: '#000000' },
  { fill: '#000000', stroke: '#ffffff' },
  { fill: '#ffd23f', stroke: '#000000' },
  { fill: '#ff4b3e', stroke: '#ffffff' },
];
