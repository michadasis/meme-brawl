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
  players: 10,
  boxes: 6,
  text: 120,
  name: 16,
};

export const SETTINGS = {
  mode: { options: ['mixed', 'same'], def: 'mixed' },
  rounds: { options: [1, 2, 3, 4, 5], def: 3 },
  makeTime: { options: [45, 60, 90, 120], def: 90 },
  rerolls: { options: [0, 1, 2, 3], def: 2 },
  voteTime: { options: [10, 15, 20], def: 15 },
};

// what a rating is worth to the meme's author
export const RATINGS = [
  { key: 'dislike', label: 'Dislike', pts: -50 },
  { key: 'mid', label: 'Mid', pts: 0 },
  { key: 'like', label: 'Like', pts: 100 },
];

// backing someone else's meme: win this if it lands, lose it if it flops. once per round.
export const BUDDY = 100;

export const REVEAL_TIME = 5500;
export const SCORES_TIME = 14000;

// fill / outline pairs for caption text
export const TEXT_COLORS = [
  { fill: '#ffffff', stroke: '#000000' },
  { fill: '#000000', stroke: '#ffffff' },
  { fill: '#ffd23f', stroke: '#000000' },
  { fill: '#ff4b3e', stroke: '#ffffff' },
];
