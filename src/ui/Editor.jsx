// Caption editor: text boxes sit on the template and can be dragged around and stretched sideways,
// the actual typing happens in the list next to it (way less painful on phones than editing on the image).
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { LIMITS, TEXT_COLORS } from '../config.js';
import { boxStyle, sizeStyle, template, watchSize } from '../meme.js';
import { clamp } from '../util.js';
import { Icon, Media } from './bits.jsx';

const MIN_W = 0.12;
const coarse = () => matchMedia('(pointer: coarse)').matches;

let probeEl = null;
function measurer() {
  if (!probeEl) {
    probeEl = document.createElement('div');
    probeEl.className = 'mtext';
    probeEl.setAttribute('aria-hidden', 'true');
    probeEl.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden;pointer-events:none;';
    document.body.append(probeEl);
  }
  return probeEl;
}

export function Editor({ ref, initial, locked, onChange }) {
  const t = template(initial.tpl);
  const [boxes, setBoxes] = useState(() => initial.boxes.map((b) => ({ ...b })));
  // the size the player picked; the box shrinks below it when the text gets long, and grows back to it
  const base = useRef(initial.boxes.map((b) => b.size));
  const [sel, setSel] = useState(0);
  const root = useRef(null);
  const stage = useRef(null);
  const inputs = useRef([]);
  const wantFocus = useRef(null);
  const drag = useRef(null);
  // the live boxes. Every handler reads and writes these straight away, so two clicks in a row
  // never work off a render that hasn't happened yet
  const cur = useRef(boxes);
  const put = (next) => { cur.current = next; setBoxes(next); };

  useEffect(() => watchSize(stage.current), []);

  // tell the game about edits, but not about the boxes we started with
  const started = useRef(false);
  const report = useRef(onChange);
  useLayoutEffect(() => { report.current = onChange; });
  const tell = () => report.current?.({ tpl: initial.tpl, boxes: cur.current.map((b) => ({ ...b })) });
  useEffect(() => {
    if (!started.current) { started.current = true; return; }
    // a drag only counts once you let go
    if (!drag.current) tell();
  }, [boxes]);

  // a row that was just added doesn't have an input yet, so focusing it waits for the render
  useEffect(() => {
    const i = wantFocus.current;
    if (i == null) return;
    wantFocus.current = null;
    inputs.current[i]?.focus();
    inputs.current[i]?.select();
  });

  useEffect(() => {
    if (locked && root.current.contains(document.activeElement)) document.activeElement.blur();
  }, [locked]);

  function focusRow(i) {
    setSel(i);
    const n = inputs.current[i];
    if (n) { n.focus(); n.select(); } else wantFocus.current = i;
  }

  useImperativeHandle(ref, () => ({
    get: () => ({ tpl: initial.tpl, boxes: cur.current.map((b) => ({ ...b })) }),
    focusFirst() {
      // don't yank someone out of the chat box
      if (document.activeElement && document.activeElement.closest('.chat')) return;
      if (!coarse()) focusRow(0);
    },
  }));

  // long captions get smaller instead of turning into a wall of text over the whole meme.
  // Measured on a hidden copy outside the stage: the stage is a CSS size container and Chrome hands back
  // stale sizes for things inside it while it's laying out.
  function fitted(b, i) {
    const W = stage.current.clientWidth;
    const maxH = stage.current.clientHeight * 0.34;
    if (!W || !maxH || !b.text.trim()) return b;
    const probe = measurer();
    probe.style.width = (b.w * W) + 'px';
    probe.style.textTransform = b.caps ? 'uppercase' : 'none';
    probe.textContent = b.text;
    let size = base.current[i];
    const tall = (sz) => { probe.style.fontSize = (sz * W / 100) + 'px'; return probe.offsetHeight > maxH; };
    while (size > 3.5 && tall(size)) size = +(size - 0.5).toFixed(1);
    return { ...b, size };
  }

  const edit = (i, change) => put(cur.current.map((b, j) => (j === i ? fitted({ ...b, ...change }, i) : b)));

  // Deleting used to redraw every row and anything else just that row, which dropped focus from whatever
  // was clicked in there (a caption box being typed in got it back). Same here, so Enter or space
  // doesn't fire the tool again.
  function letGo(i) {
    const n = document.activeElement;
    const row = n && n.closest && n.closest('.row');
    if (row && (i == null || (+row.dataset.i === i && !n.classList.contains('txt')))) n.blur();
  }

  function tool(i, act) {
    if (locked) return;
    const b = cur.current[i];
    setSel(i);
    letGo(act === 'del' ? null : i);
    if (act === 'del') {
      base.current.splice(i, 1);
      put(cur.current.filter((_, j) => j !== i));
      setSel(clamp(i, 0, cur.current.length - 1));
    } else if (act === 'color') edit(i, { color: (b.color + 1) % TEXT_COLORS.length });
    else if (act === 'caps') edit(i, { caps: !b.caps });
    else {
      const size = clamp(+(b.size + (act === 'bigger' ? 1 : -1)).toFixed(1), 3, 16);
      base.current[i] = size;
      edit(i, { size });
    }
  }

  function add() {
    const list = cur.current;
    if (locked || list.length >= LIMITS.boxes) return;
    // drop new boxes down the middle so they don't stack exactly on top of each other
    const y = clamp(0.3 + (list.length % 4) * 0.12, 0, 0.85);
    base.current.push(7);
    put([...list, { x: 0.15, y, w: 0.7, text: '', size: 7, color: 0, caps: true }]);
    focusRow(list.length);
  }

  /* ---------- dragging on the image ---------- */

  function grab(e, i) {
    if (locked) return;
    e.preventDefault();
    const node = e.currentTarget;
    const b = cur.current[i];
    const rect = stage.current.getBoundingClientRect();
    drag.current = {
      i, rect, mode: e.target.dataset.grip || 'move',
      sx: e.clientX, sy: e.clientY, ox: b.x, oy: b.y, ow: b.w, moved: false,
      hFrac: node.offsetHeight / rect.height,
    };
    node.setPointerCapture(e.pointerId);
    setSel(i);
  }

  function move(e) {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 4) d.moved = true;
    if (!d.moved) return;
    const dx = (e.clientX - d.sx) / d.rect.width;
    const dy = (e.clientY - d.sy) / d.rect.height;
    put(cur.current.map((o, j) => (j === d.i ? place(d, o, dx, dy) : o)));
  }

  function place(d, o, dx, dy) {
    const b = { ...o };
    if (d.mode === 'move') {
      b.x = clamp(d.ox + dx, -0.02, Math.max(-0.02, 1.02 - b.w));
      b.y = clamp(d.oy + dy, -0.05, Math.max(0, 1.02 - d.hFrac));
    } else if (d.mode === 'r') {
      b.w = clamp(d.ow + dx, MIN_W, 1.1 - b.x);
    } else {
      const right = d.ox + d.ow;
      b.x = clamp(d.ox + dx, -0.1, right - MIN_W);
      b.w = right - b.x;
    }
    return b;
  }

  function drop() {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    // stretching changes how the text wraps, so it might need to shrink again
    if (d.moved && d.mode !== 'move') edit(d.i, {});
    else if (d.moved) tell();
    else if (!d.moved && (!coarse() || !cur.current[d.i].text)) focusRow(d.i);
  }

  return (
    <div className={`editor${locked ? ' locked' : ''}`} ref={root}>
      <div className="stage-wrap">
        <div className="meme editing" ref={stage} style={sizeStyle(t)} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
          <Media t={t} />
          {boxes.map((b, i) => (
            <div key={i} className={`mbox${i === sel ? ' sel' : ''}`} data-i={i} style={boxStyle(b)} onPointerDown={(e) => grab(e, i)}>
              <div className={`mtext${b.caps ? ' caps' : ''}${b.text.trim() ? '' : ' empty'}`}>{b.text.trim() ? b.text : 'Text ' + (i + 1)}</div>
              <i className="grip l" data-grip="l" /><i className="grip r" data-grip="r" />
            </div>
          ))}
        </div>
      </div>
      <div className="panel">
        <div className="tpl-name" title={t.name}>{t.name}</div>
        <div className="rows">
          {boxes.map((b, i) => {
            const c = TEXT_COLORS[b.color];
            return (
              <div key={i} className={`row${i === sel ? ' sel' : ''}`} data-i={i}>
                <span className="num">{i + 1}</span>
                <input
                  ref={(n) => { inputs.current[i] = n; }}
                  className="txt" type="text" maxLength={LIMITS.text} placeholder={'Text ' + (i + 1)} value={b.text}
                  autoComplete="off" spellCheck="false" disabled={locked}
                  onFocus={() => i !== sel && setSel(i)}
                  onChange={(e) => edit(i, { text: e.target.value.slice(0, LIMITS.text) })}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    if (i + 1 < boxes.length) focusRow(i + 1);
                    else e.currentTarget.blur();
                  }}
                />
                <div className="tools">
                  <button type="button" className="tool swatch" title="Text colour" style={{ '--fill': c.fill, '--stroke': c.stroke }} disabled={locked} onClick={() => tool(i, 'color')} />
                  <button type="button" className="tool" title="Smaller" disabled={locked} onClick={() => tool(i, 'smaller')}>A-</button>
                  <button type="button" className="tool" title="Bigger" disabled={locked} onClick={() => tool(i, 'bigger')}>A+</button>
                  <button type="button" className={`tool${b.caps ? ' on' : ''}`} title="All caps" disabled={locked} onClick={() => tool(i, 'caps')}>ABC</button>
                  <button type="button" className="tool del" title="Remove box" disabled={locked} onClick={() => tool(i, 'del')}><Icon name="close" /></button>
                </div>
              </div>
            );
          })}
        </div>
        <button className="btn small quiet add" type="button" disabled={locked || boxes.length >= LIMITS.boxes} onClick={add}>
          <Icon name="plus" />{' Add text box'}
        </button>
      </div>
    </div>
  );
}
