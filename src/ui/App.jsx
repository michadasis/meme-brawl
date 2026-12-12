import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { cancelJoin, room } from '../room.js';
import { splashes, toasts } from '../notices.js';
import { useBox } from '../store.js';
import { music } from '../music.js';
import { Home } from './Home.jsx';
import { Lobby } from './Lobby.jsx';
import { Make } from './Make.jsx';
import { Vote } from './Vote.jsx';
import { Podium, Scores } from './Results.jsx';
import { Chat } from './Chat.jsx';

// guests can bail out of a join that's hanging, the host's own setup is quick enough not to need it
function Loading({ loading: { text, cancel } }) {
  return (
    <main className="screen loading">
      <div className="spinner" />
      <p>{text}<span className="dots" /></p>
      {cancel && <button className="btn small quiet" data-act="cancel" onClick={cancelJoin}>Cancel</button>}
    </main>
  );
}

function Toasts() {
  const list = useBox(toasts);
  return createPortal(list.map((t) => <div key={t.id} className={`toast ${t.kind}${t.out ? ' out' : ''}`}>{t.text}</div>), document.getElementById('toasts'));
}

function Splash() {
  const s = useBox(splashes);
  if (!s) return null;
  return createPortal(
    <div key={s.id} className={`splash${s.out ? ' out' : ''}`} aria-hidden="true">
      <div className="splash-inner"><h2>{s.title}</h2>{s.sub && <p>{s.sub}</p>}</div>
    </div>,
    document.body,
  );
}

// which screen, and a key that changes whenever it should start fresh (a new round, the next meme...)
function which({ session, state: s, loading }) {
  if (session && s) {
    switch (s.phase) {
      case 'lobby': return ['lobby', Lobby];
      case 'make': return [`make:${s.round}:${s.make?.tpl || 'none'}`, Make];
      case 'vote': return [`vote:${s.round}:${s.vote.idx}`, Vote];
      case 'scores': return [`scores:${s.round}`, Scores];
      case 'podium': return ['podium', Podium];
    }
  }
  if (loading) return ['loading', Loading];
  if (!session) return ['home', Home];
  return ['wait', null];
}

export function App() {
  const view = useBox(room);
  const [key, Screen] = which(view);
  const inRoom = !!(view.session && view.state);
  const phase = inRoom ? view.state.phase : 'home';

  // on every update, not just phase changes: play() retries if the browser had audio locked last time
  useEffect(() => {
    document.body.dataset.phase = phase;
    // music plays while people hang around: the lobby and the end of the game
    if (phase === 'lobby' || phase === 'podium') music.play();
    else music.stop();
  });
  useEffect(() => { window.scrollTo(0, 0); }, [key]);

  return (
    <>
      {Screen && <Screen key={key} s={view.state} loading={view.loading} />}
      {inRoom && <Chat s={view.state} />}
      <Toasts />
      <Splash />
    </>
  );
}
