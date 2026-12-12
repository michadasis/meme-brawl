import { RATINGS } from '../config.js';
import { pid, send } from '../room.js';
import { sfx } from '../sfx.js';
import { Avatar, Clock, HostSkip, Icon, Meme, TimeBar, Topbar, useKeys } from './bits.jsx';

export function Vote({ s }) {
  const v = s.vote;
  const leader = s.settings.leader;
  const noBuddy = s.settings.noBuddy || s.settings.mode === 'relaxed';
  const canBuddy = !v.mine && !noBuddy;

  const rate = (i) => {
    sfx.vote(i);
    send({ t: 'vote', rating: i });
  };
  const buddy = () => {
    if (v.buddyUsed) return;
    sfx.click();
    send({ t: 'buddy' });
  };

  // 1 2 3 to rate and B for buddy, so people on a laptop don't have to aim
  useKeys((e) => {
    if (v.mine || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest?.('input, textarea, [contenteditable]')) return;
    const n = ['1', '2', '3'].indexOf(e.key);
    if (n >= 0) rate(n);
    else if (canBuddy && (e.key || '').toLowerCase() === 'b') buddy();
  });

  const voted = v.voted.map((id) => s.players.find((p) => p.pid === id)).filter(Boolean);
  return (
    <main className="screen vote">
      <Topbar s={s}>
        <span className="pill">{`Meme ${v.idx + 1} of ${v.count}`}</span>{!leader && <Clock />}<HostSkip s={s} label={leader ? 'Next meme' : 'Skip'} />
      </Topbar>
      {!leader && <TimeBar />}
      <div className="vote-body">
        <div className="vote-meme"><Meme meme={v.meme} /></div>
        <aside className="vote-side">
          <div className="rate-box">
            {v.mine ? (
              <div className="mine-note"><b>This one's yours.</b><span>Act natural. Nobody knows yet.</span></div>
            ) : (
              <>
                <div className="rate-btns">
                  {RATINGS.map((r, i) => (
                    <button
                      key={r.key} data-rate={i} onClick={() => rate(i)}
                      className={`rate-btn ${r.key}${v.myVote === i ? ' picked' : ''}${v.myVote != null && v.myVote !== i ? ' dim' : ''}`}
                    >
                      <Icon name={r.key} /><span>{r.label}</span><kbd>{i + 1}</kbd>
                    </button>
                  ))}
                </div>
                {canBuddy && (
                  <button
                    className={`buddy-btn${v.buddy ? ' on' : ''}`} data-act="buddy" disabled={v.buddyUsed} onClick={buddy}
                    title={v.buddy ? 'Tap again to take it back' : v.buddyUsed ? 'Already used this round' : 'Back this meme and get half of what it scores. Once per round.'}
                  >
                    <Icon name="buddy" /><span>Meme buddy</span><kbd>B</kbd>
                  </button>
                )}
              </>
            )}
          </div>
          <div className="voted">
            <span className="eyebrow">Rated</span>
            <div className="faces">
              {voted.length
                ? voted.map((p) => <span key={p.pid} className="mini done" title={p.name}><Avatar a={p.avatar} /></span>)
                : <span className="muted small">Nobody yet</span>}
            </div>
          </div>
          {leader && s.host !== pid && <p className="muted small">The host moves on when everyone is ready.</p>}
        </aside>
      </div>
    </main>
  );
}
