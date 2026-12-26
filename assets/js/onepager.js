/* 湖医刷题 Pro · 一页纸：把真实题干、答案与解析里的高频结论压成一页 */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const U = HY.util, ui = HY.ui;
const V = HY.views = HY.views || {};

const CACHE = {};
let INDEX_PROMISE = null;
let dirState = { cat: 'all', key: '' };

function num(n){ return U.fmtNum(n || 0); }
function esc(s){ return U.esc(s == null ? '' : String(s)); }
function version(){
  return window.HY_VERSION || (window.HY_MANIFEST && window.HY_MANIFEST.version) || '1';
}
function dateText(iso){
  if(!iso) return '';
  const d = new Date(iso);
  if(isNaN(d.getTime())) return '';
  return U.dateStr(d);
}
function layoutLabel(layout){
  return ({
    basic: '结论速览',
    clinical: '临床结论',
    dental: '口腔结论',
    atlas: '镜下形态',
    humanities: '史论要点',
    language: '语言要点'
  })[layout] || '结论速览';
}
function loadIndex(){
  if(window.HY_ONEPAGER_INDEX) return Promise.resolve(window.HY_ONEPAGER_INDEX);
  if(INDEX_PROMISE) return INDEX_PROMISE;
  INDEX_PROMISE = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'data/onepagers/index.js?v=' + encodeURIComponent(version());
    script.async = true;
    script.onload = () => {
      if(!window.HY_ONEPAGER_INDEX){ reject(new Error('一页纸目录为空')); return; }
      resolve(window.HY_ONEPAGER_INDEX);
    };
    script.onerror = () => reject(new Error('一页纸目录加载失败'));
    document.head.appendChild(script);
  });
  return INDEX_PROMISE;
}
function loadSubject(id){
  const key = String(id || '').toUpperCase();
  if(!key) return Promise.reject(new Error('缺少科目'));
  if(window.HY_ONEPAGER && window.HY_ONEPAGER[key]) return Promise.resolve(window.HY_ONEPAGER[key]);
  if(CACHE[key]) return Promise.resolve(CACHE[key]);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'data/onepagers/' + encodeURIComponent(key) + '.js?v=' + encodeURIComponent(version());
    script.async = true;
    script.onload = () => {
      const data = window.HY_ONEPAGER && window.HY_ONEPAGER[key];
      if(!data || !data.table || !Array.isArray(data.table.rows)){ reject(new Error('本科一页纸内容为空')); return; }
      CACHE[key] = data;
      resolve(data);
    };
    script.onerror = () => reject(new Error('本科一页纸加载失败'));
    document.head.appendChild(script);
  });
}

