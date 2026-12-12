import { useEffect, useRef, useState } from 'react';
import { AUTO_START_PLAYERS, LIMITS, SETTINGS, TOGGLES } from '../config.js';
import { PACKS, gifCount, packSize } from '../packs.js';
import { inviteLink, pid, room, send } from '../room.js';
import { toast } from '../notices.js';
import { sfx } from '../sfx.js';
import { Avatar, Icon, Secs, Topbar } from './bits.jsx';

const MODE_HINTS = {
  normal: 'Everyone gets their own random template.',
  same: 'Everyone gets the same template, best caption wins.',
  relaxed: 'No points, no pressure. Just making memes.',
};

const SETTING_LABELS = {
  mode: ['Game mode', (v) => ({ normal: 'Normal', same: 'Same meme', relaxed: 'Relaxed' })[v]],
  rounds: ['Rounds', (v) => v],
  makeTime: ['Time to make', (v) => v + 's'],
  rerolls: ['Meme changes', (v) => v],
  voteTime: ['Time to rate', (v) => v + 's'],
};

const canShare = () => !!navigator.share && matchMedia('(pointer: coarse)').matches;

const change = (k, v) => send({ t: 'settings', settings: { [k]: v } });
// handlers go by the latest snapshot, it can land a moment before the screen re-renders
const live = () => room.get().state.settings;

// clamps and sends a number setting, returns what it ended up as
function setNum(k, v) {
  const def = SETTINGS[k];
  v = Math.min(def.max, Math.max(def.min, Math.round(v)));
  if (v !== live()[k]) change(k, v);
  return v;
}

