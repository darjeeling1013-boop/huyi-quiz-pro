/* ============================================================
   english.js · 英语学习：四级 / 六级 / 考研 · 单词 & 短语
   完整分级词库 + 卡片背诵 + 列表检索 + 跨词库进度
   ============================================================ */
(function(){
'use strict';
const V = window.HY.views = window.HY.views || {};
const INDEX = window.HY_ENGLISH_INDEX || { exams: [], totalWords: 0, totalPhrases: 0, sources: [] };
const PROGRESS_KEY = 'hy_english_progress_v1';
const DAILY_KEY = 'hy_english_daily_v1';
const PREFS_KEY = 'hy_english_prefs_v1';
const DISPLAY_KEY = 'hy_english_display_v1';
const FAV_KEY = 'hy_english_fav_v1';
const POS_KEY = 'hy_english_pos_v1';
const LAST_KEY = 'hy_english_last_v1';
const GOAL = 30;
const GROUP = 20;
const FORMAT_NAME = { docx:'DOCX', md:'Markdown', pdf:'PDF' };
const cache = {};
const pending = {};
let progress = readJSON(PROGRESS_KEY, {});
let favorites = readJSON(FAV_KEY, {});
let daily = readJSON(DAILY_KEY, {});
let positions = readJSON(POS_KEY, {});
let lastSeen = readJSON(LAST_KEY, {});

const state = {
  root: null,
  exam: 'KAOYAN',
  kind: 'words',
  view: 'card',
  filter: 'notknown',
  pos: 0,
  revealed: false,
  search: '',
  letter: '',
  listLimit: 80,
  fontScale: 1,
  wordFont: 'serif',
  resizeBound: false,
  seq: 0,
  loading: false,
  error: '',
  study: false,
};

function U(){ return window.HY.util; }
function readJSON(key, fallback){
  try{ const v = JSON.parse(localStorage.getItem(key) || 'null'); return v && typeof v === 'object' ? v : fallback; }
  catch(e){ return fallback; }
}
function saveJSON(key, value){
  try{ localStorage.setItem(key, JSON.stringify(value)); }catch(e){}
}
function today(){ return U().todayStr(); }
function examMeta(id){ return (INDEX.exams || []).find(x => x.id === id) || (INDEX.exams || [])[0] || { id:'CET4', name:'四级', words:0, phrases:0 }; }
function kindName(k){ return k === 'phrases' ? '短语' : '单词'; }
function filterLabel(v){
  return {all:'全部',notknown:'未掌握',known:'已掌握',unknown:'生词',fuzzy:'待复习',fav:'已收藏'}[v] || '全部';
}
function itemText(kind, x){ return kind === 'words' ? (x.w || '') : (x.p || ''); }
function itemMeaning(kind, x){ return x.t || ''; }
function itemId(kind, x){ return (kind === 'words' ? 'w:' : 'p:') + itemText(kind, x).trim().toLowerCase(); }
function statusOf(id){ return progress[id] || ''; }
function statusLabel(s){ return s === 'known' ? '已掌握' : s === 'fuzzy' ? '需复习' : s === 'unknown' ? '不认识' : '未学习'; }
function statusClass(s){ return s === 'known' ? 'known' : s === 'fuzzy' ? 'fuzzy' : s === 'unknown' ? 'unknown' : 'new'; }
function setStatus(id, s){
  if(s) progress[id] = s; else delete progress[id];
  saveJSON(PROGRESS_KEY, progress);
}
function isFav(id){ return !!favorites[id]; }
function saveFavs(){ saveJSON(FAV_KEY, favorites); }
function toggleFavorite(id){
  if(favorites[id]) delete favorites[id];
  else favorites[id] = 1;
  saveFavs();
  return !!favorites[id];
}
function migrateProgress(){
  let changed = false;
  Object.keys(progress).forEach(k => {
    const m = k.match(/^(CET4|CET6|KAOYAN):(w|p):(.+)$/i);
    if(!m) return;
    const nk = m[2].toLowerCase() + ':' + m[3].trim().toLowerCase();
    if(!progress[nk]) progress[nk] = progress[k];
    delete progress[k];
    changed = true;
  });
  if(changed) saveJSON(PROGRESS_KEY, progress);
}
function markDaily(id){
  const d = today();
  if(!daily[d]) daily[d] = { ids: {} };
  daily[d].ids = daily[d].ids || {};
  daily[d].ids[id] = 1;
  const keep = Object.keys(daily).sort().slice(-90);
  const next = {};
  keep.forEach(k => { next[k] = daily[k]; });
  daily = next;
  saveJSON(DAILY_KEY, daily);
}
function dailyCount(){
  const d = daily[today()];
  return d && d.ids ? Object.keys(d.ids).length : 0;
}
function streak(){
  let n = 0;
  for(let i=0;i<365;i++){
    const d = new Date(); d.setDate(d.getDate()-i);
    const k = U().dateStr(d);
    const rec = daily[k];
    const has = rec && rec.ids && Object.keys(rec.ids).length;
    if(has) n++;
    else if(i>0) break;
  }
  return n;
}
function posKey(){ return state.exam + ':' + state.kind + ':' + state.filter; }
function savePos(){
  positions[posKey()] = state.pos;
  saveJSON(POS_KEY, positions);
}
function restorePos(){
  const p = positions[posKey()];
  state.pos = Number.isFinite(+p) ? Math.max(0, +p) : 0;
}
function lastKey(){ return state.exam + ':' + state.kind; }
function rememberSeen(){
  const item = currentItem();
  if(!item) return;
  lastSeen[lastKey()] = {
    id: itemId(state.kind, item),
    pos: safePos(),
    filter: state.filter,
    at: Date.now()
  };
  saveJSON(LAST_KEY, lastSeen);
}
function restoreSeen(){
  const rec = lastSeen[lastKey()];
  if(!rec || !rec.id) return false;
  const arr = filteredItems(false);
  if(!arr.length) return false;
  const idx = arr.findIndex(x => itemId(state.kind, x) === rec.id);
  if(idx >= 0){ state.pos = idx; return true; }
  if(Number.isFinite(+rec.pos)){
    state.pos = Math.min(Math.max(0, +rec.pos), arr.length - 1);
  }
  return false;
}
function savePrefs(){
  saveJSON(PREFS_KEY, { v:2, exam:state.exam, kind:state.kind, view:state.view, filter:state.filter });
}
function loadPrefs(){
  const p = readJSON(PREFS_KEY, {});
  if(p && p.v === 2){
    if(INDEX.exams.some(x=>x.id===p.exam)) state.exam = p.exam;
    if(p.kind === 'phrases') state.kind = 'phrases';
    if(['all','notknown','known','unknown','fuzzy','fav'].includes(p.filter)) state.filter = p.filter;
    if(p.view === 'list') state.view = 'list';
  }else{
    // 1.5.217 及以前没有英语偏好版本，默认进入考研词库
    state.exam = 'KAOYAN';
    state.kind = 'words';
    state.view = 'card';
    state.filter = 'notknown';
  }
  restorePos();
}

function saveDisplayPrefs(){
  saveJSON(DISPLAY_KEY, { scale:state.fontScale, font:state.wordFont });
}
function loadDisplayPrefs(){
  const p = readJSON(DISPLAY_KEY, {});
  const scale = Number(p && p.scale);
  if(Number.isFinite(scale)) state.fontScale = Math.max(0.8, Math.min(1.4, scale));
  if(p && p.font === 'sans') state.wordFont = 'sans';
  else if(p && p.font === 'serif') state.wordFont = 'serif';
}
function paintDisplay(){
  const root = state.root;
  if(!root) return;
  const page = root.querySelector('.eng-page');
  if(page){
    page.style.setProperty('--eng-word-scale', String(state.fontScale));
    page.style.setProperty('--eng-copy-scale', String(state.fontScale));
    page.classList.toggle('eng-font-sans', state.wordFont === 'sans');
  }
  if(state.revealed) fitAnswerToViewport();
  const label = root.querySelector('#engFontValue');
  if(label) label.textContent = Math.round(state.fontScale * 100) + '%';
  const fontBtn = root.querySelector('[data-act="font-style"]');
  if(fontBtn){
    fontBtn.textContent = state.wordFont === 'sans' ? '无衬线' : '衬线';
    fontBtn.setAttribute('aria-pressed', state.wordFont === 'sans' ? 'true' : 'false');
  }
}
function currentData(){ return cache[state.exam + ':' + state.kind] || null; }
function currentExam(){ return examMeta(state.exam); }
function dataKey(){ return state.exam + ':' + state.kind; }

function loadKind(exam, kind){
  const key = exam + ':' + kind;
  if(cache[key]) return Promise.resolve(cache[key]);
  if(pending[key]) return pending[key];
  const version = encodeURIComponent((window.HY_MANIFEST && window.HY_MANIFEST.version) || window.HY_VERSION || '');
  state.loading = true; state.error = '';
  const p = fetch('data/english/' + kind + '-' + exam.toLowerCase() + '.json.gz?v=' + version, { cache:'force-cache' })
    .then(resp => {
      if(!resp.ok) throw new Error('词库加载失败（HTTP ' + resp.status + '）');
      return resp.arrayBuffer();
    })
    .then(buf => {
      const bytes = new Uint8Array(buf);
      let text;
      try{ text = window.pako.ungzip(bytes, { toText:true }); }
      catch(e){ text = new TextDecoder().decode(bytes); }
      const payload = JSON.parse(text);
      if(!payload || !Array.isArray(payload.items) || !payload.items.length) throw new Error('词库为空');
      cache[key] = payload;
      state.loading = false;
      return payload;
    })
    .catch(err => {
      state.loading = false;
      state.error = err.message || '词库加载失败';
      throw err;
    });
  pending[key] = p;
  p.then(()=>{ delete pending[key]; }, ()=>{ delete pending[key]; });
  return p;
}

function matchesLetter(text){
  if(!state.letter) return true;
  return (text || '').trim().charAt(0).toLowerCase() === state.letter;
}
function filterItemsBy(kind, filter, items){
  if(filter === 'all') return items.slice();
  return items.filter(x => {
    if(filter === 'fav') return isFav(itemId(kind, x));
    const s = statusOf(itemId(kind, x));
    if(filter === 'notknown') return s !== 'known';
    if(filter === 'known') return s === 'known';
    if(filter === 'unknown') return s === 'unknown';
    if(filter === 'fuzzy') return s === 'fuzzy';
    return true;
  });
}
function filteredItems(includeSearch){
  const d = currentData();
  if(!d) return [];
  let arr = filterItemsBy(state.kind, state.filter, d.items);
  if(includeSearch){
    const q = state.search.trim().toLowerCase();
    if(q){
      arr = arr.filter(x => itemText(state.kind, x).toLowerCase().includes(q) || itemMeaning(state.kind, x).toLowerCase().includes(q));
    }
    if(state.letter){
      arr = arr.filter(x => matchesLetter(itemText(state.kind, x)));
    }
  }
  return arr;
}
function pool(){ return filteredItems(false); }
function safePos(){ const p = pool(); if(!p.length) return 0; if(state.pos < 0) state.pos = 0; if(state.pos >= p.length) state.pos = p.length - 1; return state.pos; }
function currentItem(){ const p = pool(); return p.length ? p[safePos()] : null; }

function statsForCurrent(){
  const d = currentData();
  const items = d ? d.items : [];
  let known = 0, learning = 0, unknown = 0, fuzzy = 0;
  items.forEach(x => {
    const s = statusOf(itemId(state.kind, x));
    if(s === 'known') known++;
    else if(s === 'unknown') unknown++;
    else if(s === 'fuzzy') fuzzy++;
    else if(s) learning++;
  });
  return { total: items.length, known, unknown, fuzzy, learning };
}

function fmt(n){ return U().fmtNum(n || 0); }
function ringHTML(value, total, label, size){
  const pct = total ? Math.min(100, Math.round(value / total * 100)) : 0;
  const done = total && value >= total;
  return `<div class="eng-ring" id="engTodayRing" style="--p:${pct}%;width:${size}px;height:${size}px" aria-label="${label}目标进度 ${pct}%">
    <div class="eng-ring-in"><span class="eng-ring-mark" aria-hidden="true">${done ? '✓' : '✦'}</span></div>
  </div>`;
}

function examTabsHTML(){
  return (INDEX.exams || []).map(x =>
    `<button class="eng-exam-card ${x.id===state.exam?'on':''}" type="button" data-exam="${x.id}" aria-label="${U().escAttr(x.name)}词库" aria-pressed="${x.id===state.exam}">
      <b class="eng-exam-name">${U().esc(x.name)}</b>
    </button>`
  ).join('');
}

function filterHTML(){
  return [
    ['all','全部'],['notknown','未掌握'],['unknown','生词'],['fuzzy','待复习'],['known','已掌握'],['fav','已收藏']
  ].map(([v,l]) => `<button type="button" class="eng-filter ${state.filter===v?'on':''}" data-filter="${v}" aria-pressed="${state.filter===v}">${l}</button>`).join('');
}

function letterHTML(){
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  return `<div class="eng-alpha" role="tablist" aria-label="首字母筛选">
    <button type="button" class="eng-alpha-btn all ${!state.letter?'on':''}" data-letter="all" aria-pressed="${!state.letter}">全部</button>
    ${letters.map(l => `<button type="button" class="eng-alpha-btn ${state.letter===l.toLowerCase()?'on':''}" data-letter="${l.toLowerCase()}" aria-pressed="${state.letter===l.toLowerCase()}">${l}</button>`).join('')}
  </div>`;
}

function sourceHTML(){
  const sources = INDEX.sources || [];
  return `<details class="eng-source">
    <summary>词库说明与数据来源</summary>
    <p>词表按四级、六级、考研分级整理，进度跨词库共享。</p>
    <div class="eng-source-links">${sources.map(s => `<a href="${U().escAttr(s.url)}" target="_blank" rel="noopener">${U().esc(s.name)}</a>`).join('')}</div>
    <p class="muted">词表来自公开真题词频与公开词书，仅用于个人学习。</p>
  </details>`;
}

function shellHTML(){
  const exam = currentExam();
  const stats = statsForCurrent();
  const dc = dailyCount();
  const st = streak();
  const totalForBar = stats.total || (state.kind === 'words' ? exam.words : exam.phrases) || 0;
  const knownPct = totalForBar ? Math.round(stats.known / totalForBar * 100) : 0;
  return `
  <div class="eng-page ${state.view==='card'?'has-fixed-nav':''} ${state.wordFont==='sans'?'eng-font-sans':''}" style="--eng-word-scale:${state.fontScale}">
    <section class="eng-mast">
      <div class="eng-mast-copy">
        <span class="eng-kicker">ENGLISH</span>
        <h1>英语学习</h1>
      </div>
      <div class="eng-mast-side">
        ${ringHTML(dc, GOAL, '今日', 58)}
        <span class="eng-streak">连续 <b id="engStreak">${st}</b> 天</span>
      </div>
    </section>

    <div class="eng-exam-picker" role="tablist" aria-label="选择考试词库">${examTabsHTML()}</div>

    <div class="eng-quickbar">
      <div class="eng-font-ctl" role="group" aria-label="词卡字号">
        <button type="button" data-act="font-down" aria-label="缩小词卡字号">A−</button>
        <button type="button" class="eng-font-value" id="engFontValue" data-act="font-reset" aria-label="恢复默认字号">${Math.round(state.fontScale*100)}%</button>
        <button type="button" data-act="font-up" aria-label="放大词卡字号">A+</button>
      </div>
      <button class="eng-opt-btn" type="button" data-act="font-style" aria-pressed="${state.wordFont==='sans'}" title="切换衬线 / 无衬线">${state.wordFont==='sans'?'无衬线':'衬线'}</button>
      <span class="eng-quick-grow" aria-hidden="true"></span>
      <button class="eng-opt-btn eng-export-btn" type="button" data-act="open-export" aria-label="导出词表" title="导出词表">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10m0 0l-4-4m4 4l4-4M5 17v2.5h14V17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        <span>导出</span>
      </button>
      <button class="eng-icon-btn" type="button" data-act="open-search" aria-label="搜索词库" title="搜索词库">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M15.7 15.7l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>
      </button>
      <button class="eng-icon-btn" type="button" data-act="toggle-view" aria-label="${state.view==='card'?'切换列表':'切换卡片'}" title="${state.view==='card'?'切换列表':'切换卡片'}">
        ${state.view==='card'
          ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h9" stroke="currentColor" stroke-width="1.7" fill="none"/></svg>'
          : '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4.5" width="12" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9 9h6M9 12.5h6M9 16h4" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>'}
      </button>
    </div>

    <div class="eng-work">
      <main class="eng-main">
        <div class="eng-controls">
          <div class="eng-deskbar">
            <div class="eng-kind-seg" role="tablist" aria-label="选择背诵内容">
              <button type="button" class="${state.kind==='words'?'on':''}" data-kind="words"><span class="eng-kind-ic">Aa</span>单词</button>
              <button type="button" class="${state.kind==='phrases'?'on':''}" data-kind="phrases"><span class="eng-kind-ic">“”</span>短语</button>
            </div>
          </div>

          <div class="eng-filterbar" role="tablist" aria-label="按掌握度筛选">${filterHTML()}</div>

          <div class="eng-progressarea">
            <div class="eng-progress-copy">
              <span class="eng-progress-title"><i class="eng-mastery-ring" id="engMasteryRing" style="--p:${knownPct}%" role="img" aria-label="掌握进度 ${knownPct}%"></i>已掌握</span>
              <div class="eng-progress-side">
                <button class="eng-study-entry" type="button" data-act="study-enter">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 5.2c3.2-.7 5.3-.1 6.5 1.2v12c-1.2-1.3-3.3-1.9-6.5-1.2V5.2zm13 0c-3.2-.7-5.3-.1-6.5 1.2v12c1.2-1.3 3.3-1.9 6.5-1.2V5.2z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>
                  背词模式
                </button>
              </div>
            </div>
            <div class="eng-bar"><i id="engBar" style="width:${knownPct}%"></i></div>
          </div>
        </div>

        <div id="engStage" class="eng-stage" aria-live="polite">
          <div class="eng-loading"><span class="sk"></span><span class="sk"></span><span class="sk short"></span><p>正在打开词库…</p></div>
        </div>
      </main>

      <aside class="eng-aside">
        <section class="eng-side-card eng-side-goal">
          <div class="eng-side-head"><span>本类进度</span><b id="engAsidePct">${knownPct}%</b></div>
          <div class="eng-bar"><i style="width:${knownPct}%"></i></div>
          <div class="eng-side-stats">
            <div><b id="engAsideKnown">${fmt(stats.known)}</b><span>已掌握</span></div>
            <div><b id="engAsideRemain">${fmt(Math.max(0, stats.total - stats.known))}</b><span>待掌握</span></div>
          </div>
        </section>
        <section class="eng-side-card">
          <div class="eng-side-head"><span>背诵提示</span><i class="eng-side-dot"></i></div>
          <ul class="eng-tips">
            <li>先回忆，再看释义。</li>
            <li>左右滑动切换词卡。</li>
          </ul>
        </section>
      </aside>
    </div>
    ${state.view === 'card' ? `<nav class="eng-fixed-nav" aria-label="翻词按钮">
      <button class="eng-float-btn" type="button" data-act="prev"><span>‹</span><em>上一张</em></button>
      <button class="eng-float-shuffle" type="button" data-act="shuffle" aria-label="随机一张" title="随机一张">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l10 10h3M4 17h3l10-10h3M15 5l3 2-3 2M15 15l3 2-3 2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
      </button>
      <button class="eng-float-btn primary" type="button" data-act="next"><em>下一张</em><span>›</span></button>
    </nav>` : ''}
    <div class="eng-reveal-dock" id="engRevealDock" ${state.revealed && !state.study ? '' : 'hidden'}>
      <div class="eng-reveal-dock-inner">
        <span class="eng-reveal-dock-label">记住这个词了吗？</span>
        <div class="eng-actions">
          <button class="eng-act unknown" type="button" data-status="unknown"><i>!</i><b>不认识</b><span>加入生词</span></button>
          <button class="eng-act fuzzy" type="button" data-status="fuzzy"><i>?</i><b>有点模糊</b><span>下次复习</span></button>
          <button class="eng-act known" type="button" data-status="known"><i>✓</i><b>认识了</b><span>标记掌握</span></button>
        </div>
      </div>
    </div>
    ${sourceHTML()}
  </div>`;
}

function answerActionsHTML(){
  return `<div class="eng-actions">
    <button class="eng-act unknown" type="button" data-status="unknown"><i>!</i><b>不认识</b><span>加入生词</span></button>
    <button class="eng-act fuzzy" type="button" data-status="fuzzy"><i>?</i><b>有点模糊</b><span>下次复习</span></button>
    <button class="eng-act known" type="button" data-status="known"><i>✓</i><b>认识了</b><span>标记掌握</span></button>
  </div>`;
}
function definitionHTML(isStudy){
  const item = currentItem();
  if(!item) return '';
  if(state.revealed){
    return `<div class="eng-answer-panel">
      <div class="eng-meaning">
        <div class="eng-meaning-head"><span>中文释义</span><button class="eng-hide" type="button" data-act="hide">隐藏再回忆</button></div>
        <p>${U().esc(itemMeaning(state.kind, item))}</p>
      </div>
      ${isStudy ? '' : answerActionsHTML()}
    </div>`;
  }
  if(isStudy){
    return `<div class="eng-study-hint">
      <b>先在心里回忆一遍</b>
      <span>再点底部“显示释义”核对答案</span>
    </div>`;
  }
  return `<button class="eng-reveal" type="button" data-act="reveal">
    <span class="eng-reveal-copy"><b>显示释义</b><small>先在心里回忆一遍，再核对</small></span>
    <span class="eng-reveal-arrow">↗</span>
  </button>`;
}

function cardHTML(isStudy){
  const item = currentItem();
  const p = pool();
  if(!item){
    const filter = state.filter;
    return `<div class="eng-empty">
      <div class="eng-empty-ic">Aa</div>
      <h3>${filter === 'known' ? '这一类已经全部掌握' : filter === 'notknown' ? '这一类已经全部掌握' : '当前筛选下没有内容'}</h3>
      <p>${filter === 'known' ? '换到“未掌握”继续复习，或者浏览全部内容。' : '换一个筛选条件，或把词库全部打开继续背。'}</p>
      <button class="btn btn-primary" type="button" data-act="filter-all">查看全部</button>
    </div>`;
  }
  const id = itemId(state.kind, item);
  const s = statusOf(id);
  const word = itemText(state.kind, item);
  const phonetic = state.kind === 'words' ? (item.p || '') : '';
  const freq = item.f || 0;
  const cefr = item.c || '';
  const src = state.kind === 'phrases' && item.s ? item.s : '';
  const groupStart = Math.floor(safePos() / GROUP) * GROUP;
  const groupNo = Math.floor(safePos() / GROUP) + 1;
  const groupPos = safePos() - groupStart + 1;
  const groupLen = Math.min(GROUP, p.length - groupStart);
  const chips = [];
  if(cefr) chips.push(`<span class="eng-tag">CEFR ${U().esc(cefr)}</span>`);
  if(freq) chips.push(`<span class="eng-tag">真题 ${fmt(freq)} 句</span>`);
  if(src) chips.push(`<span class="eng-tag">搭配 ${U().esc(src)}</span>`);
  return `<div class="eng-card ${state.kind==='phrases'?'is-phrase':''}">
    <div class="eng-card-head">
      <span class="eng-card-label">${U().esc(currentExam().name)} · ${kindName(state.kind)}</span>
    </div>

    <div class="eng-focus">
      <div class="eng-word-line">
        <div class="eng-word">${U().esc(word)}</div>
        <button class="eng-card-fav" type="button" data-act="fav" aria-label="收藏当前${kindName(state.kind)}" title="收藏" aria-pressed="${isFav(itemId(state.kind, item))?'true':'false'}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.6l2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
        </button>
      </div>
      ${phonetic ? `<div class="eng-pron">${U().esc(phonetic)}</div>` : ''}
      <div class="eng-tags">
        ${chips.join('')}
        <span class="eng-status ${statusClass(s)}">${statusLabel(s)}</span>
      </div>
    </div>

    <div class="eng-definition-area">${definitionHTML(isStudy)}</div>

    ${isStudy ? '' : `<div class="eng-card-foot">
      <span>第 ${fmt(groupNo)} 组 · 本组 ${groupPos}/${groupLen}</span>
      <span>底部按钮可翻词</span>
    </div>`}
  </div>`;
}

function studyHTML(){
  const item = currentItem();
  const p = pool();
  const exam = currentExam();
  const total = p.length;
  const posNo = total ? safePos() + 1 : 0;
  const dc = dailyCount();
  const s = item ? statusOf(itemId(state.kind, item)) : '';
  const pct = total ? Math.round((posNo - 1) / total * 100) : 0;
  const actions = `<div class="eng-study-actions">
    <button class="eng-act unknown" type="button" data-status="unknown"><i>!</i><b>不认识</b><span>加入生词</span></button>
    <button class="eng-act fuzzy" type="button" data-status="fuzzy"><i>?</i><b>有点模糊</b><span>下次复习</span></button>
    <button class="eng-act known" type="button" data-status="known"><i>✓</i><b>认识了</b><span>标记掌握</span></button>
  </div>`;
  return `<section class="eng-study" role="dialog" aria-modal="true" aria-label="专注背词">
    <header class="eng-study-top">
      <div class="eng-study-top-inner">
        <button class="eng-study-exit" type="button" data-act="study-exit"><span>‹</span>退出</button>
        <div class="eng-study-title"><b>背词模式</b><span>${U().esc(exam.name)} · ${kindName(state.kind)} · ${filterLabel(state.filter)}</span></div>
        <div class="eng-study-count"><b>${fmt(posNo)}</b><span>/${fmt(total)}</span></div>
      </div>
    </header>
    <div class="eng-study-progress"><i style="width:${pct}%"></i></div>
    <main class="eng-study-body" id="engStudyBody">
      ${cardHTML(true)}
    </main>
    <footer class="eng-study-dock">
      <div class="eng-study-dock-inner">
        <div class="eng-study-meta">
          <span>今日目标</span>
          <span class="eng-status ${statusClass(s)}">${statusLabel(s)}</span>
        </div>
        ${item ? (state.revealed ? actions : `<button class="eng-study-reveal" type="button" data-act="reveal">
          <span><b>显示释义</b><small>先回忆，再核对</small></span><i>↗</i>
        </button>`) : ''}
        <div class="eng-study-nav">
          <button class="eng-nav-btn" type="button" data-act="prev" ${item?'':'disabled'}><span>‹</span><em>上一张</em></button>
          <button class="eng-shuffle" type="button" data-act="shuffle" aria-label="随机一张" title="随机一张" ${item?'':'disabled'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l10 10h3M4 17h3l10-10h3M15 5l3 2-3 2M15 15l3 2-3 2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
          </button>
          <button class="eng-nav-btn primary" type="button" data-act="next" ${item?'':'disabled'}><em>下一张</em><span>›</span></button>
        </div>
      </div>
    </footer>
  </section>`;
}

function listHTML(){
  const arr = filteredItems(true);
  const visible = arr.slice(0, state.listLimit);
  return `<div class="eng-list-panel">
    <div class="eng-list-tools">
      <label class="eng-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M15.7 15.7l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
        <input class="input" id="engSearch" type="search" value="${U().escAttr(state.search)}" placeholder="搜英文或中文释义…" autocomplete="off">
      </label>
      <span class="eng-list-count" id="engListCount">${fmt(arr.length)} 条</span>
    </div>
    ${letterHTML()}
    <div class="eng-list" id="engListWrap">${listRowsHTML(visible, 0)}</div>
    ${arr.length > visible.length ? `<button class="btn btn-ghost btn-block eng-more" type="button" data-act="more">加载更多（${fmt(arr.length-visible.length)}）</button>` : ''}
  </div>`;
}

function listRowsHTML(visible, offset){
  if(!visible.length){
    return `<div class="eng-empty small"><h3>没有匹配的内容</h3><p>换个关键词、首字母或筛选条件试试。</p></div>`;
  }
  return visible.map((x, i) => {
    const id = itemId(state.kind, x);
    const s = statusOf(id);
    const word = U().esc(itemText(state.kind, x));
    const meaning = U().esc(itemMeaning(state.kind, x));
    const phonetic = state.kind === 'words' ? (x.p || '') : '';
    return `<button class="eng-row" type="button" data-row-id="${U().escAttr(id)}">
      <span class="eng-row-rank">${String(offset + i + 1).padStart(2,'0')}</span>
      <span class="eng-row-main">
        <span class="eng-row-word">${word}${phonetic ? `<em>${U().esc(phonetic)}</em>` : ''}${isFav(id) ? '<i class="eng-row-fav" aria-label="已收藏">★</i>' : ''}</span>
        <span class="eng-row-meaning">${meaning}</span>
      </span>
      <em class="eng-status ${statusClass(s)}">${statusLabel(s)}</em>
    </button>`;
  }).join('');
}

function renderListInto(){
  if(state.view !== 'list') return;
  const root = state.root; if(!root) return;
  const arr = filteredItems(true);
  const visible = arr.slice(0, state.listLimit);
  const wrap = root.querySelector('#engListWrap');
  const count = root.querySelector('#engListCount');
  if(wrap) wrap.innerHTML = listRowsHTML(visible, 0);
  if(count) count.textContent = fmt(arr.length) + ' 条';
  const oldMore = root.querySelector('.eng-more');
  if(oldMore){
    if(arr.length > visible.length) oldMore.textContent = `加载更多（${fmt(arr.length-visible.length)}）`;
    else oldMore.remove();
  }
}

function updateFilterChips(){
  const root = state.root; if(!root) return;
  root.querySelectorAll('[data-filter]').forEach(btn => {
    const on = btn.dataset.filter === state.filter;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function updateStats(){
  const root = state.root; if(!root) return;
  const stats = statsForCurrent();
  const exam = currentExam();
  const total = stats.total || (state.kind === 'words' ? exam.words : exam.phrases);
  const pct = total ? Math.round(stats.known / total * 100) : 0;
  const mring = root.querySelector('#engMasteryRing');
  if(mring){ mring.style.setProperty('--p', pct + '%'); mring.setAttribute('aria-label', `掌握进度 ${pct}%`); }
  const bar = root.querySelector('#engBar'); if(bar) bar.style.width = pct + '%';
  const note = root.querySelector('#engModeNote'); if(note) note.textContent = `${exam.name} · ${kindName(state.kind)}${state.filter === 'fav' ? ' · 收藏' : ''}`;
  const aside = root.querySelector('#engAsideKnown'); if(aside) aside.textContent = fmt(stats.known);
  const dc = dailyCount();
  const ring = root.querySelector('#engTodayRing');
  if(ring){
    ring.style.setProperty('--p', Math.min(100, Math.round(dc/GOAL*100)) + '%');
    const mark = root.querySelector('.eng-ring-mark'); if(mark) mark.textContent = dc >= GOAL ? '✓' : '✦';
  }
  const goalBar = root.querySelector('.eng-side-goal .eng-bar i'); if(goalBar) goalBar.style.width = pct + '%';
  const asidePct = root.querySelector('#engAsidePct'); if(asidePct) asidePct.textContent = pct + '%';
  const asideRemain = root.querySelector('#engAsideRemain'); if(asideRemain) asideRemain.textContent = fmt(Math.max(0, total - stats.known));
  const streakEl = root.querySelector('#engStreak'); if(streakEl) streakEl.textContent = streak();
  paintFavButton();
  updateFilterChips();
}

function renderStage(){
  const root = state.root; if(!root) return;
  const stage = root.querySelector('#engStage'); if(!stage) return;
  if(state.error){
    stage.innerHTML = `<div class="eng-empty"><div class="eng-empty-ic">!</div><h3>词库加载失败</h3><p>${U().esc(state.error)}</p><button class="btn btn-primary" type="button" data-act="retry">重新加载</button></div>`;
    syncRevealUI();
    return;
  }
  if(!currentData()){
    stage.innerHTML = `<div class="eng-loading"><span class="sk"></span><span class="sk"></span><span class="sk short"></span><p>正在加载 ${U().esc(currentExam().name)} ${kindName(state.kind)}…</p></div>`;
    syncRevealUI();
    return;
  }
  stage.innerHTML = state.study ? studyHTML() : (state.view === 'list' ? listHTML() : cardHTML());
  if(!state.study && state.view === 'card') rememberSeen();
  syncRevealUI();
  if(state.revealed) fitAnswerToViewport();
  updateStats();
}

function syncRevealUI(){
  const root = state.root; if(!root) return;
  const page = root.querySelector('.eng-page');
  const open = !!state.revealed && !state.study;
  if(page) page.classList.toggle('is-revealed', open);
  const dock = root.querySelector('#engRevealDock');
  if(dock) dock.hidden = !open;
  const nav = root.querySelector('.eng-fixed-nav');
  if(nav) nav.classList.toggle('is-hidden', open);
  const card = root.querySelector('.eng-card');
  if(card) card.classList.toggle('is-revealed', !!state.revealed);
}

function fitAnswerToViewport(){
  const root = state.root; if(!root) return;
  const panel = root.querySelector('.eng-answer-panel');
  if(!panel) return;
  panel.style.maxHeight = '';
  panel.style.overflowY = '';
  if(!state.revealed || state.study || state.view !== 'card') return;
  requestAnimationFrame(() => {
    const dock = root.querySelector('#engRevealDock');
    if(!dock || dock.hidden) return;
    const dockRect = dock.getBoundingClientRect();
    if(dockRect.height < 1) return;
    const panelRect = panel.getBoundingClientRect();
    if(dockRect.left >= panelRect.right - 4 || dockRect.right <= panelRect.left + 4) return;
    const room = dockRect.top - panelRect.top - 8;
    if(room < 80) return;
    if(panel.getBoundingClientRect().height > room){
      panel.style.maxHeight = room + 'px';
      panel.style.overflowY = 'auto';
      panel.style.overscrollBehavior = 'contain';
    }
  });
}

function paintDefinition(){
  const root = state.root; if(!root) return;
  const area = root.querySelector('.eng-definition-area');
  if(!area){ renderStage(); return; }
  area.innerHTML = definitionHTML(false);
  const card = root.querySelector('.eng-card');
  if(card) card.classList.toggle('is-revealed', !!state.revealed);
  syncRevealUI();
  fitAnswerToViewport();
}

function renderPage(){
  const root = state.root; if(!root) return;
  root.innerHTML = shellHTML();
  paintDisplay();
  bindRoot(root);
  const key = dataKey();
  if(cache[key]){
    state.loading = false;
    restoreSeen();
    state.pos = Math.min(state.pos, Math.max(0, pool().length - 1));
    renderStage();
    if(window.innerWidth <= 720 && !state.study && state.view === 'card') requestAnimationFrame(scrollToCard);
    return;
  }
  state.loading = true;
  const seq = ++state.seq;
  loadKind(state.exam, state.kind).then(() => {
    if(seq !== state.seq) return;
    restoreSeen();
    state.pos = Math.min(state.pos, Math.max(0, pool().length - 1));
    renderStage();
    if(window.innerWidth <= 720 && !state.study && state.view === 'card') requestAnimationFrame(scrollToCard);
  }).catch(err => {
    if(seq !== state.seq) return;
    state.error = err.message || '词库加载失败';
    renderStage();
  });
}

function switchExam(id){
  if(!INDEX.exams.some(x=>x.id===id)) return;
  savePos();
  state.exam = id;
  state.search = ''; state.letter = ''; state.listLimit = 80;
  state.revealed = false; state.error = ''; state.seq += 1;

  restorePos();
  savePrefs();
  renderPage();
  pageTop();
}
function switchKind(kind){
  if(kind !== 'words' && kind !== 'phrases') return;
  savePos();
  state.kind = kind;
  state.search = ''; state.letter = ''; state.listLimit = 80;
  state.revealed = false; state.error = ''; state.seq += 1;

  restorePos();
  savePrefs();
  renderPage();
  pageTop();
}
function setFilter(v){
  if(v === state.filter) return;
  savePos();
  state.filter = v;
  state.search = ''; state.letter = ''; state.listLimit = 80;
  state.pos = 0; state.revealed = false;

  restorePos();
  savePrefs();
  renderStage();
  updateFilterChips();
  savePos();
}
function scrollToStage(){
  requestAnimationFrame(() => {
    const stage = state.root && state.root.querySelector('#engStage');
    if(stage) stage.scrollIntoView({ behavior:'smooth', block:'start' });
  });
}
function renderStageKeepScroll(){
  const root = state.root;
  const oldWord = root && root.querySelector('.eng-word');
  const oldTop = oldWord ? oldWord.getBoundingClientRect().top : null;
  const oldScroll = window.scrollY;
  const wordVisible = oldTop != null && oldTop > 58 && oldTop < window.innerHeight - 100;
  renderStage();

  if(state.study) return;
  if(oldTop != null && wordVisible){
    const newWord = root.querySelector('.eng-word');
    if(newWord){
      const delta = newWord.getBoundingClientRect().top - oldTop;
      if(Math.abs(delta) > 0.5) window.scrollBy(0, delta);
    }
  }else{
    window.scrollTo(0, oldScroll);
    scrollToCard();
  }
  requestAnimationFrame(() => {
    if(!wordVisible && Math.abs(window.scrollY - oldScroll) > 1) window.scrollTo(0, oldScroll);
  });
}
function scrollToCard(){
  requestAnimationFrame(() => {
    const root = state.root; if(!root) return;
    const studyBody = root.querySelector('#engStudyBody');
    if(studyBody){ studyBody.scrollTop = 0; return; }
    const card = root.querySelector('.eng-card');
    if(!card) return;
    const r = card.getBoundingClientRect();
    const safeTop = 76;
    let safeBottom = window.innerHeight - 82;
    const nav = root.querySelector('.eng-fixed-nav');
    if(nav && getComputedStyle(nav).display !== 'none'){
      const navTop = nav.getBoundingClientRect().top;
      if(navTop > 0) safeBottom = Math.min(safeBottom, navTop - 8);
    }
    const dock = root.querySelector('#engRevealDock');
    if(dock && !dock.hidden && getComputedStyle(dock).display !== 'none'){
      const dockTop = dock.getBoundingClientRect().top;
      if(dockTop > 0) safeBottom = Math.min(safeBottom, dockTop - 8);
    }
    if(r.top >= safeTop && r.bottom <= safeBottom) return;
    let target = window.scrollY;
    if(r.top < safeTop) target += r.top - safeTop;
    else if(r.bottom > safeBottom) target += r.bottom - safeBottom;
    window.scrollTo({ top:Math.max(0, target), behavior:'smooth' });
  });
}
function pageTop(){
  try{ window.scrollTo({ top:0, behavior:'smooth' }); }catch(e){ window.scrollTo(0,0); }
}
function nextCard(dir){
  const p = pool();
  if(!p.length){ state.pos = 0; } else { state.pos = (safePos() + dir + p.length) % p.length; }
  state.revealed = false;

  rememberSeen();
  savePos();
  renderStageKeepScroll();
}
function markCurrent(status){
  const item = currentItem(); if(!item) return;
  const id = itemId(state.kind, item);
  setStatus(id, status);
  markDaily(id);
  const labels = { known:'已标记为认识', fuzzy:'已标记为需复习', unknown:'已加入生词' };
  window.HY.ui.toast(labels[status] || '已记录');
  state.revealed = false;

  const p = filteredItems(false);
  if(!p.length){ state.pos = 0; savePos(); renderStageKeepScroll(); return; }
  const still = p.some(x => itemId(state.kind, x) === id);
  state.pos = still ? Math.min(safePos() + 1, p.length - 1) : Math.min(state.pos, p.length - 1);
  rememberSeen();
  savePos();
  renderStageKeepScroll();
}

function paintFavButton(){
  const root = state.root; if(!root) return;
  const item = currentItem();
  const on = !!(item && isFav(itemId(state.kind, item)));
  root.querySelectorAll('[data-act="fav"]').forEach(btn => {
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('is-on', on);
    btn.setAttribute('title', on ? '取消收藏' : '收藏当前词');
  });
}
function toggleCurrentFavorite(){
  const item = currentItem();
  if(!item){ window.HY.ui.toast('当前没有可收藏的内容'); return; }
  const id = itemId(state.kind, item);
  const on = toggleFavorite(id);
  paintFavButton();
  window.HY.ui.toast(on ? '已加入收藏' : '已取消收藏');
  if(!on && state.filter === 'fav'){
    const p = filteredItems(false);
    state.revealed = false;
    if(!p.length){ state.pos = 0; savePos(); renderStageKeepScroll(); return; }
    state.pos = Math.min(state.pos, p.length - 1);
    savePos();
    renderStageKeepScroll();
  }
}

function openExportDialog(){
  const ui = window.HY.ui;
  const exam = currentExam();
  const filterOptions = [['all','全部'],['notknown','未掌握'],['unknown','生词'],['fuzzy','待复习'],['known','已掌握'],['fav','已收藏']];
  const currentFilter = filterOptions.some(x => x[0] === state.filter) ? state.filter : 'all';
  const m = ui.modal({
    title: '导出词表 · ' + exam.name + '英语',
    className: 'export-modal eng-export-modal',
    html: `<p class="export-lead">按当前词库批量导出，不是单条。选择内容、范围和格式，生成后直接下载；学习进度和收藏不会被修改。</p>
      <div class="export-form">
        <div class="export-field">
          <label>导出内容</label>
          <div class="seg-ctrl" id="engExportKind" role="tablist" aria-label="导出内容">
            <button type="button" data-kind="words" class="${state.kind==='words'?'on':''}">单词</button>
            <button type="button" data-kind="phrases" class="${state.kind==='phrases'?'on':''}">短语</button>
          </div>
        </div>
        <div class="export-field">
          <label for="engExportFilter">导出范围</label>
          <select class="input" id="engExportFilter">${filterOptions.map(([v,l]) => `<option value="${v}" ${v===currentFilter?'selected':''}>${l}</option>`).join('')}</select>
        </div>
        <div class="export-field">
          <label>文件格式</label>
          <div class="seg-ctrl" id="engExportFormat" role="tablist" aria-label="导出格式">
            <button type="button" data-format="docx" class="on">DOCX</button>
            <button type="button" data-format="md">Markdown</button>
            <button type="button" data-format="pdf">PDF</button>
          </div>
        </div>
        <div class="export-summary" id="engExportSummary"></div>
        <p class="export-note">导出当前词库的词条、音标、释义、标签和掌握状态；题量较大时 DOCX / PDF 生成会稍慢，请保持页面打开。</p>
      </div>`,
    actions: `<button class="btn btn-ghost" data-act="cancel" type="button">取消</button><button class="btn btn-primary" data-act="export" type="button">导出 DOCX</button>`
  });
  let kind = state.kind;
  let filter = currentFilter;
  let format = 'docx';
  const summary = m.el.querySelector('#engExportSummary');
  const btn = m.el.querySelector('[data-act="export"]');
  const formatName = () => FORMAT_NAME[format];
  function listFor(k, f){
    const d = cache[state.exam + ':' + k];
    if(!d) return null;
    return filterItemsBy(k, f, d.items).map(x => ({
      word: itemText(k, x),
      phonetic: k === 'words' ? (x.p || '') : '',
      meaning: x.t || '',
      source: x.s || '',
      cefr: x.c || '',
      freq: Number(x.f) || 0,
      statusLabel: statusLabel(statusOf(itemId(k, x))),
      favorite: isFav(itemId(k, x))
    }));
  }
  function update(){
    const list = listFor(kind, filter);
    if(list === null){
      summary.innerHTML = '<b>正在读取' + kindName(kind) + '词库…</b><span>请稍候</span>';
      btn.disabled = true;
      btn.textContent = '正在加载';
      loadKind(state.exam, kind).then(() => {
        if(m.el.isConnected) update();
      }).catch(() => {
        if(!m.el.isConnected) return;
        summary.innerHTML = '<b>词库加载失败</b><span>请返回页面后重试</span>';
        btn.disabled = true;
        btn.textContent = '暂不可导出';
      });
      return;
    }
    const count = list.length;
    summary.innerHTML = '<b>' + fmt(count) + ' 条</b><span>' + filterLabel(filter) + kindName(kind) + ' · ' + formatName() + '</span>';
    btn.textContent = count ? '导出 ' + formatName() : '暂无可导出词条';
    btn.disabled = !count;
  }
  m.el.querySelectorAll('#engExportKind [data-kind]').forEach(b => {
    b.onclick = () => {
      kind = b.dataset.kind;
      m.el.querySelectorAll('#engExportKind [data-kind]').forEach(x => x.classList.toggle('on', x === b));
      update();
    };
  });
  m.el.querySelector('#engExportFilter').onchange = (e) => {
    filter = e.target.value;
    update();
  };
  m.el.querySelectorAll('#engExportFormat [data-format]').forEach(b => {
    b.onclick = () => {
      format = b.dataset.format;
      m.el.querySelectorAll('#engExportFormat [data-format]').forEach(x => x.classList.toggle('on', x === b));
      update();
    };
  });
  m.el.querySelector('[data-act="cancel"]').onclick = () => m.close();
  update();
  btn.onclick = async () => {
    if(btn.disabled) return;
    const list = listFor(kind, filter);
    if(!list || !list.length) return;
    const payload = {
      type: 'english-list',
      examName: exam.name,
      kindLabel: kindName(kind),
      filterLabel: filterLabel(filter),
      scopeLabel: exam.name + '英语 · ' + filterLabel(filter) + kindName(kind),
      entries: list,
      count: list.length,
      at: new Date(),
      format
    };
    m.close();
    if(window.HY.exporter && window.HY.exporter.runEnglishList){
      await window.HY.exporter.runEnglishList(payload, format);
    }else{
      ui.toast('导出组件未加载，请刷新后重试');
    }
  };
}

function bindRoot(root){
  root.onclick = (e) => {
    const examBtn = e.target.closest('[data-exam]');
    if(examBtn){ switchExam(examBtn.dataset.exam); return; }
    const kindBtn = e.target.closest('[data-kind]');
    if(kindBtn){ switchKind(kindBtn.dataset.kind); return; }
    const filterBtn = e.target.closest('[data-filter]');
    if(filterBtn){ setFilter(filterBtn.dataset.filter); return; }
    const letterBtn = e.target.closest('[data-letter]');
    if(letterBtn){
      const letter = letterBtn.dataset.letter;
      state.letter = letter === 'all' ? '' : letter;
      state.listLimit = 80;
      if(state.view !== 'list'){ state.view = 'list'; state.search = ''; renderPage(); }
      else { renderStage(); }
      return;
    }
    const statusBtn = e.target.closest('[data-status]');
    if(statusBtn){ markCurrent(statusBtn.dataset.status); return; }
    const row = e.target.closest('[data-row-id]');
    if(row){
      const id = row.dataset.rowId;
      const arr = filteredItems(false);
      const idx = arr.findIndex(x => itemId(state.kind, x) === id);
      state.pos = idx >= 0 ? idx : 0;
      state.study = false;
      state.view = 'card'; state.revealed = true; state.search = ''; state.letter = '';

      rememberSeen(); savePrefs(); savePos(); renderPage(); scrollToCard();
      return;
    }
    const act = e.target.closest('[data-act]');
    if(!act) return;
    const a = act.dataset.act;
    if(a === 'shuffle'){
      const p = pool();
      state.pos = p.length ? Math.floor(Math.random() * p.length) : 0;
      state.revealed = false; rememberSeen(); savePos(); renderStage(); scrollToCard();
    }else if(a === 'study-enter'){
      state.study = true;
      state.view = 'card'; state.search = ''; state.letter = ''; state.revealed = false;
 rememberSeen(); savePos(); renderPage();
    }else if(a === 'font-down' || a === 'font-up'){
      const step = a === 'font-up' ? 0.1 : -0.1;
      state.fontScale = Math.max(0.8, Math.min(1.4, Math.round((state.fontScale + step) * 10) / 10));
      saveDisplayPrefs();
      paintDisplay();
    }else if(a === 'font-reset'){
      state.fontScale = 1;
      saveDisplayPrefs();
      paintDisplay();
    }else if(a === 'font-style'){
      state.wordFont = state.wordFont === 'serif' ? 'sans' : 'serif';
      saveDisplayPrefs();
      paintDisplay();
      window.HY.ui.toast(state.wordFont === 'sans' ? '已切换无衬线字体' : '已切换衬线字体');
    }else if(a === 'study-exit'){
      state.study = false;
      state.revealed = false;

      rememberSeen(); savePos(); renderPage(); scrollToCard();
    }else if(a === 'toggle-view'){
      savePos();
      state.study = false;
      state.view = state.view === 'card' ? 'list' : 'card';
      state.search = ''; state.letter = ''; state.listLimit = 80; state.revealed = false;
 savePrefs(); renderPage();
      if(state.view === 'list') scrollToStage(); else scrollToCard();
    }else if(a === 'open-search'){
      savePos();
      state.study = false;
      state.view = 'list'; state.search = ''; state.letter = ''; state.listLimit = 80; state.revealed = false;
 savePrefs(); renderPage();
      setTimeout(() => { const input = root.querySelector('#engSearch'); if(input) input.focus(); }, 0);
    }else if(a === 'reveal'){
      state.revealed = true;
      if(state.study) renderStage(); else paintDefinition();
    }else if(a === 'hide'){
      state.revealed = false;
      if(state.study) renderStage(); else paintDefinition();
    }else if(a === 'fav'){
      toggleCurrentFavorite();
    }else if(a === 'open-export'){
      openExportDialog();
    }else if(a === 'unknown-filter'){
      setFilter('unknown');
      scrollToCard();
    }else if(a === 'prev'){
      nextCard(-1);
    }else if(a === 'next'){
      nextCard(1);
    }else if(a === 'more'){
      state.listLimit += 80; renderListInto();
    }else if(a === 'filter-all'){
      state.filter = 'all'; state.search = ''; state.letter = ''; state.pos = 0; state.revealed = false; rememberSeen(); savePrefs(); savePos(); renderStage(); scrollToCard();
    }else if(a === 'retry'){
      state.error = ''; delete cache[dataKey()]; renderPage();
    }
  };
  root.oninput = (e) => {
    if(e.target && e.target.id === 'engSearch'){
      state.search = e.target.value;
      state.listLimit = 80;
      renderListInto();
    }
  };
  let touchX = 0, touchY = 0, swiping = false;
  root.addEventListener('touchstart', (e) => {
    const card = e.target.closest('.eng-card');
    if(!card || !e.touches || !e.touches[0]) return;
    touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; swiping = true;
  }, { passive:true });
  root.addEventListener('touchend', (e) => {
    if(!swiping || !e.changedTouches || !e.changedTouches[0]){ swiping = false; return; }
    const dx = e.changedTouches[0].clientX - touchX;
    const dy = e.changedTouches[0].clientY - touchY;
    swiping = false;
    if(Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.35){
      nextCard(dx < 0 ? 1 : -1);
    }
  }, { passive:true });
}

// 首页摘要用
function summary(){
  const known = Object.keys(progress).filter(k => progress[k] === 'known').length;
  return {
    today: dailyCount(),
    streak: streak(),
    known,
    totalWords: INDEX.uniqueWords || INDEX.totalWords || 0,
    totalPhrases: INDEX.totalPhrases || 0,
    goal: GOAL
  };
}

migrateProgress();

V.english = async function(root){
  state.root = root;
  state.study = false;
  loadPrefs();
  loadDisplayPrefs();
  state.revealed = false;

  renderPage();
  if(!state.resizeBound){
    state.resizeBound = true;
    window.addEventListener('resize', () => { if(state.revealed) fitAnswerToViewport(); }, { passive:true });
  }
};

window.HY.english = { summary };

})();
