/* ============================================================
   ui.js · 通用 UI：Toast / Modal / Loading / 图表 / 图标
   ============================================================ */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const U = HY.util;
const ui = HY.ui = {};

/* ---------- Toast ---------- */
let toastTimer = null;
ui.toast = function(msg, ms){
  const el = document.getElementById('toast');
  if(!el) return;
  el.textContent = msg;
  el.hidden = false;
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>{ el.hidden = true; }, ms || 2400);
};

/* ---------- Loading ---------- */
ui.loading = function(show, text){
  const el = document.getElementById('loading');
  if(!el) return;
  if(show){ document.getElementById('loadingText').textContent = text || '正在加载…'; el.hidden = false; }
  else el.hidden = true;
};

/* ---------- Modal ---------- */
ui.modal = function(opts){
  const root = document.getElementById('modalRoot');
  const toast = document.getElementById('toast');
  if(toast) toast.hidden = true;
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  const extraClass = String(opts.className || '').split(/\s+/).filter(c => /^[a-zA-Z0-9_-]+$/.test(c)).join(' ');
  mask.innerHTML = `<div class="modal${extraClass ? ' ' + extraClass : ''}" role="dialog" aria-modal="true" aria-labelledby="m-title">
    ${opts.title ? `<h2 id="m-title">${U.esc(opts.title)}</h2>` : ''}
    <div class="modal-body">${opts.html || ''}</div>
    ${opts.actions ? `<div class="modal-actions">${opts.actions}</div>` : ''}
  </div>`;
  root.appendChild(mask);
  const close = () => { mask.remove(); document.body.classList.remove('no-scroll'); };
  mask.addEventListener('click', e => { if(e.target === mask) close(); });
  document.body.classList.add('no-scroll');
  return { el: mask, close };
};

ui.confirm = function(title, msg, okText, danger){
  return new Promise(resolve => {
    let settled = false;
    const finish = value => { if(settled) return; settled = true; resolve(value); };
    const m = ui.modal({
      title,
      html: `<p class="muted" style="font-size:13px;line-height:1.8">${U.esc(msg)}</p>`,
      actions: `<button class="btn btn-ghost" data-act="cancel">取消</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${U.esc(okText || '确定')}</button>`
    });
    m.el.querySelector('[data-act="cancel"]').onclick = () => { m.close(); finish(false); };
    m.el.querySelector('[data-act="ok"]').onclick = () => { m.close(); finish(true); };
    // 点击遮罩关闭等同于取消，避免确认 Promise 永远悬空。
    m.el.addEventListener('click', e => { if(e.target === m.el){ m.close(); finish(false); } });
  });
};

/* ---------- 图片查看 ---------- */
ui.zoom = function(src, minWidth){
  const mask = document.createElement('div');
  mask.className = 'zoom-mask';
  mask.innerHTML = `<button class="zoom-close" aria-label="关闭">✕</button><img src="${U.escAttr(src)}" alt="题目图片">`;
  document.body.appendChild(mask);
  document.body.classList.add('no-scroll');
  const img = mask.querySelector('img');
  const fit = () => {
    const nw = img.naturalWidth || 0;
    const nh = img.naturalHeight || 0;
    if(!nw || !nh) return;
    const maxW = Math.max(1, window.innerWidth - 24);
    const maxH = Math.max(1, window.innerHeight - 24);
    const wanted = Math.max(nw, Number(minWidth) || 0);
    const scale = Math.min(maxW / nw, maxH / nh, wanted / nw);
    img.style.width = Math.round(nw * scale) + 'px';
    img.style.height = Math.round(nh * scale) + 'px';
  };
  img.onload = fit;
  if(img.complete) fit();
  const close = () => { mask.remove(); document.body.classList.remove('no-scroll'); };
  mask.addEventListener('click', e => { if(e.target === mask || e.target.classList.contains('zoom-close')) close(); });
};