// typed numbers only go out once you're done with the box (enter, or clicking away)
function NumInput({ k, value, can, label }) {
  const ref = useRef(null);
  const [draft, setDraft] = useState(null);
  useEffect(() => {
    const n = ref.current;
    const commit = () => { setNum(k, parseInt(n.value, 10) || SETTINGS[k].min); setDraft(null); };
    n.addEventListener('change', commit);
    return () => n.removeEventListener('change', commit);
  }, [k]);
  const def = SETTINGS[k];
  return (
    <input
      ref={ref} type="number" inputMode="numeric" data-num={k} min={def.min} max={def.max} value={draft ?? value}
      disabled={!can} aria-label={label}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

function Settings({ s, host }) {
  // steppers: tap for one, hold to keep going
  const hold = useRef(null);
  useEffect(() => {
    const stop = () => {
      if (!hold.current) return;
      clearTimeout(hold.current.timer);
      hold.current = null;
    };
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
    return () => { stop(); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); };
  }, []);
  const press = (e, k, d) => {
    if (!host || e.currentTarget.disabled) return;
    hold.current = { v: live()[k] };
    const tick = (delay) => {
      const h = hold.current;
      h.v = setNum(k, h.v + d);
      h.timer = setTimeout(() => hold.current === h && tick(Math.max(40, delay * 0.8)), delay);
    };
    sfx.click();
    tick(400);
  };

  return (
    <div className="settings">
      {Object.entries(SETTINGS).map(([k, def]) => {
        const [label, fmt] = SETTING_LABELS[k];
        const off = k === 'rerolls' && s.settings.mode === 'same';
        const can = host && !off;
        const v = s.settings[k];
        return (
          <div key={k} className={`setting${off ? ' off' : ''}`}>
            <span className="setting-label">{label}</span>
            {def.options ? (
              <div className={`seg${host ? '' : ' readonly'}`}>
                {def.options.map((o) => (
                  <button key={o} className={v === o ? 'on' : ''} disabled={!can} onClick={() => { sfx.click(); change(k, o); }}>{fmt(o)}</button>
                ))}
              </div>
            ) : (
              <div className={`stepper${host ? '' : ' readonly'}`}>
                <button aria-label="Less" disabled={!(can && v > def.min)} onPointerDown={(e) => press(e, k, -1)}>&minus;</button>
                <NumInput k={k} value={v} can={can} label={label} />
                <button aria-label="More" disabled={!(can && v < def.max)} onPointerDown={(e) => press(e, k, 1)}>+</button>
                <span className="range-hint">{`${def.min}–${def.max}`}</span>
              </div>
            )}
            {k === 'mode' && <span className="setting-hint">{MODE_HINTS[s.settings.mode]}</span>}
          </div>
        );
      })}
    </div>
  );
}

function Rules({ s, host }) {
  return (
    <div className="rules">
      {Object.entries(TOGGLES).map(([k, t]) => {
        const on = !!s.settings[k];
        const extra = k === 'gifs' && on ? ` ${gifCount(s.settings.packs).toLocaleString()} GIFs in your packs.` : '';
        return (
          <button key={k} className={`rule${on ? ' on' : ''}`} role="switch" aria-checked={on} disabled={!host} onClick={() => { sfx.click(); change(k, !live()[k]); }}>
            <span className="rule-txt"><b>{t.title}</b><small>{t.desc + extra}</small></span>
            <span className="switch"><i /></span>
          </button>
        );
      })}
    </div>
  );
}

function Packs({ s, host }) {
  const chosen = new Set(s.settings.packs);
  const flip = (id) => {
    let packs = live().packs.filter((p) => p !== 'all');
    if (id === 'all') packs = ['all'];
    else if (packs.includes(id)) packs = packs.filter((p) => p !== id);
    else packs.push(id);
    if (!packs.length) { toast('Keep at least one pack on'); return; }
    sfx.click();
    change('packs', packs);
  };
  return (
    <div className="packs">
      {PACKS.filter((p) => packSize(p.id)).map((p) => (
        <button key={p.id} className={`pack${chosen.has(p.id) ? ' on' : ''}${p.id === 'all' ? ' everything' : ''}`} disabled={!host} onClick={() => flip(p.id)}>
          <span className="pack-top"><b>{p.name}</b><span className="pack-n">{packSize(p.id, s.settings.spicy).toLocaleString()}</span></span>
          <span className="pack-blurb">{p.blurb}</span>
        </button>
      ))}
    </div>
  );
}

function Players({ s, host }) {
  const online = s.players.filter((p) => p.online);
  const open = Math.max(4, Math.min(LIMITS.players, online.length + 2)) - online.length;
  return (
    <ul className="players">
      {online.map((p) => (
        <li key={p.pid} className={`player${p.pid === pid ? ' me' : ''}`}>
          <Avatar a={p.avatar} />
          <span className="pname">{p.name}</span>
          {p.pid === s.host && <span className="tag host" title="Host"><Icon name="crown" /></span>}
          {host && p.pid !== pid && (
            <button className="kick" data-act="kick" title={`Kick ${p.name}`} onClick={() => send({ t: 'kick', pid: p.pid })}><Icon name="close" /></button>
          )}
        </li>
      ))}
      {Array.from({ length: Math.max(0, open) }, (_, i) => (
        <li key={'open' + i} className="player empty"><span className="ghost-av" /><span>Open seat</span></li>
      ))}
    </ul>
  );
}

function StartBar({ s, host }) {
  const online = s.players.filter((p) => p.online);
  const counting = s.settings.autoStart && s.endsIn != null;
  const start = () => send({ t: 'start' });
  if (host) {
    const enough = online.length >= 2;
    if (s.loading) return <><p className="muted">Loading meme packs<span className="dots" /></p><button className="btn big primary" disabled>Starting</button></>;
    if (counting) return <><p className="muted">Starting by itself in <Secs />s</p><button className="btn big primary" data-act="start" onClick={start}>Start now</button></>;
    return (
      <>
        <p className="muted">{enough ? `${online.length} players in. Everyone here?` : <>Waiting for at least one more person<span className="dots" /></>}</p>
        <button className="btn big primary" data-act="start" disabled={!enough} onClick={start}>Start game</button>
      </>
    );
  }
  if (counting) return <p className="waiting">Game starts in <Secs />s</p>;
  const boss = s.players.find((p) => p.pid === s.host);
  return (
    <p className="waiting">
      {s.loading ? 'Loading meme packs' : s.settings.autoStart ? `Starts by itself once there are ${AUTO_START_PLAYERS}+ players` : `Waiting for ${boss ? boss.name : 'the host'} to start`}
      <span className="dots" />
    </p>
  );
}

export function Lobby({ s }) {
  const host = s.host === pid;
  const online = s.players.filter((p) => p.online);
  // packs overlap, so with more than one picked this is an upper bound
  const ids = s.settings.packs.includes('all') ? ['all'] : s.settings.packs;
  const total = ids.reduce((n, id) => n + packSize(id, s.settings.spicy), 0);

  const invite = () => {
    const link = inviteLink(s.code);
    // on a phone the link is going into a group chat anyway, so open the share sheet
    if (canShare()) navigator.share({ title: 'Meme Brawl', text: `Join my Meme Brawl room (${s.code})`, url: link }).catch(() => {});
    else navigator.clipboard?.writeText(link).then(() => toast('Invite link copied'), () => toast(link));
  };

  return (
    <main className="screen lobby">
      <Topbar s={s} />
      <div className="lobby-grid">
        <div className="lobby-side">
          <section className="card code-card">
            <span className="eyebrow">Room code</span>
            <div className="code mono">{s.code}</div>
            <button className="btn small" data-act="copy" onClick={invite}><Icon name="link" />{` ${canShare() ? 'Share' : 'Copy'} invite link`}</button>
          </section>
          <section className="card settings-card">
            <h2 className="card-title">Settings <span className="hint">{host ? '' : 'host picks'}</span></h2>
            <Settings s={s} host={host} />
          </section>
        </div>
        <div className="lobby-main">
          <section className="card players-card">
            <h2 className="card-title">Players <span className="count">{`${online.length}/${LIMITS.players}`}</span></h2>
            <Players s={s} host={host} />
          </section>
          <section className="card rules-card">
            <h2 className="card-title">Rules</h2>
            <Rules s={s} host={host} />
          </section>
          <section className="card packs-card">
            <h2 className="card-title">Meme packs <span className="pack-total">{`${ids.length > 1 ? 'up to ' : ''}${total.toLocaleString()} templates`}</span></h2>
            <Packs s={s} host={host} />
          </section>
        </div>
      </div>
      <div className="lobby-cta"><StartBar s={s} host={host} /></div>
    </main>
  );
}
