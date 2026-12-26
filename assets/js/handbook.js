/* 湖医刷题 Pro · 背诵手册：按章节连续阅读、搜索与相关题练习 */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const U = HY.util, ui = HY.ui, D = HY.data;
const V = HY.views = HY.views || {};
const CACHE = {};
let reader = null;
let dirQuery = '';
let dirKind = 'all';

function esc(v){ return U.esc(v == null ? '' : String(v)); }
function num(n){ return U.fmtNum(n || 0); }
function version(){ return (D.manifest && D.manifest.version) || ''; }

function loadIndex(){
  if(window.HY_HANDBOOK_INDEX) return Promise.resolve(window.HY_HANDBOOK_INDEX);
  if(CACHE.__index) return CACHE.__index;
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='data/handbooks/manifest.js?v='+encodeURIComponent(version());
    script.async=true;
    script.onload=()=>{
      if(!window.HY_HANDBOOK_INDEX){ reject(new Error('手册目录为空')); return; }
      CACHE.__index=window.HY_HANDBOOK_INDEX;
      resolve(window.HY_HANDBOOK_INDEX);
    };
    script.onerror=()=>reject(new Error('手册目录加载失败'));
    document.head.appendChild(script);
  });
}
function unpackHandbook(id){
  const packs=window.HY_HANDBOOK_PACKS||{};
  const packed=packs[id];
  if(!packed) return null;
  if(!window.pako) throw new Error('手册解压组件未加载');
  const binary=atob(packed);
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
  const hb=JSON.parse(window.pako.ungzip(bytes,{toText:true}));
  window.HY_HANDBOOKS=window.HY_HANDBOOKS||{};
  window.HY_HANDBOOKS[id]=hb;
  delete packs[id];
  return hb;
}
function loadPackedHandbook(id){
  return fetch('data/handbooks/'+encodeURIComponent(id)+'.pack?v='+encodeURIComponent(version()))
    .then(res=>{ if(!res.ok) throw new Error('手册加载失败'); return res.arrayBuffer(); })
    .then(buffer=>{
      const hb=JSON.parse(window.pako.ungzip(new Uint8Array(buffer),{toText:true}));
      if(!hb || !Array.isArray(hb.chapters)) throw new Error('手册内容为空');
      CACHE[id]=hb;
      return hb;
    });
}
function loadHandbook(id){
  if(CACHE[id]) return Promise.resolve(CACHE[id]);
  if(window.HY_HANDBOOK_BINARY===1) return loadPackedHandbook(id);
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='data/handbooks/'+encodeURIComponent(id)+'.js?v='+encodeURIComponent(version());
    script.async=true;
    script.onload=()=>{
      try{
        const hb=(window.HY_HANDBOOKS && window.HY_HANDBOOKS[id]) || unpackHandbook(id);
        if(!hb || !Array.isArray(hb.chapters)){ reject(new Error('手册内容为空')); return; }
        CACHE[id]=hb; resolve(hb);
      }catch(e){ reject(e); }
    };
    script.onerror=()=>reject(new Error('手册加载失败'));
    document.head.appendChild(script);
  });
}
function subjectCard(meta){
  return `<a class="hb-subject" href="#/handbook/${esc(meta.id)}">
    <span class="hb-subject-top"><span class="hb-kind ${esc(meta.kind)}">${meta.kind==='system'?'系统背诵':'专题速查'}</span></span>
    <strong>${esc(meta.name)}</strong><span class="hb-tagline">${esc(meta.tagline||'按章节整理知识要点')}</span>
    <span class="hb-subject-stats"><span>${num(meta.stats.chapters)} 章</span><span>${num(meta.stats.cards)} 条知识</span><span>${num(meta.stats.linkedQuestions ?? meta.stats.usedQuestions)} 题关联</span></span>
    <span class="hb-read"><span class="action-link">开始阅读</span></span></a>`;
}
function paintDirectory(root,index){
  const q=dirQuery.trim().toLowerCase();
  const list=(index.subjects||[]).filter(meta=>(dirKind==='all'||meta.kind===dirKind)&&(!q||(meta.name+' '+(meta.tagline||'')+' '+meta.id).toLowerCase().includes(q)));
  const target=root.querySelector('#hbSubjects');
  if(target) target.innerHTML=list.length?list.map(subjectCard).join(''):'<div class="hb-empty"><b>没有匹配的科目</b><span>换个关键词或查看全部类型</span></div>';
  const count=root.querySelector('#hbDirCount');
  if(count) count.textContent=list.length+' 科';
  root.querySelectorAll('[data-hb-kind]').forEach(btn=>btn.classList.toggle('active',btn.dataset.hbKind===dirKind));
}
function renderDirectory(root,index){
  const items=index.subjects||[];
  const cards=items.reduce((n,x)=>n+(x.stats.cards||0),0);
  const chapters=items.reduce((n,x)=>n+(x.stats.chapters||0),0);
  root.innerHTML=`<div class="hb-shell">
    <section class="hb-hero"><span class="hb-eyebrow">KNOWLEDGE · READ · PRACTICE</span><h1>背诵手册</h1>
      <p>按学科特点分为系统背诵与专题速查。以知识总结为主，不展示完整题目和选项；读完可直接练相关题。</p>
      <div class="hb-stats"><div><b>${num(items.length)}</b><span>适合成册科目</span></div><div><b>${num(cards)}</b><span>分段知识点</span></div><div><b>${num(chapters)}</b><span>已整理章节</span></div></div></section>
    <section class="hb-directory"><div class="hb-section-head"><div><h2>选择科目</h2><p>不适合纯文字背诵的科目不单独成册</p></div><span id="hbDirCount">${items.length} 科</span></div>
      <div class="hb-dir-tools"><label class="hb-search"><span>⌕</span><input id="hbDirSearch" value="${esc(dirQuery)}" placeholder="搜索科目"></label>
        <div class="hb-kind-tabs"><button data-hb-kind="all">全部</button><button data-hb-kind="system">系统背诵</button><button data-hb-kind="reference">专题速查</button></div></div>
      <div id="hbSubjects" class="hb-grid"></div></section></div>`;
  const search=root.querySelector('#hbDirSearch');
  if(search) search.oninput=()=>{ dirQuery=search.value; paintDirectory(root,index); };
  root.querySelectorAll('[data-hb-kind]').forEach(btn=>btn.onclick=()=>{ dirKind=btn.dataset.hbKind; paintDirectory(root,index); });
  paintDirectory(root,index);
}
V.handbooks=async function(root){
  reader=null;
  try{ renderDirectory(root,await loadIndex()); }
  catch(e){ root.innerHTML=ui.empty('手册目录暂时打不开',e.message,'返回题库','#/library'); }
};