/* ---------------- 全科目录 ---------------- */
function subjectCard(meta){
  const hints = [];
  if(meta.hasContrast) hints.push('易混 ' + num(meta.contrast || 0));
  if(meta.hasNumbers) hints.push('数值 ' + num(meta.numbers || 0));
  hints.push('关联 ' + num(meta.linked || 0) + ' 题');
  return `<a class="op-subject-card" href="#/onepager/${U.escAttr(meta.id)}" data-cat="${U.escAttr(meta.category)}" data-name="${U.escAttr((meta.name || '') + ' ' + (meta.category || ''))}">
    <div class="op-card-top"><span class="op-card-cat">${esc(meta.category)}</span><span class="op-card-layout">${esc(layoutLabel(meta.layout))}</span></div>
    <h3>${esc(meta.name)}</h3>
    <div class="op-card-stats"><span><b>${num(meta.facts)}</b> 条必背</span><span><b>${num(meta.chapters)}</b> 章</span><span><b>${num(meta.questions)}</b> 题</span></div>
    <div class="op-card-hints">${hints.map(h => `<span>${esc(h)}</span>`).join('')}</div>
    <div class="op-card-foot"><span>打开一页纸</span><b>→</b></div>
  </a>`;
}
function paintDirectory(root, index){
  const q = dirState.key.trim().toLowerCase();
  const list = (index.subjects || []).filter(meta =>
    (dirState.cat === 'all' || meta.category === dirState.cat) &&
    (!q || ((meta.name || '') + ' ' + (meta.category || '') + ' ' + (meta.layout || '')).toLowerCase().includes(q))
  );
  const target = root.querySelector('#opSubjectGrid');
  if(target) target.innerHTML = list.length
    ? list.map(subjectCard).join('')
    : '<div class="op-empty"><b>没有匹配的科目</b><span>换个关键词，或点“全部”查看 54 科。</span></div>';
  const count = root.querySelector('#opDirCount');
  if(count) count.textContent = list.length + ' 科';
  root.querySelectorAll('[data-op-cat]').forEach(btn => btn.classList.toggle('active', btn.dataset.opCat === dirState.cat));
}
function renderDirectory(root, index){
  const subjects = index.subjects || [];
  const cats = [];
  subjects.forEach(s => { if(s.category && cats.indexOf(s.category) < 0) cats.push(s.category); });
  const totalFacts = index.totalFacts || subjects.reduce((n, s) => n + (s.facts || 0), 0);
  const totalQuestions = index.totalQuestions || subjects.reduce((n, s) => n + (s.questions || 0), 0);
  const totalContrast = subjects.reduce((n, s) => n + (s.contrast || 0), 0);
  const totalNumbers = subjects.reduce((n, s) => n + (s.numbers || 0), 0);

  root.innerHTML = `<div class="op-shell op-dir-shell">
    <section class="op-hero op-dir-hero">
      <div class="op-hero-main">
        <span class="op-eyebrow">ONE-PAGE · HIGH-YIELD</span>
        <h1>一页纸</h1>
        <p>每科一页高频结论。内容从本科真实题干、标准答案和解析中抽取，再用表格把易混点、数值标准串起来；不套模板，题目多的科目可以更长。</p>
        <div class="op-hero-chips"><span>先背结论</span><span>再看易混</span><span>最后练本页题</span></div>
      </div>
      <div class="op-hero-stat-grid">
        <div><b>${num(subjects.length)}</b><span>科全覆盖</span></div>
        <div><b>${num(totalFacts)}</b><span>条必背结论</span></div>
        <div><b>${num(totalQuestions)}</b><span>道题作为来源</span></div>
        <div><b>${num(totalContrast + totalNumbers)}</b><span>条辨析与数值</span></div>
      </div>
    </section>

    <div class="op-callout">
      <span class="op-callout-icon">i</span>
      <div><b>怎么用</b><p>先遮住右列，用左列知识点自问自答；想不起来再看结论。标“高频”的是多道题反复考到的点，优先背。每页底部可直接练本页关联题。</p></div>
    </div>

    <section class="op-directory">
      <div class="op-section-heading"><div><span class="op-kicker">SELECT A SUBJECT</span><h2>选择科目</h2><p>54 科按分类排列，点开即可背。</p></div><span class="op-dir-count" id="opDirCount">${num(subjects.length)} 科</span></div>
      <div class="op-dir-tools">
        <label class="op-search"><span>⌕</span><input id="opDirSearch" value="${U.escAttr(dirState.key)}" placeholder="搜索科目，如：内科 / 口腔" aria-label="搜索一页纸科目"></label>
        <div class="op-pills" role="group" aria-label="科目分类">
          <button type="button" data-op-cat="all" class="${dirState.cat === 'all' ? 'active' : ''}">全部</button>
          ${cats.map(cat => `<button type="button" data-op-cat="${U.escAttr(cat)}" class="${dirState.cat === cat ? 'active' : ''}">${esc(cat)}</button>`).join('')}
        </div>
      </div>
      <div class="op-subject-grid" id="opSubjectGrid">${subjects.map(subjectCard).join('')}</div>
    </section>
    <p class="op-foot-note">一页纸是题库解析的二次归纳，不是教材原文；遇到与教材、指南或带教老师口径不一致的内容，以教材和临床规范为准。</p>
  </div>`;

  const search = root.querySelector('#opDirSearch');
  if(search) search.oninput = U.debounce(() => { dirState.key = search.value; paintDirectory(root, index); }, 140);
  root.querySelectorAll('[data-op-cat]').forEach(btn => {
    btn.onclick = () => { dirState.cat = btn.dataset.opCat; paintDirectory(root, index); };
  });
  paintDirectory(root, index);
}
V.onepagers = async function(root){
  try{
    const index = await loadIndex();
    renderDirectory(root, index);
  }catch(e){
    root.innerHTML = ui.empty('一页纸暂时打不开', e.message, '返回题库', '#/library');
  }
};

