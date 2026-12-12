// small pieces most screens share
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ICON } from '../icons.js';
import { avatarInner } from '../avatars.js';
import { MISSING, boxStyle, sizeStyle, template, watchPlay, watchSize } from '../meme.js';
import { useFrame } from '../clock.js';
import { endSession, othersHere, pid, send } from '../room.js';
import { sfx } from '../sfx.js';
import { music } from '../music.js';

export const Icon = ({ name }) => (
  <svg className="ico" viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICON[name] }} />
);

export const Avatar = ({ a }) => (
  <svg className="av" viewBox="-4 -6 72 72" aria-hidden="true" dangerouslySetInnerHTML={{ __html: avatarInner(a) }} />
);

export const Logo = ({ size = '' }) => (
  <div className={`logo ${size}`}><span className="l1">meme</span><span className="l2">brawl</span></div>
);

// keeps a callback current for listeners that are only attached once
export function useLatest(value) {
  const ref = useRef(value);
  useLayoutEffect(() => { ref.current = value; });
  return ref;
}

export function useKeys(onKey) {
  const latest = useLatest(onKey);
  useEffect(() => {
    const f = (e) => latest.current(e);
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [latest]);
}

export function Topbar({ s, children }) {
  const hosting = s.host === pid;
  const [armed, setArmed] = useState(false);
  const [muted, setMuted] = useState(sfx.muted);
  const [quiet, setQuiet] = useState(music.off);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  const leave = () => {
    if (othersHere() && !armed) { setArmed(true); return; }
    endSession();
  };
  return (
    <header className="topbar">
      <Logo size="small" />
      <div className="topbar-mid">{children}</div>
      <div className="topbar-right">
        <button className="icon-btn" data-act="music" title="Music on/off" onClick={() => setQuiet(music.toggle())}>
          <Icon name={quiet ? 'musicOff' : 'music'} />
        </button>
        <button className="icon-btn" data-act="mute" title="Sound effects on/off" onClick={() => setMuted(sfx.toggle())}>
          <Icon name={muted ? 'soundOff' : 'soundOn'} />
        </button>
        <button className={`btn small quiet${armed ? ' armed' : ''}`} data-act="leave" onClick={leave}>
          {armed ? 'Close for everyone?' : hosting ? 'Close room' : 'Leave'}
        </button>
      </div>
    </header>
  );
}

export function HostSkip({ s, label = 'Skip' }) {
  if (s.host !== pid) return null;
  return <button className="btn tiny quiet" data-act="skip" onClick={() => send({ t: 'skip' })}>{label}</button>;
}

const RING = 2 * Math.PI * 17;

export function Clock() {
  const root = useRef(null);
  const ring = useRef(null);
  const num = useRef(null);
  useFrame((t) => {
    num.current.textContent = t.secs;
    root.current.classList.toggle('hurry', t.hurry);
    ring.current.style.strokeDasharray = RING;
    ring.current.style.strokeDashoffset = RING * (1 - t.frac);
  }, true);
  return (
    <div className="clock" ref={root}>
      <svg viewBox="0 0 40 40"><circle className="trk" cx="20" cy="20" r="17" /><circle className="prog" cx="20" cy="20" r="17" ref={ring} /></svg>
      <span data-timer ref={num} />
    </div>
  );
}

// just the seconds, for "starts in 7s"
export function Secs() {
  const ref = useRef(null);
  useFrame((t) => { ref.current.textContent = t.secs; }, true);
  return <b data-timer ref={ref} />;
}

export function TimeBar() {
  const ref = useRef(null);
  useFrame((t) => { ref.current.style.transform = `scaleX(${t.frac})`; }, true);
  return <div className="timebar"><i ref={ref} /></div>;
}

// the template's image, or a looping muted video for GIF templates
export function Media({ t, lazy = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const v = ref.current;
    if (!t.video || !v) return undefined;
    // React only sets the muted property, this puts the attribute on too like a plain <video muted>
    v.defaultMuted = true;
    v.muted = true;
    v.disablePictureInPicture = true;
    // only the GIFs that are on screen get to play, the podium can have dozens of them
    return lazy ? watchPlay(v) : undefined;
  }, [t, lazy]);
  if (t.video) return <video ref={ref} src={t.url} data-tpl={t.id} autoPlay loop muted playsInline preload="auto" />;
  return <img src={t.url} alt={t.name} data-tpl={t.id} draggable="false" loading={lazy ? 'lazy' : undefined} />;
}

export function Meme({ meme }) {
  const t = template(meme.tpl) || MISSING;
  const ref = useRef(null);
  useEffect(() => watchSize(ref.current), []);
  return (
    <div className="meme" ref={ref} style={sizeStyle(t)}>
      <Media t={t} lazy />
      {t.video && <span className="gif-tag">GIF</span>}
      {meme.boxes.filter((b) => b.text.trim()).map((b, i) => (
        <div className="mbox" key={i} style={boxStyle(b)}><div className={`mtext${b.caps ? ' caps' : ''}`}>{b.text}</div></div>
      ))}
    </div>
  );
}

export function DoneStrip({ s }) {
  const makers = s.players.filter((p) => p.online && p.making);
  const done = makers.filter((p) => p.done).length;
  return (
    <div className="done-strip">
      <span className="strip-label">{`${done}/${makers.length} done`}</span>
      {makers.map((p) => (
        <span key={p.pid} className={`mini${p.done ? ' done' : ''}`} title={`${p.name}${p.done ? ' is done' : ' is still going'}`}><Avatar a={p.avatar} /></span>
      ))}
    </div>
  );
}