function cardsInScope(){
  if(!reader) return [];
  const chapters=reader.chapter==='all'?reader.data.chapters:reader.data.chapters.filter(ch=>ch.id===reader.chapter);
  const query=reader.query.trim().toLowerCase();
  const out=[];
  for(const ch of chapters) for(const card of ch.cards){
    if(reader.tag!=='all'&&card.tag!==reader.tag) continue;
    const body=card.detail||card.points.join(' ');
    if(query&&!(card.point+' '+body+' '+card.tag+' '+ch.name).toLowerCase().includes(query)) continue;
    out.push({...card,chapterName:ch.name,chapterId:ch.id});
  }
  return out;
}
function cardSummary(text){
  const raw=String(text==null?'':text);
  // 含数学定界符的要点保留完整文本，避免 86 字截断把 $$...$$ 切成两半后露出原始 LaTeX。
  if(raw.indexOf('$')>=0) return raw;
  return raw.length>86?raw.slice(0,86).replace(/[，、；：,;]/g,'')+'…':raw;
}
function knowledgeCard(card){
  const qids=(Array.isArray(card.qids)&&card.qids.length?card.qids:[card.qid]).filter((id,i,arr)=>id&&arr.indexOf(id)===i).slice(0,16).join(',');
  const part=card.parts>1?`<span class="hb-part">续 ${card.part}/${card.parts}</span>`:'';
  const points=Array.isArray(card.points)?card.points:[];
  const first=points[0]||'';
  const short=cardSummary(first);
  /* 首条要点超过摘要长度时，后续要点要连同首条完整内容一起可展开，避免单条长卡永久截断。 */
  const rest=short!==first?points:points.slice(1);
  const full=rest.length?`<details class="hb-full"><summary>展开完整要点</summary><ul class="hb-point-list">${rest.map(point=>`<li>${esc(point)}</li>`).join('')}</ul></details>`:'';
  return `<article class="hb-knowledge" data-hb-point="${U.escAttr(card.point)}" data-hb-chapter="${U.escAttr(card.chapterId)}"><div class="hb-card-meta"><span>${esc(card.chapterName)}</span><span>${esc(card.tag)}</span></div>
    <div class="hb-title-row"><h3>${esc(card.point)}</h3>${part}</div>
    ${short?`<p class="hb-mnemonic"><span class="hb-mnemonic-tag">速记</span>${esc(short)}</p>`:''}
    ${full}
    <div class="hb-card-actions"><button class="action-link" data-practice="${esc(qids)}" type="button">练相关题</button></div></article>`;
}
function startRelated(qids){
  if(!reader||!qids.length) return;
  HY.app.startPractice({mode:'handbook',subjectId:reader.id,qids,title:'背诵手册 · '+reader.data.name,autoNext:true});
}
function paintChapterNav(root){
  const nav=root.querySelector('#hbChapterNav');
  if(!nav||!reader) return;
  const chapters=reader.data.chapters;
  const index=chapters.findIndex(ch=>ch.id===reader.chapter);
  nav.hidden=reader.chapter==='all'||index<0;
  if(nav.hidden){ nav.innerHTML=''; return; }
  const chapter=chapters[index];
  nav.innerHTML=`<button data-chapter-step="-1" ${index===0?'disabled':''}>← 上一章</button><span>第 ${index+1} / ${chapters.length} 章<b>${esc(chapter.name)}</b></span><button data-chapter-step="1" ${index===chapters.length-1?'disabled':''}>下一章 →</button>`;
  nav.querySelectorAll('[data-chapter-step]').forEach(btn=>btn.onclick=()=>{
    const next=index+Number(btn.dataset.chapterStep);
    if(next<0||next>=chapters.length) return;
    reader.chapter=chapters[next].id; reader.shown=36; saveLastChapter(); renderReader(root);
    const controls=root.querySelector('.hb-controls');
    if(controls) controls.scrollIntoView({block:'start'});
  });
}
function lastChapterKey(id){ return 'hy_hb_last_' + id; }
function saveLastChapter(){
  if(!reader || !reader.id || reader.chapter === 'all') return;
  try{ localStorage.setItem(lastChapterKey(reader.id), reader.chapter); }catch(e){}
}
function quickCards(){
  if(!reader || reader.chapter === 'all' || reader.query.trim() || reader.tag !== 'all') return [];
  const chapter = reader.data.chapters.find(ch => ch.id === reader.chapter);
  if(!chapter) return [];
  const priority = ['核心知识','诊断与表现','机制与原因','治疗与处理','鉴别与易错','数值与标准','分类与分型','形态与结构'];
  const rank = tag => { const i = priority.indexOf(tag); return i < 0 ? 99 : i; };
  return [...chapter.cards]
    .filter(card => Array.isArray(card.points) && card.points.length)
    .sort((a,b) => rank(a.tag) - rank(b.tag) || (b.qids||[]).length - (a.qids||[]).length)
    .slice(0,5);
}
function paintQuick(root){
  const box = root.querySelector('#hbQuick');
  if(!box) return;
  const cards = quickCards();
  if(!cards.length){ box.hidden = true; box.innerHTML = ''; return; }
  const quickCount = cards.length;
  box.hidden = false;
  box.innerHTML = `<div class="hb-quick-head"><div><span class="hb-quick-kicker">本章必背 · ${quickCount} 条</span><h3>先背这 ${quickCount} 条，再往下读</h3></div><span class="hb-quick-hint">点条目跳到完整知识卡</span></div>
    <div class="hb-quick-list">${cards.map((card,i)=>{
      const first = card.points[0] || '';
      const short = first.length > 72 ? first.slice(0,72).replace(/[，、；：,;]/g,'') + '…' : first;
      return `<button class="hb-quick-item" type="button" data-quick-point="${U.escAttr(card.point)}"><span class="hb-quick-no">${String(i+1).padStart(2,'0')}</span><span class="hb-quick-copy"><b>${esc(card.point)}</b><span>${esc(short)}</span></span><span class="hb-quick-arrow">↓</span></button>`;
    }).join('')}</div>`;
  box.querySelectorAll('[data-quick-point]').forEach(btn => {
    btn.onclick = () => {
      let target = [...root.querySelectorAll('.hb-knowledge')].find(el => el.dataset.hbPoint === btn.dataset.quickPoint);
      // 本章必背卡优先展示高频条目，目标知识卡可能尚未包含在默认 36 条内；点击时按索引补载并滚动到目标，避免“可见卡片却提示不可见”。
      if(!target){
        const list = cardsInScope();
        const index = list.findIndex(card => card.point === btn.dataset.quickPoint);
        if(index >= reader.shown){
          reader.shown = Math.max(reader.shown, Math.min(list.length, index + 8));
          paintResults(root);
          target = [...root.querySelectorAll('.hb-knowledge')].find(el => el.dataset.hbPoint === btn.dataset.quickPoint);
        }
      }
      if(target){ target.scrollIntoView({behavior:'smooth', block:'start'}); target.classList.add('hb-flash'); setTimeout(()=>target.classList.remove('hb-flash'), 900); }
      else ui.toast('这条知识卡在当前筛选里不可见');
    };
  });
}
function paintResults(root){
  if(!reader) return;
  const list=cardsInScope();
  const visible=list.slice(0,reader.shown);
  const target=root.querySelector('#hbResults');
  const count=root.querySelector('#hbCount');
  const chapterIndex=reader.data.chapters.findIndex(ch=>ch.id===reader.chapter);
  const scope=reader.chapter==='all'?'全部章节':`第 ${chapterIndex+1} / ${reader.data.chapters.length} 章`;
  if(count) count.textContent=scope+' · '+num(list.length)+' 条知识';
  const scopeBtn=root.querySelector('#hbPracticeScope');
  if(scopeBtn){
    const available=list.length>0;
    scopeBtn.disabled=!available;
    scopeBtn.textContent=available?'练当前范围相关题 →':'当前范围暂无相关题';
    scopeBtn.setAttribute('aria-disabled', available?'false':'true');
  }
  if(target) target.innerHTML=visible.length?visible.map(knowledgeCard).join(''):'<div class="hb-empty"><b>当前范围没有匹配内容</b><span>可清空搜索或切换章节、知识角度</span></div>';
  root.querySelectorAll('[data-practice]').forEach(btn=>btn.onclick=()=>startRelated(btn.dataset.practice.split(',').filter(Boolean)));
  const more=root.querySelector('#hbMore');
  if(more){ more.hidden=visible.length>=list.length; more.textContent='继续加载（已显示 '+num(visible.length)+' / '+num(list.length)+'）'; }
  paintQuick(root);
  paintChapterNav(root);
  if(HY.math && HY.math.renderIn) HY.math.renderIn(root);
}
function renderReader(root){
  const hb=reader.data;
  const tags=[...new Set(hb.chapters.flatMap(ch=>ch.cards.map(card=>card.tag)))].filter(Boolean);
  root.innerHTML=`<div class="hb-shell hb-reader"><button type="button" class="hb-back" id="hbBack">← 返回上一步</button>
    <section class="hb-reader-head"><div class="hb-reader-title"><span class="hb-kind ${esc(hb.kind)}">${esc(hb.edition)}</span><h1>${esc(hb.name)}</h1><p>${esc(hb.tagline)}</p></div>
      <div class="hb-reader-stats"><span><b>${num(hb.stats.coveredChapters)}</b> 章</span><span><b>${num(hb.stats.cards)}</b> 条知识</span><span><b>${num(hb.stats.linkedQuestions ?? hb.stats.usedQuestions)}</b> 题关联</span></div></section>
    <section class="hb-controls"><label class="hb-search hb-reader-search"><span>⌕</span><input id="hbReaderSearch" value="${esc(reader.query)}" placeholder="搜索当前范围" aria-label="搜索当前手册范围"></label>
      <div class="hb-selects"><label><span>章节</span><select id="hbChapter"><option value="all">全部章节</option>${hb.chapters.map(ch=>`<option value="${esc(ch.id)}" ${reader.chapter===ch.id?'selected':''}>${esc(ch.name)}（${num(ch.cards.length)}）</option>`).join('')}</select></label>
        <label><span>知识角度</span><select id="hbTag"><option value="all">全部角度</option>${tags.map(tag=>`<option value="${esc(tag)}" ${reader.tag===tag?'selected':''}>${esc(tag)}</option>`).join('')}</select></label></div>
      <div class="hb-scope"><span id="hbCount"></span><button id="hbPracticeScope">练当前范围相关题 →</button></div></section>
    <section id="hbQuick" class="hb-quick" hidden></section>
    <main id="hbResults" class="hb-results"></main><button id="hbMore" class="hb-more"></button><nav id="hbChapterNav" class="hb-chapter-nav" aria-label="章节导航"></nav></div>`;
  const hbBack=root.querySelector('#hbBack');
  if(hbBack) hbBack.onclick=()=>HY.app.back();
  const search=root.querySelector('#hbReaderSearch');
  if(search) search.oninput=U.debounce(()=>{ reader.query=search.value; reader.shown=36; paintResults(root); },100);
  root.querySelector('#hbChapter').onchange=e=>{ reader.chapter=e.target.value; reader.shown=36; saveLastChapter(); paintResults(root); };
  root.querySelector('#hbTag').onchange=e=>{ reader.tag=e.target.value; reader.shown=36; paintResults(root); };
  root.querySelector('#hbMore').onclick=()=>{ reader.shown+=40; paintResults(root); };
  root.querySelector('#hbPracticeScope').onclick=()=>{
    const qids=[];
    for(const card of cardsInScope()){
      if(qids.length>=120) break;
      for(const qid of (card.qids||[card.qid])){
        if(qid&&!qids.includes(qid)) qids.push(qid);
        if(qids.length>=120) break;
      }
    }
    startRelated(qids.slice(0,120));
  };
  paintResults(root);
}
V.handbook=async function(root,id){
  if(!id){ U.go('handbooks'); return; }
  try{
    const index=await loadIndex();
    if(!(index.subjects||[]).some(x=>x.id===id)){
      root.innerHTML=ui.empty('该科目不单独生成文字手册','请从背诵手册目录选择适合文字复习的科目。','返回手册目录','#/handbooks');
      return;
    }
    ui.loading(true,'正在打开手册…');
    const hb=await loadHandbook(id);
    ui.loading(false);
    let saved = '';
    try{ saved = localStorage.getItem(lastChapterKey(id)) || ''; }catch(e){}
    const resumeChapter = (saved && hb.chapters.some(ch => ch.id === saved)) ? saved : (hb.chapters[0]?.id || 'all');
    reader={id,data:hb,chapter:resumeChapter,tag:'all',query:'',shown:36,resumed:!!saved};
    renderReader(root);
  }catch(e){
    ui.loading(false);
    root.innerHTML=ui.empty('手册加载失败',e.message,'返回手册目录','#/handbooks');
  }
};
})();