/* ---------- 环形进度 ---------- */
ui.ring = function(pct, size, opts){
  size = size || 56;
  const stroke = (opts && opts.stroke) || 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = U.clamp(pct || 0, 0, 1);
  const color = (opts && opts.color) || 'var(--primary)';
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="var(--line)" stroke-width="${stroke}"/>
    <circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}"
      stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c*(1-p)}"
      transform="rotate(-90 ${size/2} ${size/2})"/>
    ${opts && opts.label !== false ? `<text x="50%" y="52%" text-anchor="middle" dominant-baseline="middle"
      font-size="${size*0.22}" font-family="var(--font-en)" font-weight="650" fill="var(--text)">${Math.round(p*100)}%</text>` : ''}
  </svg>`;
};

/* ---------- 折线图 ---------- */
ui.lineChart = function(series, opts){
  opts = opts || {};
  const w = opts.width || 640, h = opts.height || 200;
  const pad = { l:38, r:16, t:14, b:30 };
  const n = series.length || 1;
  const maxV = Math.max(1, ...series.map(s => s.value));
  const x = i => pad.l + (w - pad.l - pad.r) * (n === 1 ? 0.5 : i / (n-1));
  const y = v => pad.t + (h - pad.t - pad.b) * (1 - v / maxV);
  const pts = series.map((s,i) => `${x(i)},${y(s.value)}`).join(' ');
  const area = `${pad.l},${h-pad.b} ${pts} ${x(n-1)},${h-pad.b}`;
  const labels = series.map((s,i) => (i % Math.max(1, Math.ceil(n/6)) === 0 || i === n-1)
    ? `<text x="${x(i)}" y="${h-8}" text-anchor="middle" font-size="11" fill="var(--text-3)">${U.esc(s.label)}</text>` : '').join('');
  const step = Math.max(1, Math.ceil(maxV/4));
  const ticks = [];
  for(let v = Math.floor(maxV); v > 0; v -= step) ticks.push(v);
  ticks.push(0);
  const grid = ticks.map(v => {
    const yy = y(v);
    return `<line x1="${pad.l}" y1="${yy}" x2="${w-pad.r}" y2="${yy}" stroke="var(--line)" stroke-width="1" stroke-dasharray="2 3"/>
      <text x="${pad.l-7}" y="${yy+3.5}" text-anchor="end" font-size="11" fill="var(--text-3)">${v}</text>`;
  }).join('');
  return `<div class="chart-wrap"><svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="趋势图">
    ${grid}
    <polygon points="${area}" fill="${opts.fill || 'var(--primary-soft)'}" opacity=".7"/>
    <polyline points="${pts}" fill="none" stroke="${opts.color || 'var(--primary)'}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
    ${series.map((s,i)=>`<circle cx="${x(i)}" cy="${y(s.value)}" r="2.6" fill="${opts.color || 'var(--primary)'}"/>`).join('')}
    ${labels}
  </svg></div>`;
};

/* ---------- 横向条 ---------- */
ui.hBars = function(items, opts){
  opts = opts || {};
  if(!items.length) return `<p class="muted small" style="padding:12px 0">暂无数据</p>`;
  return `<div style="display:flex;flex-direction:column;gap:12px">${items.map(it => {
    const tag = it.href ? 'a' : 'div';
    const href = it.href ? ` href="${U.escAttr(it.href)}" aria-label="进入${U.escAttr(it.label)}"` : '';
    return `<${tag} class="hbar-row"${href} style="display:flex;align-items:center;gap:10px;text-decoration:none;color:inherit">
      <span style="width:${opts.labelW||92}px;font-size:12px;color:var(--text-2);flex:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${U.esc(it.label)}</span>
      <div class="bar" style="flex:1"><i style="width:${it.graded === false ? 0 : Math.round((it.pct||0)*100)}%"></i></div>
      <span style="width:44px;text-align:right;font-family:var(--font-en);font-size:11px;color:var(--text-3);flex:none">${it.graded === false ? '—' : Math.round((it.pct||0)*100)+'%'}</span>
    </${tag}>`;
  }).join('')}</div>`;
};

/* ---------- 热力图 ---------- */
ui.heatmap = function(dayMap, weeks){
  weeks = weeks || 26;
  const today = new Date();
  const cells = [];
  const start = new Date(today);
  start.setDate(today.getDate() - (weeks * 7 - 1));
  // 对齐到周一
  const offset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - offset);
  const totalDays = weeks * 7;
  const vals = [];
  for(let i=0;i<totalDays;i++){
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = U.dateStr(d);
    const v = (dayMap[key] && dayMap[key].answered) || 0;
    vals.push(v);
  }
  const max = Math.max(1, ...vals);
  const lv = v => v === 0 ? '' : v <= max*0.25 ? 'l1' : v <= max*0.5 ? 'l2' : v <= max*0.75 ? 'l3' : 'l4';
  return `<div style="overflow-x:auto"><div class="heatmap" style="grid-template-columns:repeat(${weeks},1fr);grid-auto-flow:column;grid-template-rows:repeat(7,1fr)">
    ${vals.map(v=>`<span class="heat-cell ${lv(v)}" title="${v} 题"></span>`).join('')}
  </div></div>
  <div class="heat-legend"><span>少</span><span class="heat-cell"></span><span class="heat-cell l1"></span><span class="heat-cell l2"></span><span class="heat-cell l3"></span><span class="heat-cell l4"></span><span>多</span></div>`;
};

/* ---------- 空状态 ---------- */
ui.empty = function(title, desc, btnText, btnHref, icon){
  return `<div class="empty">
    <div class="empty-ic">${icon || iconSvg('book')}</div>
    <h3>${U.esc(title)}</h3>
    <p>${U.esc(desc || '')}</p>
    ${btnText ? `<a class="btn btn-primary" href="${btnHref || '#/library'}">${U.esc(btnText)}</a>` : ''}
  </div>`;
};

/* ---------- 图标 ---------- */
function iconSvg(name){
  const p = {
    book:'<path d="M4 5.5A2.5 2.5 0 016.5 3H20v18H6.5A2.5 2.5 0 00-4 0z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M4 18.5A2.5 2.5 0 016.5 16H20" fill="none" stroke="currentColor" stroke-width="1.5"/>',
    check:'<path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    search:'<circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.6"/>',
    chart:'<path d="M5 19V9M10 19V5M15 19v-7M20 19v-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    clock:'<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 7v5l3 2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    trash:'<path d="M4 7h16M9 7V5h6v2M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    download:'<path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'
  };
  return `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${p[name] || p.book}</svg>`;
}
ui.icon = iconSvg;

/* ---------- 抽屉 ---------- */
ui.openSheet = function(html){
  ui.closeSheet();
  const oldDrawer = document.getElementById('sheetDrawer');
  if(oldDrawer) oldDrawer.remove();
  const mask = document.createElement('div');
  mask.className = 'sheet-mask';
  mask.id = 'sheetMask';
  const drawer = document.createElement('div');
  drawer.className = 'sheet-drawer';
  drawer.id = 'sheetDrawer';
  drawer.innerHTML = html;
  document.body.appendChild(mask);
  document.body.appendChild(drawer);
  requestAnimationFrame(()=>drawer.classList.add('open'));
  mask.addEventListener('click', ui.closeSheet);
};
ui.closeSheet = function(){
  const d = document.getElementById('sheetDrawer');
  const m = document.getElementById('sheetMask');
  if(d){ d.classList.remove('open'); setTimeout(()=>d.remove(), 260); }
  if(m) m.remove();
};

})();
