import { useEffect, useMemo, useRef, useState } from 'react';
import { hasText } from '../game.js';
import { defaultBoxes } from '../meme.js';
import { useFrame } from '../clock.js';
import { pid, send } from '../room.js';
import { toast } from '../notices.js';
import { sfx } from '../sfx.js';
import { debounce } from '../util.js';
import { Clock, DoneStrip, HostSkip, Icon, Topbar, useKeys } from './bits.jsx';
import { Editor } from './Editor.jsx';

export function Make({ s }) {
  const head = (
    <Topbar s={s}>
      <span className="pill">{`Round ${s.round} of ${s.settings.rounds}`}</span><Clock /><HostSkip s={s} label="End early" />
    </Topbar>
  );
  if (s.make && s.make.tpl) return <Making s={s} head={head} />;
  return (
    <main className="screen make sitout">
      {head}
      <section className="card center-card">
        <h2 className="card-title">You're in from the next round</h2>
        <p className="muted">You got here a little late for this one. You'll still get to rate everyone's memes in a sec.</p>
        <DoneStrip s={s} />
      </section>
    </main>
  );
}

function Making({ s, head }) {
  const m = s.make;
  const editor = useRef(null);
  const [initial] = useState(() => (m.draft && m.draft.tpl === m.tpl ? m.draft : { tpl: m.tpl, boxes: defaultBoxes() }));
  const pushDraft = useMemo(() => debounce((meme) => send({ t: 'draft', meme }), 450), []);
  useEffect(() => () => pushDraft.cancel(), [pushDraft]);

  useEffect(() => {
    if (m.done) return undefined;
    const t = setTimeout(() => editor.current?.focusFirst(), 1600);
    return () => clearTimeout(t);
  }, []);

  // the last few keystrokes might still be sitting in the debounce when time runs out
  const flushed = useRef(false);
  useFrame((t) => {
    if (!flushed.current && t.left < 1500) { flushed.current = true; pushDraft.flush(editor.current.get()); }
  });

  const done = () => {
    if (m.done) return;
    const meme = editor.current.get();
    if (!hasText(meme)) { toast('Write something on it first'); return; }
    pushDraft.cancel();
    sfx.click();
    send({ t: 'done', meme });
    toast('Meme submitted. Fingers crossed.');
  };
  const reroll = () => {
    pushDraft.cancel();
    sfx.click();
    send({ t: 'reroll' });
  };

  // ctrl/cmd + enter locks it in from anywhere, even mid caption
  useKeys((e) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.target.closest?.('.chat')) return;
    e.preventDefault();
    done();
  });

  const waiting = s.players.filter((p) => p.online && p.making && !p.done && p.pid !== pid);
  return (
    <main className="screen make">
      {head}
      <div className="make-body">
        <Editor ref={editor} initial={initial} locked={m.done} onChange={pushDraft} />
      </div>
      <div className="make-foot">
        <DoneStrip s={s} />
        <div className="locked-note" hidden={!m.done}>
          <span className="ok"><Icon name="check" /></span>
          <span><b>Locked in.</b> <span className="wait-on">{waiting.length ? `Waiting on ${waiting.length === 1 ? waiting[0].name : waiting.length + ' people'}` : 'Everyone is done'}</span></span>
          <button className="btn tiny" data-act="undone" onClick={() => send({ t: 'undone' })}><Icon name="pen" />{' Edit'}</button>
        </div>
        <div className="actions">
          {!m.same && (
            <button className="btn" data-act="reroll" disabled={m.rerolls <= 0 || m.done} onClick={reroll}>
              <Icon name="reroll" /><span>{m.rerolls > 0 ? `New template (${m.rerolls})` : 'No rerolls left'}</span>
            </button>
          )}
          <button className="btn primary" data-act="done" title="Ctrl + Enter" disabled={m.done} onClick={done}><Icon name="check" />{" I'm done"}</button>
        </div>
      </div>
    </main>
  );
}
