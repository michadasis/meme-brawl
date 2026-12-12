import { useRef, useState } from 'react';
import { LIMITS } from '../config.js';
import { PARTS, randomAvatar } from '../avatars.js';
import { register } from '../templates.js';
import { createRoom, join, profile } from '../room.js';
import { toast } from '../notices.js';
import { sfx } from '../sfx.js';
import { cleanCode, save } from '../util.js';
import { Avatar, Icon, Logo, Meme } from './bits.jsx';

// the home page shows these before any pack is loaded, so they carry their own template info
[
  { id: '30b1gx', name: 'Drake Hotline Bling', w: 1200, h: 1200, url: 'https://i.imgflip.com/30b1gx.jpg' },
  { id: '1ur9b0', name: 'Distracted Boyfriend', w: 1200, h: 800, url: 'https://i.imgflip.com/1ur9b0.jpg' },
  { id: 'gk5el', name: 'Hide the Pain Harold', w: 480, h: 601, url: 'https://i.imgflip.com/gk5el.jpg' },
  { id: '24y43o', name: 'Change My Mind', w: 1500, h: 1123, url: 'https://i.imgflip.com/24y43o.jpg' },
].forEach(register);

const SHOWCASE = [
  { tpl: '30b1gx', boxes: [
    { x: 0.52, y: 0.17, w: 0.45, text: 'Reading the rules', size: 6.5, color: 1, caps: false },
    { x: 0.52, y: 0.66, w: 0.45, text: 'Learning them by losing', size: 6.5, color: 1, caps: false },
  ] },
  { tpl: '1ur9b0', boxes: [
    { x: 0.08, y: 0.62, w: 0.36, text: 'one more round', size: 6, color: 0, caps: true },
    { x: 0.42, y: 0.3, w: 0.3, text: 'me at 2am', size: 6, color: 0, caps: true },
    { x: 0.7, y: 0.52, w: 0.28, text: 'sleep', size: 6, color: 0, caps: true },
  ] },
  { tpl: 'gk5el', boxes: [
    { x: 0.03, y: 0.03, w: 0.94, text: 'your meme gets 4 dislikes', size: 8, color: 0, caps: true },
    { x: 0.03, y: 0.8, w: 0.94, text: 'your buddy still backed it', size: 8, color: 0, caps: true },
  ] },
  { tpl: '24y43o', boxes: [
    { x: 0.39, y: 0.64, w: 0.36, text: 'Mid is a compliment', size: 5.5, color: 1, caps: false },
  ] },
];

const PART_NAMES = [['c', 'Colour'], ['e', 'Eyes'], ['m', 'Mouth'], ['x', 'Hat']];

function Shots({ odd }) {
  return (
    <div className={`side ${odd ? 'right' : 'left'}`} aria-hidden="true">
      {SHOWCASE.map((m, i) => (i % 2 === +odd ? <div key={i} className={`shot s${i}`}><Meme meme={m} /></div> : null))}
    </div>
  );
}

export function Home() {
  // read once: the invite stays on screen after cancelling a join, and goes once the URL loses it
  const [invite] = useState(() => cleanCode(new URLSearchParams(location.search).get('r')));
  const [part, setPart] = useState('c');
  const [avatar, setAvatar] = useState(profile.avatar);
  const [name, setName] = useState(profile.name);
  const [code, setCode] = useState('');
  const nameRef = useRef(null);

  // profile.avatar is the live one, the state is just so the face redraws
  const look = (a) => {
    profile.avatar = a;
    save('avatar', a);
    setAvatar(a);
    sfx.click();
  };
  // pick which part the arrows change, then flip through it
  const picked = useRef(part);
  const choose = (k) => { picked.current = k; setPart(k); sfx.click(); };
  const flip = (d) => {
    const a = profile.avatar;
    const k = picked.current;
    look({ ...a, [k]: (a[k] + d + PARTS[k]) % PARTS[k] });
  };

  const needName = () => {
    if (profile.name) return false;
    const n = nameRef.current;
    n.classList.remove('shake');
    void n.offsetWidth; // restarts the animation if it's already playing
    n.classList.add('shake');
    n.focus();
    toast('Pick a name first');
    return true;
  };

  const joinCode = (e) => {
    e.preventDefault();
    if (code.length !== 4) { toast('Room codes are 4 letters'); return; }
    if (!needName()) join(code);
  };

  return (
    <main className="screen home">
      <div className="stage">
        <Shots odd={false} />
        <div className="menu">
          <h1 className="menu-logo"><Logo size="big" /></h1>
          <p className="pitch">Caption random memes with your friends, then rate each other's. Nobody knows who made what until the end of the round.</p>
          <div className="menu-card">
            <div className="you">
              <button className="arrow" aria-label="Previous" onClick={() => flip(-1)}><Icon name="chevL" /></button>
              <div className="av-big"><Avatar a={avatar} /></div>
              <button className="arrow" aria-label="Next" onClick={() => flip(1)}><Icon name="chevR" /></button>
            </div>
            <div className="parts" role="tablist">
              {PART_NAMES.map(([k, label]) => (
                <button key={k} className={`part${k === part ? ' on' : ''}`} role="tab" onClick={() => choose(k)}>{label}</button>
              ))}
              <button className="part dice" data-act="dice" title="Random look" aria-label="Random look" onClick={() => look(randomAvatar())}><Icon name="dice" /></button>
            </div>
            <input
              id="name" ref={nameRef} className="name-in" maxLength={LIMITS.name} placeholder="Your name" value={name}
              autoComplete="nickname" spellCheck="false" aria-label="Your name"
              onChange={(e) => { setName(e.target.value); profile.name = e.target.value.trim(); save('name', profile.name); }}
            />
            {invite ? (
              <>
                <button className="btn big primary" data-act="join-invite" onClick={() => !needName() && join(invite)}>{`Join room ${invite}`}</button>
                <button className="btn" data-act="create" onClick={() => !needName() && createRoom()}>Start my own room instead</button>
              </>
            ) : (
              <>
                <button className="btn big primary" data-act="create" onClick={() => !needName() && createRoom()}>Create a room</button>
                <form className="join-form" onSubmit={joinCode}>
                  <input
                    id="code" maxLength={4} placeholder="Room code" autoComplete="off" autoCapitalize="characters" spellCheck="false"
                    aria-label="Room code" value={code} onChange={(e) => setCode(cleanCode(e.target.value))}
                  />
                  <button className="btn" type="submit">Join</button>
                </form>
              </>
            )}
          </div>
        </div>
        <Shots odd />
      </div>
    </main>
  );
}
