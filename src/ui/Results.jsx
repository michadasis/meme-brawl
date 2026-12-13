import { useState } from 'react';
import { GALLERY_MAX, RATINGS } from '../config.js';
import { downloadMeme, template } from '../meme.js';
import { pid, send } from '../room.js';
import { toast } from '../notices.js';
import { Avatar, Clock, HostSkip, Icon, Meme, Secs, Topbar } from './bits.jsx';

const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n).toLocaleString();
const roundTotal = (p) => (p.round ? p.round.meme + p.round.buddy + p.round.bonus : 0);
const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : '');

function ranked(players) {
  const rows = players.filter((p) => p.online || p.score !== 0).slice().sort((a, b) => b.score - a.score);
  // equal scores share a place
  let place = 0;
  return rows.map((p, i) => {
    if (i === 0 || p.score !== rows[i - 1].score) place = i + 1;
    return { ...p, place };
  });
}

// the round delta only makes sense mid game, the podium is about the totals
function Ranks({ rows, breakdown = false, delta = true, className = 'ranks' }) {
  return (
    <ol className={className}>
      {rows.map((p, i) => {
        const r = p.round || { meme: 0, buddy: 0, bonus: 0 };
        const lines = [['Meme points', r.meme], ['Meme buddy', r.buddy], ['Buddies bonus', r.bonus]].filter(([, n]) => n);
        const total = roundTotal(p);
        return (
          <li key={p.pid} className={`${p.pid === pid ? 'me' : ''}${p.place === 1 ? ' lead' : ''}`} style={{ '--i': i }}>
            <div className="rank-main">
              <span className="place">{p.place}</span><Avatar a={p.avatar} />
              <span className="pname">{p.name}</span>
              {delta && total ? <span className={`delta ${total < 0 ? 'down' : ''}`}>{signed(total)}</span> : null}
              <span className="score">{p.score.toLocaleString()}</span>
            </div>
            {breakdown && lines.length > 0 && (
              <div className="rank-lines">
                {lines.map(([label, n]) => <span key={label}>{`${label} `}<b className={n < 0 ? 'down' : 'up'}>{signed(n)}</b></span>)}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function MemeCard({ g, i, s, points = true }) {
  const buddies = (g.buddies || []).map((id) => s.players.find((p) => p.pid === id)).filter(Boolean);
  const gif = !!template(g.meme.tpl)?.video;
  // GIFs take a few seconds to put together, the button shows how far along it is
  const [making, setMaking] = useState(null);
  const save = () => {
    if (making != null) return;
    if (gif) setMaking(0);
    downloadMeme(g.meme, `meme-brawl-${g.name}`, (p) => setMaking(p))
      .catch(() => toast(gif ? "Couldn't make that GIF, the video wouldn't load" : "Couldn't save that one, the image wouldn't load"))
      .finally(() => setMaking(null));
  };
  return (
    <figure className="gcard" style={{ '--i': i }}>
      <div className="gmeme"><Meme meme={g.meme} /></div>
      <figcaption>
        <div className="gtop">
          <span className="by">{g.avatar && <Avatar a={g.avatar} />}<span>{g.name}</span></span>
          {points && <span className={`gpts ${tone(g.points)}`}>{signed(g.points)}</span>}
          <button
            className={`icon-btn sm${making != null ? ' busy' : ''}`} onClick={save} disabled={making != null}
            title={making != null ? `Making the GIF ${Math.round(making * 100)}%` : gif ? 'Download GIF' : 'Download'}
          >
            <Icon name="download" />
          </button>
        </div>
        {points && (
          <div className="gbottom">
            {g.tally && (
              <span className="gtally">
                {RATINGS.map((r, k) => <span key={r.key} className={r.key}><Icon name={r.key} />{g.tally[k]}</span>)}
              </span>
            )}
            <span className="gbuddies" title={buddies.map((p) => p.name).join(', ')}>
              <Icon name="buddy" />{`${buddies.length} ${buddies.length === 1 ? 'buddy' : 'buddies'}`}
            </span>
          </div>
        )}
      </figcaption>
    </figure>
  );
}

export function Scores({ s }) {
  const last = s.round >= s.settings.rounds;
  const relaxed = s.settings.mode === 'relaxed';
  const leader = s.settings.leader;
  const host = s.host === pid;
  const recap = s.recap || [];
  const nextLabel = last ? 'Final results' : 'Next round';
  return (
    <main className="screen scores">
      <Topbar s={s}>
        <span className="pill">{`Round ${s.round} of ${s.settings.rounds}`}</span>{!leader && <Clock />}<HostSkip s={s} label={leader ? nextLabel : 'Skip'} />
      </Topbar>
      <div className={`scores-grid${relaxed ? ' relaxed' : ''}`}>
        <section className="recap">
          {s.emptyRound ? (
            <div className="no-memes">
              <b>Nobody made a meme.</b>
              <span>Bold strategy. No points for anyone this round.</span>
            </div>
          ) : (
            <>
              <h2 className="card-title">This round</h2>
              <div className="recap-grid">{recap.map((g, i) => <MemeCard key={i} g={g} i={i} s={s} points={!relaxed} />)}</div>
            </>
          )}
        </section>
        {!relaxed && (
          <section className="card board">
            <h2 className="card-title">Leaderboard</h2>
            <Ranks rows={ranked(s.players)} breakdown />
          </section>
        )}
      </div>
      <p className="next muted">
        {leader
          ? (host ? <>Hit <b>{nextLabel}</b> up top when everyone's done looking</> : <>Waiting for the host to move on<span className="dots" /></>)
          : <>{`${nextLabel} in `}<Secs />s</>}
      </p>
    </main>
  );
}

// the podium is the final result, it stays as it was when the game ended
export function Podium({ s: live }) {
  const [s] = useState(live);
  const relaxed = s.settings.mode === 'relaxed';
  const rows = ranked(s.players);
  const top = rows.slice(0, 3);
  const winners = rows.filter((p) => p.place === 1);
  const gallery = s.gallery || [];
  // a whole game without a single meme has no winner, so skip the stands
  const none = !gallery.length;
  const title = none ? 'Nobody made a single meme' : relaxed ? "That's a wrap" : winners.length > 1 ? "It's a tie" : `${winners[0]?.name || 'Nobody'} wins`;
  return (
    <main className="screen podium">
      <Topbar s={s} />
      <h1 className={`winner${none ? ' flat' : ''}`}>{title}</h1>
      {none && <p className="no-winner">No memes, no winner. Maybe write something next time.</p>}
      {!relaxed && !none && (
        <>
          <div className="stands">
            {[top[1], top[0], top[2]].map((p, i) => (p ? (
              <div key={p.pid} className={`stand s${p.place}`}>
                {p.place === 1 && <span className="crown"><Icon name="crown" /></span>}
                <Avatar a={p.avatar} />
                <b className="pname">{p.name}</b>
                <span className="score">{p.score.toLocaleString()}</span>
                <div className={`block p${[2, 1, 3][i]}`}><span>{p.place}</span></div>
              </div>
            ) : <div key={'blank' + i} className="stand blank" />))}
          </div>
          {rows.length > 3 && <Ranks rows={rows.slice(3)} delta={false} className="ranks rest" />}
        </>
      )}
      <div className="podium-cta">
        {s.host === pid
          ? <button className="btn big primary" data-act="again" onClick={() => send({ t: 'again' })}>Back to the lobby</button>
          : <p className="waiting">The host can start another game<span className="dots" /></p>}
      </div>
      {gallery.length > 0 && (
        <section className="gallery">
          <h2 className="card-title">
            {relaxed ? 'Every meme from this game' : 'Hall of fame to hall of shame'}
            {gallery.length >= GALLERY_MAX && <> <span className="hint">{`top ${GALLERY_MAX}`}</span></>}
          </h2>
          <div className="grid">{gallery.map((g, i) => <MemeCard key={i} g={g} i={i} s={s} points={!relaxed} />)}</div>
        </section>
      )}
    </main>
  );
}
