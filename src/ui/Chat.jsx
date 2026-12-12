// one panel for the whole session, it sits on top of whatever screen is showing
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { pid, send } from '../room.js';
import { sfx } from '../sfx.js';
import { Avatar, Icon } from './bits.jsx';

export function Chat({ s }) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(0); // last message you've had the panel open for
  const [text, setText] = useState('');
  const log = useRef(null);
  const input = useRef(null);
  const msgs = s.chat || [];
  const last = msgs.length ? msgs[msgs.length - 1].n : 0;
  const fresh = open ? 0 : msgs.filter((m) => m.n > seen && m.pid !== pid).length;

  useEffect(() => { if (open) setSeen(last); }, [open, last]);
  useEffect(() => { if (open) input.current.focus(); }, [open]);
  // opening it takes you to the newest messages, not wherever the log was left
  useLayoutEffect(() => { if (open) log.current.scrollTop = log.current.scrollHeight; }, [open]);

  // The log only redraws when a message comes in, and only jumps to the bottom if you were already
  // there or the panel is open. Whether you were at the bottom has to be read before the redraw.
  const shown = useRef(0);
  const stick = useRef(true);
  if (last !== shown.current && log.current) {
    const n = log.current;
    stick.current = n.scrollHeight - n.scrollTop - n.clientHeight < 40;
  }
  const lines = useMemo(() => msgs.map((m) => {
    const p = s.players.find((x) => x.pid === m.pid);
    return (
      <li key={m.n} className={m.pid === pid ? 'mine' : ''}>
        {p && <Avatar a={p.avatar} />}
        <div><b>{p ? p.name : 'Someone'}</b><span>{m.text}</span></div>
      </li>
    );
  }), [last]);
  useLayoutEffect(() => {
    if (last === shown.current) return;
    shown.current = last;
    if (stick.current || open) log.current.scrollTop = log.current.scrollHeight;
    // a little blip for new messages while it's closed, not for your own
    if (!open && fresh && msgs[msgs.length - 1].pid !== pid) sfx.click();
  }, [last]);

  const submit = (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    send({ t: 'chat', text: t });
    setText('');
  };

  return createPortal(
    <div className={`chat${open ? ' open' : ''}`} onKeyDown={(e) => { if (e.key === 'Escape' && open) setOpen(false); }}>
      <button className="chat-fab" aria-label="Chat" onClick={() => setOpen(true)}>
        <Icon name="chat" />
        {fresh > 0 && <span className="chat-badge">{fresh > 9 ? '9+' : fresh}</span>}
      </button>
      <div className="chat-panel" hidden={!open}>
        <div className="chat-head"><b>Chat</b><button className="icon-btn sm" aria-label="Close chat" onClick={() => setOpen(false)}><Icon name="close" /></button></div>
        <ol className="chat-log" ref={log}>
          {lines.length ? lines : <li className="empty muted small">No messages yet. Say hi.</li>}
        </ol>
        <form className="chat-form" onSubmit={submit}>
          <input ref={input} maxLength={200} placeholder="Say something" autoComplete="off" aria-label="Chat message" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="icon-btn" type="submit" aria-label="Send"><Icon name="send" /></button>
        </form>
      </div>
    </div>,
    document.body,
  );
}