/* ---------------- 单科一页纸 ---------------- */
function tableRowsHTML(rows, opts){
  opts = opts || {};
  const block = opts.block || '';
  return rows.map((row, i) => {
    const point = row.point || (Array.isArray(row) ? row[0] : '');
    const fact = row.fact || (Array.isArray(row) ? row[1] : '');
    const hot = !!row.hot;
    const tag = row.tag || '';
    const qids = Array.isArray(row.qids) ? row.qids : [];
    const chapterName = row.chapterName || '';
    const key = (point + ' ' + fact + ' ' + tag).toLowerCase();
    return `<tr class="op-row${hot ? ' is-hot' : ''}" data-hot="${hot ? 1 : 0}" data-k="${U.escAttr(key)}" data-tag="${U.escAttr(tag)}" data-block="${U.escAttr(block)}" data-core-index="${block === 'core' ? i : ''}">
      <td class="op-point-cell"><div class="op-point"><span class="op-idx">${String(i + 1).padStart(2, '0')}</span><span class="op-point-name">${esc(point)}</span>${hot ? '<span class="op-hot">高频</span>' : ''}</div>${tag ? `<span class="op-tag">${esc(tag)}</span>` : ''}${chapterName ? `<span class="op-chapter">${esc(chapterName)}</span>` : ''}</td>
      <td class="op-fact"><span class="op-fact-text">${esc(fact)}</span><span class="op-reveal">点击显示结论</span>${qids.length ? `<button class="op-source" type="button" data-qids="${U.escAttr(qids.join(','))}" data-point="${U.escAttr(point)}">原题 ${qids.length}</button>` : ''}</td>
    </tr>`;
  }).join('');
}
function blockHTML(id, kicker, title, rows, note, opts){
  if(!rows || !rows.length) return '';
  opts = opts || {};
  opts.block = id;
  return `<section class="op-block" data-op-block="${U.escAttr(id)}">
    <div class="op-section-heading"><div><span class="op-kicker">${esc(kicker)}</span><h2>${esc(title)}</h2><p>${esc(note)}</p></div><span class="op-block-count">${num(rows.length)} 条</span></div>
    <div class="op-table-wrap"><table class="op-table${opts.compact ? ' op-table-compact' : ''}">
      <thead><tr><th>${esc(opts.leftHead || '知识点')}</th><th>${esc(opts.rightHead || '必背结论')}</th></tr></thead>
      <tbody>${tableRowsHTML(rows, opts)}</tbody>
    </table></div>
  </section>`;
}
function renderReader(root, data){
  const table = data.table;
  const contrast = data.contrast;
  const numbers = data.numbers;
  const linked = (data.qids || []).length;
  const hotCount = (table.rows || []).filter(r => r.hot).length;
  const typeCounts = {};
  (table.rows || []).forEach(r => {
    const t = String(r.tag || '').trim();
    if(t) typeCounts[t] = (typeCounts[t] || 0) + 1;
  });
  const typeKeys = Object.keys(typeCounts).sort((a, b) => typeCounts[b] - typeCounts[a] || a.localeCompare(b, 'zh'));
  const showTypes = typeKeys.length > 1;
  const coreTotal = (table.rows || []).length;
  const chunkSize = 60;
  const initialLimit = coreTotal > 90 ? chunkSize : coreTotal;
  const opMeta = ((window.HY_ONEPAGER_INDEX && window.HY_ONEPAGER_INDEX.subjects) || []).find(s => s.id === data.id) || null;
  const hasHandbook = !!(opMeta && opMeta.hasHandbook) || !!(window.HY_HANDBOOK_INDEX && (window.HY_HANDBOOK_INDEX.subjects || []).some(s => s.id === data.id));
  const handbookHint = hasHandbook ? '本科有完整背诵手册，可逐章展开。' : '本科以切片/专题题库为主，一页纸直接归纳题目里的结论。';

  root.innerHTML = `<div class="op-shell op-reader">
    <a class="op-back" href="#/onepagers">← 全部一页纸</a>
    <section class="op-hero op-reader-hero">
      <div class="op-hero-main">
        <div class="op-meta-row"><span>${esc(data.category)}</span><span>${esc(data.edition || '题库归纳版')}</span><span>${num(data.stats.chapters)} 章</span></div>
        <h1>${esc(data.name)}</h1>
        <p class="op-tagline">${esc(data.tagline)}</p>
        <div class="op-source-line">来源：本题库真实题干 · 标准答案 · 解析${data.generatedAt ? ` · 生成于 ${esc(dateText(data.generatedAt))}` : ''}</div>
      </div>
      <div class="op-hero-stat-grid op-hero-stat-grid-reader">
        <div><b>${num(data.stats.facts)}</b><span>条必背结论</span></div>
        <div><b>${num(data.stats.chapters)}</b><span>章覆盖</span></div>
        <div><b>${num(data.stats.questions)}</b><span>道题来源</span></div>
        <div><b>${num(linked)}</b><span>道关联题</span></div>
      </div>
    </section>

    <div class="op-actions">
      <button class="btn btn-primary" id="opPractice" type="button">练本页相关题</button>
      ${hasHandbook ? '<button class="btn btn-soft" id="opHandbook" type="button">背诵手册</button>' : ''}
      <button class="btn btn-ghost" id="opSubject" type="button">${hasHandbook ? '返回科目' : '去本科题库'}</button>
      <button class="btn btn-ghost" id="opAll" type="button">全部一页纸</button>
    </div>
    <p class="op-actions-note">${esc(handbookHint)} 标“高频”的结论来自多题复用，优先背。</p>

    <div class="op-tools">
      <label class="op-search"><span>⌕</span><input id="opFind" placeholder="搜索本页知识点 / 结论" aria-label="搜索本页一页纸"></label>
      <div class="op-tool-btns">
        ${hotCount ? '<button class="op-tool-btn" id="opHot" type="button">只看高频</button>' : ''}
        <button class="op-tool-btn" id="opBlind" type="button">遮盖结论 · 自测</button>
        <button class="op-tool-btn" id="opRecallStart" type="button" aria-expanded="false">随机抽背</button>
      </div>
      <span class="op-visible-count" id="opVisibleCount">全页 ${num(table.rows.length + (contrast ? contrast.rows.length : 0) + (numbers ? numbers.rows.length : 0))} 条</span>
    </div>

    <div class="op-type-filter" id="opTypeFilter" ${showTypes ? '' : 'hidden'}>
      <span class="op-type-label">按知识类型<span class="op-type-hint">滑动查看全部</span></span>
      <div class="op-type-pills" role="group" aria-label="知识类型筛选">
        <button type="button" class="active" data-op-type="all">全部 <b>${num(coreTotal)}</b></button>
        ${typeKeys.map(t => `<button type="button" data-op-type="${U.escAttr(t)}">${esc(t)} <b>${num(typeCounts[t])}</b></button>`).join('')}
      </div>
    </div>

    <section class="op-recall" id="opRecallPanel" hidden aria-live="polite">
      <div class="op-recall-head">
        <div><span class="op-kicker">ACTIVE RECALL</span><b>随机抽背</b></div>
        <span class="op-recall-progress" id="opRecallProgress">1 / 1</span>
      </div>
      <div class="op-recall-card" id="opRecallCard" role="button" tabindex="0" aria-label="随机抽背卡片，点击翻面">
        <span class="op-recall-kicker">先回忆，再翻面</span>
        <strong id="opRecallPoint">—</strong>
        <span class="op-recall-fact" id="opRecallFact">点击显示结论</span>
        <span class="op-recall-tag" id="opRecallTag"></span>
      </div>
      <div class="op-recall-actions">
        <button class="op-tool-btn" id="opRecallPrev" type="button">上一张</button>
        <button class="op-tool-btn" id="opRecallFlip" type="button">显示结论</button>
        <button class="op-tool-btn" id="opRecallNext" type="button">下一张</button>
        <button class="op-tool-btn" id="opRecallLater" type="button">不会 · 稍后再抽</button>
      </div>
      <div class="op-recall-foot">
        <button class="op-link-btn" id="opRecallShuffle" type="button">重新洗牌</button>
        <span>只抽当前筛选结果；不会的卡片会进入本轮待复习队列。</span>
      </div>
    </section>

    <div class="op-empty" id="opNoMatch" hidden><b>这一页没有匹配内容</b><span>换个关键词，或关掉“只看高频”。</span></div>

    ${blockHTML('core', '01 · CORE FACTS', table.title || (data.name + ' · 必背结论'), table.rows, '按高频程度排序。左列是题目里的知识点，右列是可以直接背诵的结论。')}
    <div class="op-load-more" id="opLoadMoreWrap" hidden>
      <button class="op-tool-btn" id="opLoadMore" type="button">继续加载 ${num(chunkSize)} 条</button>
      <span id="opLoadMoreText"></span>
    </div>
    ${blockHTML('contrast', '02 · EASY TO CONFUSE', contrast && contrast.title ? contrast.title : '易混辨析', contrast ? contrast.rows : [], '这些是题库里最容易混的相近概念；先看左列，回忆区别，再看右列一句话辨析。', { compact: true, leftHead: '易混点', rightHead: '一句话辨析' })}
    ${blockHTML('numbers', '03 · NUMBERS', numbers && numbers.title ? numbers.title : '数值与标准', numbers ? numbers.rows : [], '数字、时限、分级标准单独拎出来，考前扫一遍。', { compact: true, leftHead: '数值/标准', rightHead: '结论' })}

    <div class="op-bottom-actions">
      <button class="btn btn-primary" id="opPracticeBottom" type="button">练本页相关题 · ${num(linked)} 题</button>
      <button class="btn btn-ghost" id="opAllBottom" type="button">看其他科目</button>
    </div>
    <p class="op-foot-note">本页由题库题干、标准答案和解析二次归纳，不是教材原文，也不代表考试原题。遇到与最新版教材、指南或带教老师不一致的地方，以教材和临床规范为准。</p>
  </div>`;

  const find = root.querySelector('#opFind');
  const count = root.querySelector('#opVisibleCount');
  const rows = Array.from(root.querySelectorAll('.op-row'));
  const coreRows = Array.from(root.querySelectorAll('[data-op-block="core"] .op-row'));
  const blocks = Array.from(root.querySelectorAll('[data-op-block]'));
  const loadWrap = root.querySelector('#opLoadMoreWrap');
  const loadBtn = root.querySelector('#opLoadMore');
  const loadText = root.querySelector('#opLoadMoreText');
  const recallPanel = root.querySelector('#opRecallPanel');
  const recallStartBtn = root.querySelector('#opRecallStart');
  const recallCard = root.querySelector('#opRecallCard');
  const recallPoint = root.querySelector('#opRecallPoint');
  const recallFact = root.querySelector('#opRecallFact');
  const recallTag = root.querySelector('#opRecallTag');
  const recallProgress = root.querySelector('#opRecallProgress');
  const recallFlip = root.querySelector('#opRecallFlip');
  const recallLaterBtn = root.querySelector('#opRecallLater');
  let onlyHot = false;
  let activeTag = 'all';
  let visibleLimit = initialLimit;
  let userExpanded = false;
  let recallPool = [];
  let recallIndex = 0;
  let recallFlipped = false;
  const recallLater = new Set();

  function typeMatches(row, type){
    if(type === 'all') return true;
    return String(row.dataset.tag || '').split(/\s*\/\s*/).some(t => t === type);
  }
  function currentQuery(){
    return (find && find.value || '').trim().toLowerCase();
  }
  function rowMatches(row, q){
    return (!q || (row.dataset.k || '').includes(q)) && (!onlyHot || row.dataset.hot === '1') && typeMatches(row, activeTag);
  }
  function refreshLoadMore(){
    if(!loadWrap) return;
    const q = currentQuery();
    const canLoad = !userExpanded && !q && activeTag === 'all' && coreRows.length > visibleLimit;
    loadWrap.hidden = !canLoad;
    if(canLoad){
      if(loadText) loadText.textContent = `已显示 ${num(Math.min(visibleLimit, coreRows.length))} / ${num(coreRows.length)} 条`;
      if(loadBtn) loadBtn.textContent = `继续加载 ${num(Math.min(chunkSize, coreRows.length - visibleLimit))} 条`;
    }
  }
  function applyFilter(){
    const q = currentQuery();
    let shown = 0;
    rows.forEach(row => {
      const isCore = row.dataset.block === 'core';
      const coreIndex = Number(row.dataset.coreIndex || 0);
      const inChunk = !isCore || q || activeTag !== 'all' || userExpanded || coreIndex < visibleLimit;
      const hit = rowMatches(row, q) && inChunk;
      row.hidden = !hit;
      if(hit) shown++;
    });
    blocks.forEach(block => {
      const blockRows = Array.from(block.querySelectorAll('.op-row'));
      block.hidden = !blockRows.some(row => !row.hidden);
    });
    if(count) count.textContent = `显示 ${num(shown)} / ${num(rows.length)} 条`;
    const noMatch = root.querySelector('#opNoMatch');
    if(noMatch) noMatch.hidden = shown > 0;
    refreshLoadMore();
    if(recallPanel && !recallPanel.hidden){
      recallPool = getRecallPool();
      if(!recallPool.length){ closeRecall(); return; }
      recallIndex = Math.min(recallIndex, recallPool.length - 1);
      renderRecall();
    }
  }
  if(find) find.oninput = U.debounce(applyFilter, 120);

  root.querySelectorAll('[data-op-type]').forEach(btn => {
    btn.onclick = () => {
      activeTag = btn.dataset.opType || 'all';
      root.querySelectorAll('[data-op-type]').forEach(b => b.classList.toggle('active', b === btn));
      applyFilter();
    };
  });

  const hotBtn = root.querySelector('#opHot');
  if(hotBtn) hotBtn.onclick = () => {
    onlyHot = !onlyHot;
    hotBtn.classList.toggle('active', onlyHot);
    hotBtn.textContent = onlyHot ? '显示全部' : '只看高频';
    applyFilter();
  };
  if(loadBtn) loadBtn.onclick = () => {
    visibleLimit = Math.min(coreRows.length, visibleLimit + chunkSize);
    if(visibleLimit >= coreRows.length) userExpanded = true;
    applyFilter();
  };
  const blindBtn = root.querySelector('#opBlind');
  if(blindBtn) blindBtn.onclick = () => {
    const shell = root.querySelector('.op-reader');
    if(!shell) return;
    shell.classList.toggle('is-blind');
    const on = shell.classList.contains('is-blind');
    blindBtn.classList.toggle('active', on);
    blindBtn.textContent = on ? '显示全部结论' : '遮盖结论 · 自测';
    if(!on) shell.querySelectorAll('.op-row.is-open').forEach(row => row.classList.remove('is-open'));
  };
  root.querySelectorAll('.op-fact').forEach(td => {
    td.onclick = () => {
      const shell = root.querySelector('.op-reader');
      if(!shell || !shell.classList.contains('is-blind')) return;
      const row = td.closest('.op-row');
      if(row) row.classList.toggle('is-open');
    };
  });
  root.querySelectorAll('.op-source').forEach(btn => {
    btn.onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      const qids = String(btn.dataset.qids || '').split(',').filter(Boolean);
      const point = btn.dataset.point || '一页纸';
      if(!qids.length) return;
      HY.app.startPractice({ mode:'onepager-source', subjectId:data.id, qids, title:'原题溯源 · ' + point });
    };
  });

  function getRecallPool(){
    const q = currentQuery();
    return (table.rows || []).filter(row => {
      const tag = String(row.tag || '');
      const hot = !!row.hot;
      const hit = (!q || ((row.point || '') + ' ' + (row.fact || '') + ' ' + tag).toLowerCase().includes(q)) &&
        (!onlyHot || hot) &&
        (activeTag === 'all' || tag.split(/\s*\/\s*/).some(t => t === activeTag));
      return hit;
    });
  }
  function recallKey(row){ return String(row.point || '') + '\u0000' + String(row.fact || ''); }
  function renderRecall(){
    if(!recallPool.length) return;
    const row = recallPool[recallIndex] || recallPool[0];
    if(recallPoint) recallPoint.textContent = row.point || '未命名知识点';
    if(recallFact){
      recallFact.textContent = recallFlipped ? (row.fact || '暂无结论') : '点击显示结论';
      recallFact.classList.toggle('is-hidden', !recallFlipped);
    }
    if(recallTag) recallTag.textContent = row.tag || '核心知识';
    if(recallProgress) recallProgress.textContent = `${num(recallIndex + 1)} / ${num(recallPool.length)}`;
    if(recallFlip) recallFlip.textContent = recallFlipped ? '隐藏结论' : '显示结论';
    if(recallCard) recallCard.classList.toggle('is-flipped', recallFlipped);
    if(recallLaterBtn) recallLaterBtn.textContent = recallLater.size ? `不会 · 待复习 ${num(recallLater.size)}` : '不会 · 稍后再抽';
  }
  function chooseRecall(nextIndex){
    recallPool = getRecallPool();
    if(!recallPool.length){ closeRecall(true); ui.toast('当前筛选下没有可抽背的内容'); return; }
    recallIndex = typeof nextIndex === 'number' ? Math.max(0, Math.min(nextIndex, recallPool.length - 1)) : Math.floor(Math.random() * recallPool.length);
    recallFlipped = false;
    renderRecall();
  }
  function openRecall(){
    if(!recallPanel) return;
    recallPanel.hidden = false;
    if(recallStartBtn){ recallStartBtn.classList.add('active'); recallStartBtn.setAttribute('aria-expanded', 'true'); recallStartBtn.textContent = '收起抽背'; }
    chooseRecall();
    recallPanel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function closeRecall(silent){
    if(!recallPanel) return;
    recallPanel.hidden = true;
    recallFlipped = false;
    if(recallStartBtn){ recallStartBtn.classList.remove('active'); recallStartBtn.setAttribute('aria-expanded', 'false'); recallStartBtn.textContent = '随机抽背'; }
    if(!silent) return;
  }
  function nextRecall(random){
    if(!recallPool.length){ chooseRecall(); return; }
    if(random && recallLater.size){
      const currentKey = recallKey(recallPool[recallIndex]);
      for(const key of Array.from(recallLater)){
        if(key === currentKey) continue;
        const idx = recallPool.findIndex(row => recallKey(row) === key);
        if(idx >= 0){
          recallLater.delete(key);
          recallIndex = idx;
          recallFlipped = false;
          renderRecall();
          return;
        }
        recallLater.delete(key);
      }
    }
    if(random){
      if(recallPool.length === 1){
        recallLater.delete(recallKey(recallPool[0]));
        recallFlipped = false;
        renderRecall();
        return;
      }
      let next = recallIndex;
      while(next === recallIndex) next = Math.floor(Math.random() * recallPool.length);
      recallIndex = next;
    } else {
      recallIndex = (recallIndex + 1) % recallPool.length;
    }
    recallFlipped = false;
    renderRecall();
  }
  function prevRecall(){
    if(!recallPool.length){ chooseRecall(); return; }
    recallIndex = (recallIndex - 1 + recallPool.length) % recallPool.length;
    recallFlipped = false;
    renderRecall();
  }
  if(recallStartBtn) recallStartBtn.onclick = () => {
    if(recallPanel && !recallPanel.hidden) closeRecall();
    else openRecall();
  };
  if(recallCard){
    recallCard.onclick = () => { recallFlipped = !recallFlipped; renderRecall(); };
    recallCard.onkeydown = e => {
      if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); recallFlipped = !recallFlipped; renderRecall(); }
    };
  }
  if(recallFlip) recallFlip.onclick = () => { recallFlipped = !recallFlipped; renderRecall(); };
  const recallNextBtn = root.querySelector('#opRecallNext');
  const recallPrevBtn = root.querySelector('#opRecallPrev');
  const recallShuffle = root.querySelector('#opRecallShuffle');
  if(recallNextBtn) recallNextBtn.onclick = () => nextRecall(true);
  if(recallPrevBtn) recallPrevBtn.onclick = () => prevRecall();
  if(recallShuffle) recallShuffle.onclick = () => { recallLater.clear(); chooseRecall(); };
  if(recallLaterBtn) recallLaterBtn.onclick = () => {
    if(!recallPool.length) return;
    recallLater.add(recallKey(recallPool[recallIndex]));
    nextRecall(true);
  };

  applyFilter();

  const start = () => {
    const qids = (data.qids || []).filter(Boolean);
    if(!qids.length){ ui.toast('本科暂无可练的关联题'); return; }
    HY.app.startPractice({ mode: 'onepager', subjectId: data.id, qids, title: '一页纸自测 · ' + data.name, autoNext: true });
  };
  const practice = root.querySelector('#opPractice');
  const practiceBottom = root.querySelector('#opPracticeBottom');
  if(practice) practice.onclick = start;
  if(practiceBottom) practiceBottom.onclick = start;
  const handbook = root.querySelector('#opHandbook');
  if(handbook) handbook.onclick = () => U.go('handbook/' + data.id);
  root.querySelectorAll('#opSubject').forEach(btn => { btn.onclick = () => U.go('subject/' + data.id); });
  root.querySelectorAll('#opAll, #opAllBottom').forEach(btn => { btn.onclick = () => U.go('onepagers'); });

  if(HY.math && HY.math.renderIn) HY.math.renderIn(root);
}
V.onepager = async function(root, id){
  if(!id){ U.go('onepagers'); return; }
  ui.loading(true, '正在展开一页纸…');
  try{
    const data = await loadSubject(id);
    ui.loading(false);
    renderReader(root, data);
  }catch(e){
    ui.loading(false);
    root.innerHTML = ui.empty('这一页暂时打不开', e.message, '返回一页纸目录', '#/onepagers');
  }
};

HY.onepager = { loadIndex, loadSubject };
})();
