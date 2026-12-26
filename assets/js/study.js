/* ============================================================
   study.js · 54 科学习引擎（首批 12 科 + 第二批 20 科 + 第三批 20 科 + 第四批 8 科）
   一个页面壳，按科目配置切换主训练台：
   map / lab / gallery / tree / case / timeline / flow / router
   ============================================================ */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const U = HY.util, ui = HY.ui, D = HY.data;
const V = HY.views = HY.views || {};
const DATA = window.HY_STUDY || {subjects:{}, order:[]};

const TYPE_LABEL = {
  map:'定位图谱', lab:'参数实验台', gallery:'形态卡', tree:'分类树',
  case:'病例六段', timeline:'时间轴', flow:'流程路径', router:'主诉分流'
};

function cfg(id){ return DATA.subjects[id] || null; }
function esc(s){ return U && U.esc ? U.esc(s == null ? '' : s) : String(s == null ? '' : s); }
function attr(s){ return esc(s).replace(/"/g,'&quot;'); }
function has(id){ return !!cfg(id); }

function countOfPrimary(p){
  if(!p) return 0;
  if(p.type === 'map') return p.variant === 'layers' ? (p.layers||[]).length : (p.regions||[]).length;
  if(p.type === 'lab') return (p.controls||[]).length;
  if(p.type === 'gallery') return (p.items||[]).length;
  if(p.type === 'tree') return (p.groups||[]).reduce((n,g)=>n+(g.items || g.drugs || []).length,0);
  if(p.type === 'case') return (p.cases||[]).length;
  if(p.type === 'timeline') return (p.nodes||[]).length;
  if(p.type === 'flow') return p.chips ? (p.chips||[]).length : (p.steps||[]).length;
  if(p.type === 'router') return (p.items||[]).length;
  return 0;
}
function badgeOf(p){
  if(!p) return '';
  const n = countOfPrimary(p);
  if(p.type === 'map') return n + (p.variant === 'layers' ? ' 层定位卡' : ' 个区域卡');
  if(p.type === 'lab') return n + ' 个可调参数';
  if(p.type === 'gallery') return n + ' 张形态卡';
  if(p.type === 'tree') return n + ' 张分类卡';
  if(p.type === 'case') return n + ' 个病例';
  if(p.type === 'timeline') return n + ' 个时间节点';
  if(p.type === 'flow') return n + (p.chips ? ' 个入口' : ' 步流程');
  if(p.type === 'router') return n + ' 个主诉入口';
  return n + ' 张卡';
}
function chapterName(s, id){
  const ch = (s.chapters||[]).find(c=>c.id === id);
  return ch ? ch.name : '';
}
function chapterCount(s, id){
  const ch = (s.chapters||[]).find(c=>c.id === id);
  return ch ? ch.count : 0;
}

/* 科目页上的入口卡：app.js 调用，保持科目页与学习页口径一致 */
HY.study = {
  data: DATA,
  has,
  config: cfg,
  badge: badgeOf,
  gateHTML(id){
    const c = cfg(id);
    if(!c) return '';
    const p = c.primary || {};
    return `<a class="study-gate" href="#/study/${attr(id)}" aria-label="进入${attr(c.name)}学习引擎">
      <span class="sg-orb">${esc(c.icon || '学')}</span>
      <span class="sg-copy">
        <span class="sg-kicker">LEARNING ENGINE · ${esc(c.mode)}</span>
        <b>${esc(c.tagline)}</b>
        <span>${esc(badgeOf(p))} · ${c.days.length} 天路径</span>
      </span>
      <span class="sg-go">进入学习引擎 <i>›</i></span>
    </a>`;
  }
};

/* ---------------- 7 天路径本地进度 ---------------- */
function readDone(id){
  try{
    const v = JSON.parse(localStorage.getItem('hy_study_' + id) || '[]');
    return Array.isArray(v) ? v.filter(x=>Number.isInteger(x)) : [];
  }catch(e){ return []; }
}
function writeDone(id, arr){
  try{ localStorage.setItem('hy_study_' + id, JSON.stringify(Array.from(new Set(arr)).sort((a,b)=>a-b))); }catch(e){}
}
function firstUndone(id, days){
  const done = readDone(id);
  const i = days.findIndex((d,idx)=>!done.includes(idx));
  return i >= 0 ? i : 0;
}
function startChapter(s, chapterId, fallbackTitle){
  const ch = (s.chapters||[]).find(c=>c.id === chapterId);
  if(!ch){ ui.toast('本章暂未找到'); return; }
  HY.app.startPractice({ mode:'chapter', subjectId:s.id, chapterId:ch.id, title:ch.name + ' · ' + s.name });
}

/* ---------------- 通用片段 ---------------- */
function chapterBtn(s, chapterId, label){
  if(!chapterId) return '';
  const name = chapterName(s, chapterId);
  if(!name) return '';
  return `<button class="study-link" data-chapter="${attr(chapterId)}" type="button">
    ${esc(label || '练关联题')} <span>${esc(name)} · ${U.fmtNum(chapterCount(s, chapterId))} 题</span> <i>›</i>
  </button>`;
}
function sectionHead(kicker, title, sub, badge){
  return `<div class="study-section-head">
    <div><span class="study-kicker">${esc(kicker)}</span><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>
    ${badge ? `<span class="study-count-badge">${esc(badge)}</span>` : ''}
  </div>`;
}
function kv(label, value){
  if(!value) return '';
  return `<div class="study-kv"><span>${esc(label)}</span><p>${esc(value)}</p></div>`;
}
function detailShell(kicker, title, body, chapter, s, actionLabel){
  return `<div class="study-detail-inner">
    <div class="study-detail-head"><span class="study-detail-kicker">${esc(kicker)}</span><h3>${esc(title)}</h3></div>
    <div class="study-detail-body">${body || ''}</div>
    ${chapterBtn(s, chapter, actionLabel || '练这一张卡')}
  </div>`;
}

/* ---------------- 1. 图谱 ---------------- */
function bodySVG(){
  return `<svg class="body-svg" viewBox="0 0 220 430" aria-hidden="true" focusable="false">
    <ellipse cx="110" cy="48" rx="27" ry="34"></ellipse>
    <path d="M92 82 C80 88 64 94 55 107 L40 169 L46 174 L61 137 L72 147 L76 218 L70 300 L72 340 L82 342 L90 301 L91 238 L110 238 L129 238 L130 301 L138 342 L148 340 L150 300 L144 218 L148 147 L159 137 L174 174 L180 169 L165 107 C156 94 140 88 128 82 L128 105 L92 105 Z"></path>
    <path d="M76 218 C74 236 76 256 83 264 L110 272 L137 264 C144 256 146 236 144 218"></path>
    <path d="M90 105 C91 92 103 84 110 84 C117 84 129 92 130 105"></path>
    <path d="M92 342 L90 394 L92 416 L105 416 L109 394 L110 342"></path>
    <path d="M130 342 L128 394 L126 416 L139 416 L142 394 L144 342"></path>
    <path d="M80 416 L108 416 M126 416 L140 416"></path>
    <circle cx="110" cy="48" r="3.2"></circle><circle cx="110" cy="218" r="2.8"></circle>
  </svg>`;
}
function renderMap(root, s, p){
  const isLayers = p.variant === 'layers';
  const list = isLayers ? (p.layers||[]) : (p.regions||[]);
  const container = document.createElement('div');
  container.className = 'study-primary-body';
  if(isLayers){
    container.innerHTML = `<div class="layer-map">
      <div class="layer-stack">${list.map((x,i)=>`<button class="layer-card" data-layer="${attr(x.id)}" type="button" aria-pressed="false">
        <span class="layer-no">${String(i+1).padStart(2,'0')}</span>
        <b>${esc(x.name)}</b>
        <span>${esc(x.key)}</span>
      </button>`).join('')}</div>
      <div class="layer-detail" id="layerDetail"></div>
      ${p.redFlag ? `<p class="study-warn"><b>红线</b>${esc(p.redFlag)}</p>` : ''}
      ${p.windows ? `<div class="stroke-window"><span class="study-kicker">TIME WINDOW</span>${p.windows.map(w=>`<div class="stroke-step"><b>${esc(w.time)}</b><span>${esc(w.title)}</span><p>${esc(w.body)}</p></div>`).join('')}</div>` : ''}
    </div>`;
    root.appendChild(container);
    const detail = container.querySelector('#layerDetail');
    const buttons = Array.from(container.querySelectorAll('[data-layer]'));
    function show(item){
      buttons.forEach(b=>{
        const on = b.dataset.layer === item.id;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      detail.innerHTML = detailShell('定位层 · ' + item.name, item.name,
        kv(item.signsLabel || '常见表现', item.signs) + kv(item.keyLabel || '定位抓手', item.key), item.chapter, s, '练这一层');
    }
    buttons.forEach((b,i)=>b.addEventListener('click',()=>show(list[i])));
    if(list[0]) show(list[0]);
  }else{
    container.innerHTML = `<div class="body-map">
      <div class="body-canvas">${bodySVG()}<span class="body-label label-head">头颈</span><span class="body-label label-thorax">胸腹</span><span class="body-label label-pelvis">盆会阴</span><span class="body-label label-leg">下肢</span>
        ${list.map((r,i)=>`<button class="hotspot" data-region="${attr(r.id)}" type="button" style="--x:${r.x}%;--y:${r.y}%" aria-label="${attr(r.name)}">
          <span>${String(i+1).padStart(2,'0')}</span><b>${esc(r.name)}</b>
        </button>`).join('')}
      </div>
      <div class="map-detail" id="mapDetail"></div>
    </div>`;
    root.appendChild(container);
    const detail = container.querySelector('#mapDetail');
    const buttons = Array.from(container.querySelectorAll('[data-region]'));
    function show(region){
      buttons.forEach(b=>{
        const on = b.dataset.region === region.id;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      detail.innerHTML = detailShell('区域卡 · ' + region.name, region.name,
        kv('关键结构', region.structures) + kv('毗邻', region.adjacent) + kv('临床卡点', region.clinical) +
        `<p class="study-prompt">${esc(region.prompt)}</p>`, region.chapter, s, '练这一区');
    }
    buttons.forEach((b,i)=>b.addEventListener('click',()=>show(list[i])));
    if(list[0]) show(list[0]);
  }
}

/* ---------------- 2. 参数实验台 ---------------- */
function renderLab(root, s, p){
  const container = document.createElement('div');
  container.className = 'study-primary-body lab-shell';
  const calc = p.calc || 'hemodynamic';
  const controls = p.controls || [];
  const outputs = p.outputs || [
    {key:'co', label:'CO', unit:'L/min', dec:1},
    {key:'map', label:'MAP', unit:'mmHg', dec:0}
  ];
  const formulas = p.formulas || [
    '$CO = HR \\times SV / 1000$',
    '$MAP = CO \\times TPR$'
  ];
  container.innerHTML = `<div class="lab-top">
    <div class="lab-controls">${controls.map(c=>`<label class="lab-control">
      <span class="lab-control-label"><span>${esc(c.label)}</span><b data-val="${attr(c.key)}">${c.value}</b><small>${esc(c.unit)}</small></span>
      <input type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${c.value}" data-slider="${attr(c.key)}" aria-label="${attr(c.label)}">
      <span class="lab-range"><i>${c.min}</i><i>${c.max}</i></span>
    </label>`).join('')}
      <div class="lab-presets">${(p.presets||[]).map((x,i)=>`<button class="${i===0?'on':''}" data-preset="${i}" type="button">${esc(x.label)}</button>`).join('')}</div>
    </div>
    <div class="lab-output">
      <span class="study-kicker">LIVE OUTPUT</span>
      <div class="lab-formulas">${formulas.map(f=>`<div class="formula">${f}</div>`).join('')}</div>
      <div class="lab-results">${outputs.map(o=>`<div><span>${esc(o.label)}</span><b data-out="${attr(o.key)}">—</b><em>${esc(o.unit || '')}</em></div>`).join('')}</div>
      <p class="lab-status" data-status>${esc(p.status || '拖动参数，观察结果如何变化。')}</p>
      <p class="lab-note">${esc(p.note || '')}</p>
    </div>
  </div>
  <div class="lab-chain">${(p.chain||[]).map((x,i)=>`<button class="chain-step ${i===0?'on':''}" data-chain="${i}" type="button"><span>${String(i+1).padStart(2,'0')}</span><b>${esc(x.title)}</b></button>`).join('')}</div>
  <div class="chain-detail" id="chainDetail"></div>`;
  root.appendChild(container);
  const sliders = Array.from(container.querySelectorAll('[data-slider]'));
  const status = container.querySelector('[data-status]');
  const outEls = {};
  outputs.forEach(o=>outEls[o.key] = container.querySelector(`[data-out="${o.key}"]`));

  function fmtOut(v, dec){
    if(!Number.isFinite(v)) return '—';
    return dec == null ? String(Math.round(v)) : v.toFixed(dec);
  }
  function setStatus(text, tone){
    status.textContent = text;
    status.className = 'lab-status' + (tone ? ' ' + tone : '');
  }
  function update(){
    const vals = {};
    sliders.forEach(el=>vals[el.dataset.slider] = Number(el.value));
    const res = {};
    if(calc === 'sample'){
      const rate = vals.p / 100;
      const err = vals.e / 100;
      const z = vals.z;
      const n0 = err > 0 ? z * z * rate * (1 - rate) / (err * err) : Infinity;
      const n = Number.isFinite(n0) && vals.N > 1 ? n0 / (1 + (n0 - 1) / vals.N) : n0;
      res.n0 = Math.ceil(n0);
      res.n = Math.ceil(n);
      if(err <= 0.02) setStatus('允许误差很小：样本量会快速上升，先确认这个精度是否必要。', 'high');
      else if(err >= 0.08) setStatus('允许误差较大：样本量较小，但结论也更粗。', 'low');
      else setStatus('在常用精度范围内：再检查抽样框、应答率和实际可行性。', 'ok');
    } else if(calc === 'diagnostic'){
      const tp = vals.tp, fp = vals.fp, fn = vals.fn, tn = vals.tn;
      const sens = tp + fn > 0 ? tp / (tp + fn) * 100 : NaN;
      const spec = tn + fp > 0 ? tn / (tn + fp) * 100 : NaN;
      const ppv = tp + fp > 0 ? tp / (tp + fp) * 100 : NaN;
      const npv = tn + fn > 0 ? tn / (tn + fn) * 100 : NaN;
      res.sens = sens; res.spec = spec; res.ppv = ppv; res.npv = npv;
      if(!Number.isFinite(ppv) || !Number.isFinite(npv)) setStatus('四格表存在空格，先补齐再解释预测值。', 'low');
      else if(sens < 50 || spec < 50) setStatus('敏感度或特异度偏低：这项检查不足以单独排除或确诊。', 'high');
      else if(ppv < 50) setStatus('PPV 偏低：阳性结果仍需结合患病率与复核检查。', 'low');
      else setStatus('敏感度、特异度与预测值已更新；注意 PPV/NPV 会随患病率变化。', 'ok');
    } else if(calc === 'dilution'){
      const c1 = vals.c1, v1 = vals.v1, c2 = vals.c2;
      const v2 = c2 > 0 ? c1 * v1 / c2 : Infinity;
      res.v2 = v2;
      res.dil = Number.isFinite(v2) ? Math.max(0, v2 - v1) : Infinity;
      if(c2 > c1) setStatus('目标浓度高于母液：简单稀释做不到，需换母液或浓缩。', 'high');
      else setStatus('先按 $C_1V_1=C_2V_2$ 算终体积，再倒推需要加入的稀释液。', 'ok');
    } else {
      const co = vals.hr * vals.sv / 1000;
      const map = co * vals.tpr;
      res.co = co; res.map = map;
      if(map < 70){ setStatus('MAP 偏低：灌注不足风险上升。', 'low'); }
      else if(map > 100){ setStatus('MAP 偏高：先看是 CO 还是 TPR 在推高。', 'high'); }
      else { setStatus('MAP 在 70–100：代偿范围内，继续看 CO 与组织灌注。', 'ok'); }
    }
    outputs.forEach(o=>{
      const el = outEls[o.key];
      if(el) el.textContent = fmtOut(res[o.key], o.dec);
    });
    container.querySelectorAll('[data-val]').forEach(el=>el.textContent = vals[el.dataset.val]);
    container.querySelectorAll('[data-preset]').forEach(b=>b.classList.remove('on'));
  }
  sliders.forEach(el=>el.addEventListener('input', update));
  container.querySelectorAll('[data-preset]').forEach((b,idx)=>{
    b.addEventListener('click',()=>{
      const preset = p.presets[idx];
      sliders.forEach(el=>{
        if(preset[el.dataset.slider] != null) el.value = preset[el.dataset.slider];
      });
      update();
      b.classList.add('on');
    });
  });
  const chainDetail = container.querySelector('#chainDetail');
  const chainBtns = Array.from(container.querySelectorAll('[data-chain]'));
  function showChain(i){
    const x = p.chain[i];
    chainBtns.forEach(b=>b.classList.toggle('on', Number(b.dataset.chain) === i));
    chainDetail.innerHTML = `<div class="chain-body"><span class="study-kicker">STEP ${String(i+1).padStart(2,'0')} / ${String(p.chain.length).padStart(2,'0')}</span><b>${esc(x.title)}</b><p>${esc(x.body)}</p></div>`;
  }
  chainBtns.forEach((b,i)=>b.addEventListener('click',()=>showChain(i)));
  if(p.chain && p.chain.length) showChain(0);
  update();
}

/* ---------------- 3. 形态卡 ---------------- */
function renderGallery(root, s, p){
  const container = document.createElement('div');
  container.className = 'study-primary-body gallery-shell';
  const items = p.items || [];
  container.innerHTML = `<div class="slice-grid">${items.map((x,i)=>`<button class="slice-card" data-slice="${attr(x.id)}" type="button" aria-pressed="false">
    <span class="slice-visual pattern-${attr(x.pattern)}"><i>形态示意</i></span>
    <span class="slice-copy"><b>${esc(x.title)}</b><small>${esc(x.tag)}</small></span>
  </button>`).join('')}</div>
  <div class="slice-detail" id="sliceDetail"></div>
  <p class="study-note">${esc(p.note || '')}</p>`;
  root.appendChild(container);
  const detail = container.querySelector('#sliceDetail');
  const cards = Array.from(container.querySelectorAll('[data-slice]'));
  function show(item){
    cards.forEach(b=>{
      const on = b.dataset.slice === item.id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    detail.innerHTML = detailShell('形态卡 · ' + item.tag, item.title,
      `<div class="slice-views">
        <div class="slice-view"><span>${esc(item.lowLabel || '低倍')}</span><p>${esc(item.low)}</p></div>
        <div class="slice-view"><span>${esc(item.highLabel || '高倍')}</span><p>${esc(item.high)}</p></div>
      </div>
      ${kv('一句话定性', item.key)}
      <p class="study-warn"><b>易错点</b>${esc(item.pitfall)}</p>
      <div class="ask-list"><span>同图可问</span>${(item.asks||[]).map(a=>`<p>${esc(a)}</p>`).join('')}</div>`,
      item.chapter, s, '练这一张卡');
  }
  cards.forEach((b,i)=>b.addEventListener('click',()=>show(items[i])));
  if(items[0]) show(items[0]);
}

/* ---------------- 4. 分类树 ---------------- */
const FIELD_LABEL = {
  class:'家族', target:'作用靶点', effect:'治疗效应', adverse:'主要不良反应',
  contra:'禁忌证', use:'临床用途', site:'部位', signs:'典型表现', imaging:'影像',
  management:'处理原则', risk:'风险', diagnosis:'最可能诊断', next:'下一步', pitfall:'易混点'
};
function renderTree(root, s, p){
  const container = document.createElement('div');
  container.className = 'study-primary-body tree-shell';
  const groups = p.groups || [];
  const flat = [];
  groups.forEach(g=>(g.items || g.drugs || []).forEach(x=>flat.push({group:g, item:x})));
  container.innerHTML = `<div class="tree-board">
    <div class="tree-groups">${groups.map((g,gi)=>`<div class="tree-group" data-group="${gi}">
      <div class="tree-group-head"><b>${esc(g.name)}</b><span>${esc(g.hint || '')}</span></div>
      <div class="tree-items">${(g.items || g.drugs || []).map((x,i)=>`<button class="tree-item" data-tree="${gi}-${i}" type="button" aria-pressed="false">
        <span>${String(i+1).padStart(2,'0')}</span><b>${esc(x.name)}</b>
      </button>`).join('')}</div>
    </div>`).join('')}</div>
    <div class="tree-detail" id="treeDetail"></div>
  </div>
  ${p.redFlag ? `<p class="study-warn"><b>红线</b>${esc(p.redFlag)}</p>` : ''}`;
  root.appendChild(container);
  const detail = container.querySelector('#treeDetail');
  const buttons = Array.from(container.querySelectorAll('[data-tree]'));
  function show(gi, ii){
    const g = groups[gi], item = (g.items || g.drugs || [])[ii];
    buttons.forEach(b=>{
      const on = b.dataset.tree === gi + '-' + ii;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const body = item.fields
      ? item.fields.map(f=>kv(f.label, f.value)).join('')
      : Object.keys(FIELD_LABEL).map(k=>item[k] ? kv(FIELD_LABEL[k], item[k]) : '').join('');
    detail.innerHTML = detailShell(g.name + ' · ' + (item.class || '卡片'), item.name, body, item.chapter, s, '练这一类');
  }
  buttons.forEach(b=>{
    const [gi,ii] = b.dataset.tree.split('-').map(Number);
    b.addEventListener('click',()=>show(gi,ii));
  });
  if(flat[0]) show(0,0);
}

/* ---------------- 5. 病例六段 ---------------- */
function caseBody(s, c, stepIndex){
  const step = c.steps[stepIndex] || c.steps[0];
  return `<div class="case-summary">
    <div><span class="study-kicker">SIMULATED CASE</span><b>${esc(c.title)}</b><p>${esc(c.demo)}</p></div>
    <div class="vitals">${(c.vitals||[]).map(v=>`<span>${esc(v)}</span>`).join('')}</div>
  </div>
  <div class="case-steps">${(c.steps||[]).map((x,i)=>`<button class="case-step ${i===stepIndex?'on':''}" data-case-step="${i}" type="button" aria-pressed="${i===stepIndex?'true':'false'}"><span>${esc(x.k)}</span><b>${esc(x.title)}</b></button>`).join('')}</div>
  <div class="case-detail" id="caseDetail">${detailShell('病例第 ' + (stepIndex+1) + ' 段', step.title, kv('这一段做什么', step.body), step.chapter, s, '练这个系统')}</div>`;
}
function renderCase(root, s, p){
  const container = document.createElement('div');
  container.className = 'study-primary-body case-shell';
  const cases = p.cases || [];
  container.innerHTML = `<div class="case-chips">${cases.map((c,i)=>`<button class="${i===0?'on':''}" data-case="${i}" type="button">${esc(c.label)}</button>`).join('')}</div>
  <div id="caseBody"></div><p class="study-note">${esc(p.note || '')}</p>`;
  root.appendChild(container);
  const body = container.querySelector('#caseBody');
  let activeCase = 0, activeStep = 0;
  function paint(){
    body.innerHTML = caseBody(s, cases[activeCase], activeStep);
    body.querySelectorAll('[data-case-step]').forEach(b=>b.addEventListener('click',()=>{ activeStep = Number(b.dataset.caseStep); paint(); }));
  }
  container.querySelectorAll('[data-case]').forEach((b,i)=>b.addEventListener('click',()=>{
    activeCase = i; activeStep = 0;
    container.querySelectorAll('[data-case]').forEach(x=>x.classList.toggle('on', Number(x.dataset.case) === i));
    paint();
  }));
  if(cases[0]) paint();
}

/* ---------------- 6. 时间轴 ---------------- */
function renderTimeline(root, s, p){
  const container = document.createElement('div');
  container.className = 'study-primary-body timeline-shell';
  const nodes = p.nodes || [];
  container.innerHTML = `<div class="timeline-rail">${nodes.map((x,i)=>`<button class="timeline-node" data-time="${i}" type="button" aria-pressed="false">
    <span>${esc(x.label)}</span><b>${esc(x.sub)}</b>
  </button>`).join('')}</div>
  <div class="timeline-detail" id="timeDetail"></div>
  <p class="study-note">${esc(p.note || '')}</p>
  ${p.emergency ? `<div class="emergency-block"><div class="study-section-head"><div><span class="study-kicker">RED FLAG</span><h2>急症第一分钟</h2><p>先按顺序稳住，再讨论病因。</p></div></div><div class="emergency-grid">${p.emergency.map(x=>`<div class="emergency-card"><b>${esc(x.title)}</b><p>${esc(x.first)}</p>${chapterBtn(s, x.chapter, '练这一急症')}</div>`).join('')}</div></div>` : ''}`;
  root.appendChild(container);
  const detail = container.querySelector('#timeDetail');
  const btns = Array.from(container.querySelectorAll('[data-time]'));
  function show(i){
    const x = nodes[i];
    btns.forEach(b=>{
      const on = Number(b.dataset.time) === i;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    detail.innerHTML = detailShell('时间节点 · ' + x.sub, x.label,
      kv(x.meta1Label || '激素背景', x.meta1 || x.hormone) +
      kv(x.meta2Label || '子宫内膜 / 胎盘', x.meta2 || x.endo) +
      kv(x.keyLabel || '临床抓手', x.key), x.chapter, s, '练这个节点');
  }
  btns.forEach((b,i)=>b.addEventListener('click',()=>show(i)));
  if(nodes[0]) show(0);
}

/* ---------------- 7. 流程路径 ---------------- */
function flowBody(s, steps, stepIndex, chip){
  const step = steps[stepIndex] || steps[0];
  const chapter = step.chapter || (chip && chip.chapter) || '';
  return `${chip ? `<div class="flow-context"><span class="study-kicker">入口 · ${esc(chip.label)}</span><p>${esc(chip.summary)}</p></div>` : ''}
  <div class="flow-track">${steps.map((x,i)=>`<button class="flow-step ${i===stepIndex?'on':''}" data-flow-step="${i}" type="button" aria-pressed="${i===stepIndex?'true':'false'}"><span>${esc(x.k)}</span><b>${esc(x.title)}</b></button>`).join('')}</div>
  <div class="flow-detail" id="flowDetail">${detailShell('流程第 ' + (stepIndex+1) + ' 步', step.title,
    kv('这一段做什么', step.body) + (step.check ? kv('检查抓手', step.check) : '') + (step.risk ? kv('常见风险', step.risk) : ''),
    chapter, s, '练这一步')}</div>`;
}
function renderFlow(root, s, p){
  const container = document.createElement('div');
  container.className = 'study-primary-body flow-shell';
  const chips = p.chips || [];
  let activeChip = 0, activeStep = 0;
  container.innerHTML = `${chips.length ? `<div class="flow-chips">${chips.map((x,i)=>`<button class="${i===0?'on':''}" data-flow-chip="${i}" type="button">${esc(x.label)}</button>`).join('')}</div>` : ''}
  <div id="flowBody"></div>
  ${p.options ? `<div class="option-grid">${p.options.map(x=>`<div class="option-card"><span>方案选择</span><b>${esc(x.name)}</b><p>${esc(x.when)}</p><small>看住：${esc(x.watch)}</small></div>`).join('')}</div>` : ''}
  <p class="study-note">${esc(p.note || '')}</p>`;
  root.appendChild(container);
  const body = container.querySelector('#flowBody');
  const stepsFor = () => chips.length ? (chips[activeChip].steps || []) : (p.steps || []);
  function paint(){
    body.innerHTML = flowBody(s, stepsFor(), activeStep, chips.length ? chips[activeChip] : null);
    body.querySelectorAll('[data-flow-step]').forEach(b=>b.addEventListener('click',()=>{ activeStep = Number(b.dataset.flowStep); paint(); }));
  }
  container.querySelectorAll('[data-flow-chip]').forEach((b,i)=>b.addEventListener('click',()=>{
    activeChip = i; activeStep = 0;
    container.querySelectorAll('[data-flow-chip]').forEach(x=>x.classList.toggle('on', Number(x.dataset.flowChip) === i));
    paint();
  }));
  if(stepsFor().length) paint();
}

/* ---------------- 8. 主诉分流 ---------------- */
function renderRouter(root, s, p){
  const container = document.createElement('div');
  container.className = 'study-primary-body router-shell';
  const items = p.items || [];
  container.innerHTML = `<div class="router-grid">${items.map((x,i)=>`<button class="router-card" data-router="${i}" type="button" aria-pressed="false">
    <span>${String(i+1).padStart(2,'0')}</span><b>${esc(x.label)}</b><small>先问：${esc(x.ask)}</small>
  </button>`).join('')}</div>
  <div class="router-detail" id="routerDetail"></div>
  <p class="study-note">${esc(p.note || '')}</p>`;
  root.appendChild(container);
  const detail = container.querySelector('#routerDetail');
  const cards = Array.from(container.querySelectorAll('[data-router]'));
  function show(i){
    const x = items[i];
    cards.forEach(b=>{
      const on = Number(b.dataset.router) === i;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    detail.innerHTML = detailShell('主诉分流 · ' + x.label, x.label,
      kv('先问什么', x.ask) + kv('先查什么', x.inspect) +
      `<p class="study-warn"><b>红线</b>${esc(x.redFlag)}</p>` + kv('下一步', x.next),
      x.chapter, s, '练这个主诉');
  }
  cards.forEach((b,i)=>b.addEventListener('click',()=>show(i)));
  if(items[0]) show(0);
}

/* ---------------- 页面 ---------------- */
function primarySection(s, c){
  const p = c.primary;
  const badge = badgeOf(p);
  return `<section class="study-section study-primary-section" data-primary-type="${attr(p.type)}">
    ${sectionHead('CORE LAB · ' + (TYPE_LABEL[p.type] || '训练台'), p.title, p.hint, badge)}
    <div class="study-primary-mount" id="studyPrimaryMount"></div>
  </section>`;
}
function actionsSection(c){
  return `<section class="study-section">
    ${sectionHead('TRAINING MOVES', '这一科怎么练', '把规划里的动作变成可执行的顺序；先做前三条，再加后面的。', c.actions.length + ' 个动作')}
    <div class="study-action-list">${c.actions.map((x,i)=>`<div class="study-action"><span>${String(i+1).padStart(2,'0')}</span><p>${esc(x)}</p></div>`).join('')}</div>
  </section>`;
}
function pathSection(s, c){
  const done = readDone(s.id);
  const n = done.filter(i=>i>=0 && i<c.days.length).length;
  return `<section class="study-section">
    ${sectionHead('7-DAY PATH', '7 天落地路径', '每天只抓一个重点；点“进入本章”直接做这一天的题。', n + ' / ' + c.days.length + ' 已完成')}
    <div class="study-path-grid" id="studyPathGrid">${c.days.map((d,i)=>`<div class="path-card ${done.includes(i)?'done':''}" data-path-day="${i}">
      <div class="path-top"><span class="path-day">${esc(d.label)}</span><button class="path-check ${done.includes(i)?'on':''}" data-toggle-day="${i}" type="button" aria-label="标记 ${esc(d.label)} 完成" aria-pressed="${done.includes(i)?'true':'false'}">${done.includes(i)?'✓':'○'}</button></div>
      <b>${esc(d.title)}</b>
      <p>${esc(chapterName(s,d.chapter) || '按主题回顾')}${chapterCount(s,d.chapter)?` · ${U.fmtNum(chapterCount(s,d.chapter))} 题`:''}</p>
      ${d.chapter ? `<button class="path-start" data-chapter="${attr(d.chapter)}" type="button">进入本章 <i>›</i></button>` : ''}
    </div>`).join('')}</div>
  </section>`;
}
function metricsSection(c){
  return `<section class="study-section study-metrics">
    ${sectionHead('CHECKPOINT', '这一科怎样算过关', '不只看刷了多少题；按规划里的指标回看。')}
    <div class="metrics-card"><span class="metrics-mark">✓</span><p>${esc(c.metrics)}</p></div>
    <p class="study-foot-note">已开放 ${DATA.order.length} 科 · 学习引擎 1.2 · 题库与背诵手册保持原有入口</p>
  </section>`;
}

V.study = async function(root, id){
  if(!id){ U.go('library'); return; }
  const c = cfg(id);
  const s = await D.loadSubjectMeta(id);
  if(!c){
    root.innerHTML = `<div class="page-head"><div class="page-kicker">学习引擎</div><h1 class="page-title">${esc(s.name)}</h1><p class="page-desc">这一科还没接入学习引擎。</p></div>
      <div class="study-empty"><p>当前已开放 ${DATA.order.length} 科。你可以先回科目页继续刷题、看背诵手册，后续批次会按规划逐步接入。</p><a class="btn btn-primary" href="#/subject/${attr(id)}">返回科目</a><a class="btn btn-ghost" href="#/handbook/${attr(id)}">背诵手册</a></div>`;
    return;
  }
  const progress = await HY.db.getAll('progress');
  const pmap = D.progressMap(progress);
  const st = D.subjectStats(s, pmap);
  const first = firstUndone(id, c.days);
  const firstDay = c.days[first];
  const doneCount = readDone(id).filter(i=>i < c.days.length).length;

  root.innerHTML = `<div class="study-page">
    <div class="study-topbar"><a class="study-back" href="#/subject/${attr(id)}">‹ 返回科目</a><span class="study-topcode">${esc(c.batch || 'P0')} · ${esc(c.mode)}</span></div>
    <header class="study-hero">
      <div class="study-hero-top"><span class="study-pill">LEARNING ENGINE</span><span class="study-icon">${esc(c.icon || '学')}</span></div>
      <h1>${esc(c.name)}<span>学习引擎</span></h1>
      <p class="study-tagline">${esc(c.tagline)}</p>
      <p class="study-lead">${esc(c.lead)}</p>
      <div class="study-hero-meta">
        <span><b>${U.fmtNum(s.count)}</b> 题</span><span><b>${s.chapters.length}</b> 章</span><span><b>${st.done}</b> 已做</span><span><b>${esc(c.mode)}</b></span>
      </div>
      <div class="study-hero-actions">
        <button class="btn btn-primary" id="studyStart" type="button">${doneCount>=c.days.length?'从 D1 复习':'开始 ' + esc(firstDay?.label || 'D1')} · ${esc(firstDay?.title || '今日第一步')}</button>
        <button class="btn btn-ghost" id="studyWrong" type="button">本科错题</button>
      </div>
    </header>
    ${primarySection(s, c)}
    ${actionsSection(c)}
    ${pathSection(s, c)}
    ${metricsSection(c)}
  </div>`;

  const mount = root.querySelector('#studyPrimaryMount');
  if(c.primary.type === 'map') renderMap(mount, s, c.primary);
  else if(c.primary.type === 'lab') renderLab(mount, s, c.primary);
  else if(c.primary.type === 'gallery') renderGallery(mount, s, c.primary);
  else if(c.primary.type === 'tree') renderTree(mount, s, c.primary);
  else if(c.primary.type === 'case') renderCase(mount, s, c.primary);
  else if(c.primary.type === 'timeline') renderTimeline(mount, s, c.primary);
  else if(c.primary.type === 'flow') renderFlow(mount, s, c.primary);
  else if(c.primary.type === 'router') renderRouter(mount, s, c.primary);
  else mount.innerHTML = '<p class="small muted">这个训练台正在整理。</p>';

  root.querySelector('#studyStart').onclick = () => {
    const day = c.days[firstUndone(id, c.days)] || c.days[0];
    if(day && day.chapter) startChapter(s, day.chapter);
    else ui.toast('先从本页的 7 天路径开始');
  };
  root.querySelector('#studyWrong').onclick = async () => {
    const wrongs = await HY.db.getAll('wrong');
    const ids = wrongs.filter(w=>w.subjectId === s.id).map(w=>w.qid);
    if(!ids.length){ ui.toast('本科还没有错题，先按路径做一组'); return; }
    HY.app.startPractice({ mode:'wrong', subjectId:s.id, qids:ids, title:'错题回访 · ' + s.name });
  };

  const page = root.querySelector('.study-page');
  page.addEventListener('click', e=>{
    const ch = e.target.closest('[data-chapter]');
    if(ch){ e.preventDefault(); startChapter(s, ch.dataset.chapter); return; }
    const check = e.target.closest('[data-toggle-day]');
    if(check){
      e.preventDefault(); e.stopPropagation();
      const i = Number(check.dataset.toggleDay);
      const done = readDone(id);
      const next = done.includes(i) ? done.filter(x=>x !== i) : done.concat(i);
      writeDone(id, next);
      const card = check.closest('[data-path-day]');
      if(card) card.classList.toggle('done', next.includes(i));
      check.classList.toggle('on', next.includes(i));
      check.setAttribute('aria-pressed', next.includes(i) ? 'true' : 'false');
      check.textContent = next.includes(i) ? '✓' : '○';
      // 只更新路径区的计数，避免影响其他 section 的 badge
      const pathSection = page.querySelector('.study-path-grid');
      const pathBadge = pathSection && pathSection.closest('.study-section') && pathSection.closest('.study-section').querySelector('.study-count-badge');
      if(pathBadge){
        const valid = next.filter(x=>x>=0 && x<c.days.length).length;
        pathBadge.textContent = valid + ' / ' + c.days.length + ' 已完成';
        const startBtn = page.querySelector('#studyStart');
        if(startBtn){
          const day = c.days[firstUndone(id, c.days)] || c.days[0];
          startBtn.textContent = (valid >= c.days.length ? '从 D1 复习' : '开始 ' + (day?.label || 'D1')) + ' · ' + (day?.title || '今日第一步');
        }
      }
    }
  });
};
})();
