/* 湖医刷题 Pro · 知识点图谱：把题目已有的知识串联聚合为可检索、可练题的考点索引。 */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const U = HY.util, ui = HY.ui;
const V = HY.views = HY.views || {};
const CACHE = {};
let INDEX_PROMISE = null;
const dirState = { cat: 'all', key: '' };

function esc(v){ return U.esc(v == null ? '' : String(v)); }
function num(n){ return U.fmtNum(n || 0); }
function version(){ return window.HY_VERSION || (window.HY_MANIFEST && window.HY_MANIFEST.version) || '1'; }
function loadIndex(){
  if(window.HY_KNOWLEDGE_INDEX) return Promise.resolve(window.HY_KNOWLEDGE_INDEX);
  if(INDEX_PROMISE) return INDEX_PROMISE;
  INDEX_PROMISE = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'data/knowledge/index.js?v=' + encodeURIComponent(version());
    script.async = true;
    script.onload = () => window.HY_KNOWLEDGE_INDEX ? resolve(window.HY_KNOWLEDGE_INDEX) : reject(new Error('知识点目录为空'));
    script.onerror = () => reject(new Error('知识点目录加载失败'));
    document.head.appendChild(script);
  });
  return INDEX_PROMISE;
}
function loadSubject(id){
  const key = String(id || '').toUpperCase();
  if(!key) return Promise.reject(new Error('缺少科目'));
  if(window.HY_KNOWLEDGE && window.HY_KNOWLEDGE[key]) return Promise.resolve(window.HY_KNOWLEDGE[key]);
  if(CACHE[key]) return Promise.resolve(CACHE[key]);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'data/knowledge/' + encodeURIComponent(key) + '.js?v=' + encodeURIComponent(version());
    script.async = true;
    script.onload = () => {
      const data = window.HY_KNOWLEDGE && window.HY_KNOWLEDGE[key];
      if(!data || !Array.isArray(data.points)) { reject(new Error('本科知识点为空')); return; }
      CACHE[key] = data; resolve(data);
    };
    script.onerror = () => reject(new Error('本科知识点加载失败'));
    document.head.appendChild(script);
  });
}
function subjectCard(meta){
  return `<a class="op-subject-card" href="#/knowledge/${U.escAttr(meta.id)}" data-cat="${U.escAttr(meta.category)}" data-name="${U.escAttr((meta.name || '') + ' ' + (meta.category || ''))}">
    <div class="op-card-top"><span class="op-card-cat">${esc(meta.category)}</span><span class="op-card-layout">KNOWLEDGE MAP</span></div>
    <h3>${esc(meta.name)}</h3>
    <div class="op-card-stats"><span><b>${num(meta.points)}</b> 个知识点</span><span><b>${num(meta.chapters)}</b> 章</span><span><b>${num(meta.questions)}</b> 题</span></div>
    <div class="op-card-hints"><span>题目高频关联</span><span>${meta.hasHandbook ? '可跳手册' : '题库'}${meta.hasOnepager ? ' · 可跳一页纸' : ''}</span></div>
    <div class="op-card-foot"><span>打开知识点图谱</span><b>→</b></div>
  </a>`;
}
function paintDirectory(root, index){
  const q = dirState.key.trim().toLowerCase();
  const list = (index.subjects || []).filter(meta =>
    (dirState.cat === 'all' || meta.category === dirState.cat) &&
    (!q || ((meta.name || '') + ' ' + (meta.category || '')).toLowerCase().includes(q))
  );
  const target = root.querySelector('#knSubjectGrid');
  if(target) target.innerHTML = list.length ? list.map(subjectCard).join('') : '<div class="op-empty"><b>没有匹配的科目</b><span>换个关键词，或点“全部”查看 54 科。</span></div>';
  const count = root.querySelector('#knDirCount');
  if(count) count.textContent = list.length + ' 科';
  root.querySelectorAll('[data-kn-cat]').forEach(btn => btn.classList.toggle('active', btn.dataset.knCat === dirState.cat));
}
function renderDirectory(root, index){
  const subjects = index.subjects || [];
  const cats = [];
  subjects.forEach(s => { if(s.category && cats.indexOf(s.category) < 0) cats.push(s.category); });
  root.innerHTML = `<div class="op-shell op-dir-shell">
    <section class="op-hero op-dir-hero">
      <div class="op-hero-main">
        <span class="op-eyebrow">KNOWLEDGE · CORE · LINKS</span>
        <h1>知识点图谱</h1>
        <p>把每道题背后的知识串联聚合成可检索的考点。不是教材目录，而是题库里反复出现、互相连接的高频节点；点开一个点，可以直接练关联题。</p>
        <div class="op-hero-chips"><span>先看考点</span><span>再顺知识链</span><span>最后练关联题</span></div>
      </div>
      <div class="op-hero-stat-grid">
        <div><b>${num(subjects.length)}</b><span>科覆盖</span></div>
        <div><b>${num(index.totalPoints || 0)}</b><span>个高频节点</span></div>
        <div><b>${num(index.totalQuestions || 0)}</b><span>道题作为来源</span></div>
        <div><b>40</b><span>每科最多节点</span></div>
      </div>
    </section>
    <div class="op-callout"><span class="op-callout-icon">i</span><div><b>怎么用</b><p>先看节点名和一句话结论，回忆它与本章的因果关系；再点“练关联题”验证。节点旁边的题量越大，说明它在题库里反复出现，优先看。</p></div></div>
    <section class="op-directory">
      <div class="op-section-heading"><div><span class="op-kicker">SELECT A SUBJECT</span><h2>选择科目</h2><p>按科目查看高频考点，不需要先读完整本教材。</p></div><span class="op-dir-count" id="knDirCount">${num(subjects.length)} 科</span></div>
      <div class="op-dir-tools">
        <label class="op-search"><span>⌕</span><input id="knDirSearch" value="${U.escAttr(dirState.key)}" placeholder="搜索科目，如：内科 / 口腔" aria-label="搜索知识点科目"></label>
        <div class="op-pills" role="group" aria-label="科目分类">
          <button type="button" data-kn-cat="all" class="${dirState.cat === 'all' ? 'active' : ''}">全部</button>
          ${cats.map(cat => `<button type="button" data-kn-cat="${U.escAttr(cat)}" class="${dirState.cat === cat ? 'active' : ''}">${esc(cat)}</button>`).join('')}
        </div>
      </div>
      <div class="op-subject-grid" id="knSubjectGrid">${subjects.map(subjectCard).join('')}</div>
    </section>
    <p class="op-foot-note">知识点由题目的“知识串联”字段聚合，是复习索引，不是教材原文；医学结论以最新版教材、指南和带教老师口径为准。</p>
  </div>`;
  const search = root.querySelector('#knDirSearch');
  if(search) search.oninput = U.debounce(() => { dirState.key = search.value; paintDirectory(root, index); }, 140);
  root.querySelectorAll('[data-kn-cat]').forEach(btn => btn.onclick = () => { dirState.cat = btn.dataset.knCat; paintDirectory(root, index); });
  paintDirectory(root, index);
}
V.knowledges = async function(root){
  try{ renderDirectory(root, await loadIndex()); }
  catch(e){ root.innerHTML = ui.empty('知识点图谱暂时打不开', e.message, '返回题库', '#/library'); }
};

