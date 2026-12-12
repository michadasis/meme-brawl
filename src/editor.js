// Caption editor: text boxes sit on the template and can be dragged around and stretched sideways,
// the actual typing happens in the list next to it (way less painful on phones than editing on the image).
import { LIMITS, TEXT_COLORS } from './config.js';
import { boxStyle, template, watchSize } from './meme.js';
import { media } from './templates.js';
import { $, $$, clamp, el, esc } from './util.js';
import { ICON } from './icons.js';

const MIN_W = 0.12;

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

export function createEditor({ meme, onChange }) {
  const t = template(meme.tpl);
  const boxes = meme.boxes.map((b) => ({ ...b }));
  // the size the player picked; the box shrinks below it when the text gets long, and grows back to it
  const base = boxes.map((b) => b.size);
  let sel = 0;
  let locked = false;

  const root = el(`<div class="editor">
    <div class="stage-wrap">
      <div class="meme editing" style="--ar:${t.w / t.h};aspect-ratio:${t.w}/${t.h}">
        ${media(t)}
      </div>
    </div>
    <div class="panel">
      <div class="tpl-name" title="${esc(t.name)}">${esc(t.name)}</div>
      <div class="rows"></div>
      <button class="btn small quiet add" type="button">${ICON.plus} Add text box</button>
    </div>
  </div>`);
  const stage = $('.meme', root);
  const rows = $('.rows', root);
  const stopWatch = watchSize(stage);

  const changed = () => onChange && onChange(get());
  const get = () => ({ tpl: meme.tpl, boxes: boxes.map((b) => ({ ...b })) });

  function boxNode(b, i) {
    return el(`<div class="mbox${i === sel ? ' sel' : ''}" data-i="${i}" style="${boxStyle(b)}">
      <div class="mtext${b.caps ? ' caps' : ''}${b.text.trim() ? '' : ' empty'}">${esc(b.text.trim() ? b.text : 'Text ' + (i + 1))}</div>
      <i class="grip l" data-grip="l"></i><i class="grip r" data-grip="r"></i>
    </div>`);
  }

  function rowNode(b, i) {
    const c = TEXT_COLORS[b.color];
    return el(`<div class="row${i === sel ? ' sel' : ''}" data-i="${i}">
      <span class="num">${i + 1}</span>
      <input class="txt" type="text" maxlength="${LIMITS.text}" placeholder="Text ${i + 1}" value="${esc(b.text)}" autocomplete="off" spellcheck="false">
      <div class="tools">
        <button type="button" class="tool swatch" data-act="color" title="Text colour" style="--fill:${c.fill};--stroke:${c.stroke}"></button>
        <button type="button" class="tool" data-act="smaller" title="Smaller">A-</button>
        <button type="button" class="tool" data-act="bigger" title="Bigger">A+</button>
        <button type="button" class="tool${b.caps ? ' on' : ''}" data-act="caps" title="All caps">ABC</button>
        <button type="button" class="tool del" data-act="del" title="Remove box">${ICON.close}</button>
      </div>
    </div>`);
  }

  function renderAll() {
    $$('.mbox', stage).forEach((n) => n.remove());
    boxes.forEach((b, i) => stage.append(boxNode(b, i)));
    rows.replaceChildren(...boxes.map(rowNode));
    $('.add', root).disabled = locked || boxes.length >= LIMITS.boxes;
    $$('input, button', root).forEach((n) => { if (!n.classList.contains('add')) n.disabled = locked; });
  }

  function refreshBox(i) {
    const b = boxes[i];
    const n = $(`.mbox[data-i="${i}"]`, stage);
    if (!n) return;
    const next = boxNode(b, i);
    n.replaceWith(next);
    fit(i, next);
  }

  // long captions get smaller instead of turning into a wall of text over the whole meme.
  // Measured on a hidden copy outside the stage: the stage is a CSS size container and Chrome hands back
  // stale sizes for things inside it while it's laying out.
  function fit(i, node) {
    const b = boxes[i];
    const W = stage.clientWidth;
    const maxH = stage.clientHeight * 0.34;
    if (!W || !maxH || !b.text.trim()) return;
    const probe = measurer();
    probe.style.width = (b.w * W) + 'px';
    probe.style.textTransform = b.caps ? 'uppercase' : 'none';
    probe.textContent = b.text;
    let size = base[i];
    const tall = (sz) => { probe.style.fontSize = (sz * W / 100) + 'px'; return probe.offsetHeight > maxH; };
    while (size > 3.5 && tall(size)) size = +(size - 0.5).toFixed(1);
    b.size = size;
    node.style.setProperty('--size', size);
  }


  function refreshRow(i) {
    const n = $(`.row[data-i="${i}"]`, rows);
    if (!n) return;
    const focused = document.activeElement && n.contains(document.activeElement) && document.activeElement.classList.contains('txt');
    const next = rowNode(boxes[i], i);
    n.replaceWith(next);
    if (focused) $('.txt', next).focus();
  }

  function select(i, focus = false) {
    sel = i;
    $$('.mbox', stage).forEach((n) => n.classList.toggle('sel', +n.dataset.i === i));
    $$('.row', rows).forEach((n) => n.classList.toggle('sel', +n.dataset.i === i));
    if (focus) {
      const input = $(`.row[data-i="${i}"] .txt`, rows);
      if (input) { input.focus(); input.select(); }
    }
  }

  /* ---------- panel ---------- */

  rows.addEventListener('input', (e) => {
    if (!e.target.classList.contains('txt')) return;
    const i = +e.target.closest('.row').dataset.i;
    boxes[i].text = e.target.value.slice(0, LIMITS.text);
    refreshBox(i);
    changed();
  });
  rows.addEventListener('focusin', (e) => {
    const row = e.target.closest('.row');
    if (row && +row.dataset.i !== sel) select(+row.dataset.i);
  });
  rows.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.classList.contains('txt')) return;
    e.preventDefault();
    const i = +e.target.closest('.row').dataset.i;
    if (i + 1 < boxes.length) select(i + 1, true);
    else e.target.blur();
  });
  rows.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || locked) return;
    const i = +btn.closest('.row').dataset.i;
    const b = boxes[i];
    select(i);
    switch (btn.dataset.act) {
      case 'color': b.color = (b.color + 1) % TEXT_COLORS.length; break;
      case 'smaller': b.size = base[i] = clamp(+(b.size - 1).toFixed(1), 3, 16); break;
      case 'bigger': b.size = base[i] = clamp(+(b.size + 1).toFixed(1), 3, 16); break;
      case 'caps': b.caps = !b.caps; break;
      case 'del':
        boxes.splice(i, 1);
        base.splice(i, 1);
        sel = clamp(sel, 0, boxes.length - 1);
        renderAll();
        changed();
        return;
    }
    refreshBox(i);
    refreshRow(i);
    changed();
  });

  $('.add', root).addEventListener('click', () => {
    if (locked || boxes.length >= LIMITS.boxes) return;
    // drop new boxes down the middle so they don't stack exactly on top of each other
    const y = clamp(0.3 + (boxes.length % 4) * 0.12, 0, 0.85);
    boxes.push({ x: 0.15, y, w: 0.7, text: '', size: 7, color: 0, caps: true });
    base.push(7);
    sel = boxes.length - 1;
    renderAll();
    select(sel, true);
    changed();
  });

  /* ---------- dragging on the image ---------- */

  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    const node = e.target.closest('.mbox');
    if (!node || locked) return;
    e.preventDefault();
    const i = +node.dataset.i;
    const b = boxes[i];
    const rect = stage.getBoundingClientRect();
    drag = {
      i, node, rect, mode: e.target.dataset.grip || 'move',
      sx: e.clientX, sy: e.clientY, ox: b.x, oy: b.y, ow: b.w, moved: false,
      hFrac: node.offsetHeight / rect.height,
    };
    node.setPointerCapture(e.pointerId);
    select(i);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = (e.clientX - drag.sx) / drag.rect.width;
    const dy = (e.clientY - drag.sy) / drag.rect.height;
    if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 4) drag.moved = true;
    if (!drag.moved) return;
    const b = boxes[drag.i];
    if (drag.mode === 'move') {
      b.x = clamp(drag.ox + dx, -0.02, Math.max(-0.02, 1.02 - b.w));
      b.y = clamp(drag.oy + dy, -0.05, Math.max(0, 1.02 - drag.hFrac));
    } else if (drag.mode === 'r') {
      b.w = clamp(drag.ow + dx, MIN_W, 1.1 - b.x);
    } else {
      const right = drag.ox + drag.ow;
      b.x = clamp(drag.ox + dx, -0.1, right - MIN_W);
      b.w = right - b.x;
    }
    drag.node.style.cssText = boxStyle(b);
  });
  const endDrag = () => {
    if (!drag) return;
    const { i, moved, mode, node } = drag;
    drag = null;
    if (moved && mode !== 'move') fit(i, node);
    if (moved) changed();
    else if (!matchMedia('(pointer: coarse)').matches || !boxes[i].text) select(i, true);
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  renderAll();

  return {
    el: root,
    get,
    setLocked(v) {
      locked = v;
      root.classList.toggle('locked', v);
      if (v && document.activeElement && root.contains(document.activeElement)) document.activeElement.blur();
      renderAll();
    },
    focusFirst() {
      // don't yank someone out of the chat box
      if (document.activeElement && document.activeElement.closest('.chat')) return;
      if (!matchMedia('(pointer: coarse)').matches) select(0, true);
    },
    destroy() { stopWatch(); },
  };
}
