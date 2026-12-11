// Stand-in players for trying a room alone (?bots=3). They caption with canned lines and vote at random.
import { pick } from './util.js';

export const BOT_NAMES = ['Gerald', 'xX_Pablo_Xx', 'Aunt Linda', 'Kevin (Work)', 'dootdoot', 'Mr. Fridge', 'Bogdan', 'sleepy'];

const TOP = [
  'me at 3am', 'nobody:', 'my last brain cell', 'the group chat', 'when the wifi drops',
  'mom said its my turn', 'monday morning', 'my code', 'me explaining', 'the teacher',
  'when you hear', 'my bank account', 'pov: you', 'me pretending', 'my landlord',
];
const BOTTOM = [
  'absolutely not', 'it works on my machine', 'one more episode', 'i can explain',
  'and then it got worse', 'every single time', 'its free real estate', 'skill issue',
  'we do a little trolling', 'trust the process', 'pain', 'this is fine actually',
  'i have no idea what im doing', 'bold of you to assume', 'ah yes, enslaved moisture',
];

export function botCaption(tpl) {
  return {
    tpl: tpl.id,
    boxes: [
      { x: 0.05, y: 0.03, w: 0.9, text: pick(TOP), size: 8, color: 0, caps: true },
      { x: 0.05, y: 0.82, w: 0.9, text: pick(BOTTOM), size: 8, color: 0, caps: true },
    ],
  };
}