function pointCard(point, data){
  const core = point.core ? `<p class="kn-core"><span>一句话结论</span>${esc(point.core)}</p>` : '';
  const bridge = point.bridge ? `<p class="kn-bridge"><span>关联</span>${esc(point.bridge)}</p>` : '';
  const chapters = (point.chapters || []).map(ch => `<span>${esc(ch.name)}</span>`).join('');
  const qids = (point.qids || []).filter(Boolean);
  return `<article class="kn-card" data-k="${U.escAttr((point.point + ' ' + (point.core || '') + ' ' + (point.bridge || '') + ' ' + (point.chapters || []).map(ch => ch.name).join(' ')).toLowerCase())}" data-chapter="${U.escAttr((point.chapters || []).map(ch => ch.id).join(','))}">
    <div class="kn-card-top"><span class="kn-id">${esc(point.id)}</span><span class="kn-count">${num(point.count)} 题关联</span></div>
    <h3>${esc(point.point)}</h3>
    ${core}${bridge}
    <div class="kn-chapters">${chapters || '<span>全科综合</span>'}</div>
    <div class="kn-actions">
      <button class="kn-practice" type="button" data-qids="${U.escAttr(qids.join(','))}" data-point="${U.escAttr(point.point)}" ${qids.length ? '' : 'disabled'}>练 ${num(qids.length)} 题</button>
      ${data.hasHandbook ? `<a class="action-link" href="#/handbook/${U.escAttr(data.id)}">背诵手册</a>` : ''}
      ${data.hasOnepager ? `<a class="action-link" href="#/onepager/${U.escAttr(data.id)}">一页纸</a>` : ''}
    </div>
  </article>`;
}
function renderReader(root, data){
  const cats = data.category || '';
  root.innerHTML = `<div class="op-shell op-reader-shell kn-shell">
    <div class="op-reader">
      <section class="op-hero op-reader-hero">
        <div class="op-hero-main">
          <span class="op-eyebrow">KNOWLEDGE MAP · ${esc(cats)}</span>
          <h1>${esc(data.name)}</h1>
          <p>从 ${num(data.totalQuestions)} 道题的“知识串联”里，聚合出 ${num(data.pointCount)} 个高频节点。每个节点都保留关联题号，可以直接回到原题验证。</p>
          <div class="op-hero-chips"><span>高频优先</span><span>章节可筛</span><span>点题即练</span></div>
        </div>
        <div class="op-hero-stat-grid">
          <div><b>${num(data.pointCount)}</b><span>个知识点</span></div>
          <div><b>${num(data.totalQuestions)}</b><span>道题来源</span></div>
          <div><b>${num(data.chapters.length)}</b><span>个章节</span></div>
          <div><b>${num(data.points.reduce((n,p)=>n+p.count,0))}</b><span>次知识关联</span></div>
        </div>
      </section>
      <div class="kn-toolbar">
        <label class="op-search"><span>⌕</span><input id="knFind" placeholder="搜索知识点、结论或章节" aria-label="搜索知识点"></label>
        <select class="kn-select" id="knChapter" aria-label="按章节筛选">
          <option value="all">全部章节</option>
          ${data.chapters.map(ch => `<option value="${U.escAttr(ch.id)}">${esc(ch.name)}（${num(ch.count)}）</option>`).join('')}
        </select>
        <span class="kn-visible" id="knVisible">显示 ${num(data.points.length)} / ${num(data.points.length)} 个</span>
      </div>
      <div class="kn-grid" id="knGrid">${data.points.map(p => pointCard(p, data)).join('')}</div>
      <div class="op-empty kn-empty" id="knEmpty" hidden><b>没有匹配的知识点</b><span>换个关键词，或切回全部章节。</span></div>
      <div class="op-bottom-actions">
        <a class="btn btn-primary" href="#/subject/${U.escAttr(data.id)}">回本科题库</a>
        <a class="btn btn-ghost" href="#/knowledge">看其他科目</a>
        <a class="btn btn-ghost" href="#/onepagers">一页纸</a>
      </div>
      <p class="op-foot-note">节点按题库出现频次排序，不代表考纲权重；用于把错题和手册知识串起来，不替代教材系统学习。</p>
    </div>
  </div>`;
  const find = root.querySelector('#knFind');
  const chapter = root.querySelector('#knChapter');
  const count = root.querySelector('#knVisible');
  const empty = root.querySelector('#knEmpty');
  const cards = Array.from(root.querySelectorAll('.kn-card'));
  function apply(){
    const q = (find ? find.value : '').trim().toLowerCase();
    const ch = chapter ? chapter.value : 'all';
    let shown = 0;
    cards.forEach(card => {
      const text = card.dataset.k || '';
      const chapters = (card.dataset.chapter || '').split(',');
      const hit = (!q || text.includes(q)) && (ch === 'all' || chapters.includes(ch));
      card.hidden = !hit; if(hit) shown++;
    });
    if(count) count.textContent = `显示 ${num(shown)} / ${num(cards.length)} 个`;
    if(empty) empty.hidden = shown > 0;
  }
  if(find) find.oninput = U.debounce(apply, 120);
  if(chapter) chapter.onchange = apply;
  root.querySelectorAll('.kn-practice').forEach(btn => {
    btn.onclick = () => {
      const qids = String(btn.dataset.qids || '').split(',').filter(Boolean);
      if(!qids.length) return;
      HY.app.startPractice({ mode:'knowledge', subjectId:data.id, qids, title:'知识点 · ' + (btn.dataset.point || data.name) });
    };
  });
  apply();
}
V.knowledge = async function(root, id){
  if(!id){ U.go('knowledge'); return; }
  try{
    const data = await loadSubject(id);
    renderReader(root, data);
  }catch(e){ root.innerHTML = ui.empty('本科知识点暂时打不开', e.message, '返回知识点目录', '#/knowledge'); }
};
})();
