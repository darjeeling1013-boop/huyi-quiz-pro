/* ============================================================
   app.js · 启动 / 路由 / 首页 / 题库 / 科目 / 练习入口
   ============================================================ */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const U = HY.util, ui = HY.ui, D = HY.data;
const V = HY.views = HY.views || {};

/* 口诀速记：只加载精选钩子，不再展示自动截断的答案碎片。 */
const MNEMONICS_ENABLED = true;

/* 快捷入口线性图标：统一 24 网格、1.7 描边 */
const QIC = {
  sun: '<span class="quick-ic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.5 4.5l1.4 1.4M18.1 18.1l1.4 1.4M2.5 12h2M19.5 12h2M4.5 19.5l1.4-1.4M18.1 5.9l1.4-1.4"/></svg></span>',
  shuffle: '<span class="quick-ic"><svg viewBox="0 0 24 24"><path d="M4 7h3l10 10h3M4 17h3l3-3M13.5 7h6.5M17 4l3 3-3 3M17 14l3 3-3 3"/></svg></span>',
  x: '<span class="quick-ic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M9 9l6 6M15 9l-6 6"/></svg></span>',
  clock: '<span class="quick-ic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 7.5v5l3 1.8"/></svg></span>',
  book: '<span class="quick-ic"><svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22.5zM20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5A2.5 2.5 0 0 1 20 22.5z"/></svg></span>',
  play: '<span class="quick-ic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M9.5 8.5v7l6-3.5z"/></svg></span>',
  star: '<span class="quick-ic"><svg viewBox="0 0 24 24"><path d="M12 3.8l2.5 5.1 5.6.8-4 3.9.9 5.5-5-2.6-5 2.6.9-5.5-4-3.9 5.6-.8z"/></svg></span>'
};

/* ---------------- 口诀速记数据加载 ---------------- */
const mnemonicPending = {};
function loadMnemonicData(id){
  if(!window.HY_MNEMONIC_INDEX || !window.HY_MNEMONIC_INDEX[id]) return Promise.reject(new Error('本科口诀正在整理'));
  if(window.HY_MNEMONICS && window.HY_MNEMONICS[id]) return Promise.resolve(window.HY_MNEMONICS[id]);
  if(mnemonicPending[id]) return mnemonicPending[id];
  const p = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'data/mnemonics/' + encodeURIComponent(id) + '.js?v=' + encodeURIComponent((D.manifest && D.manifest.version) || '');
    script.async = true;
    script.onload = () => {
      const d = window.HY_MNEMONICS && window.HY_MNEMONICS[id];
      if(d && Array.isArray(d.cards)) resolve(d);
      else reject(new Error('口诀数据为空'));
    };
    script.onerror = () => reject(new Error('本科口诀正在整理'));
    document.head.appendChild(script);
  });
  mnemonicPending[id] = p;
  p.catch(() => { delete mnemonicPending[id]; });
  return p;
}

/* ---------------- 口诀速记索引口径 ---------------- */
function mnemonicStats(){
  const idx = window.HY_MNEMONIC_INDEX || {};
  const metas = (D.manifest && D.manifest.subjects) || [];
  const subjects = metas.filter(m => idx[m.id] && Number(idx[m.id].cards) > 0);
  const total = subjects.reduce((n,m)=>n + Number(idx[m.id].cards || 0), 0);
  return { idx, metas, subjects, total };
}

/* ---------------- 启动练习 ---------------- */
HY.app = {
  /* 目标科目：空数组表示不限制；所有抽题入口共用这一份口径 */
  targetIds(){
    const metas = (D.manifest||{}).subjects || [];
    const raw = HY.settings.get('targetSubjects') || '';
    const ids = String(raw).split(',').map(s=>s.trim()).filter(id => metas.some(m=>m.id===id));
    return ids.length && ids.length < metas.length ? ids : [];
  },
  targetMetas(){
    const metas = (D.manifest||{}).subjects || [];
    const ids = this.targetIds();
    return ids.length ? metas.filter(m=>ids.includes(m.id)) : metas;
  },
  defaultSubject(preferred){
    const metas = (D.manifest||{}).subjects || [];
    if(!metas.length) return '';
    const ids = this.targetIds();
    if(!ids.length) return preferred && metas.some(m=>m.id===preferred) ? preferred : metas[0].id;
    return preferred && ids.includes(preferred) ? preferred : ids[0];
  },

  async startPractice(cfg){
    try{
      if(!cfg.subjectId && cfg.qids && cfg.qids.length){
        cfg.subjectId = D.subjectOfQid(cfg.qids[0]);
      }
      if(!cfg.subjectId) throw new Error('未找到题目所属科目，请回题库重新进入');
      // 整科顺序练习优先续做：同一科目存在未完成会话时直接回到上次断点，
      // 避免“继续顺序练习/开始练习”每次从第 1 题重新组卷。
      if(cfg.mode === 'subject' && !cfg.chapterId && !cfg.qids && !cfg.restart){
        const active = await HY.quiz.findSequential(cfg.subjectId, cfg.recite);
        if(active){
          HY.settings.set('lastSubject', cfg.subjectId);
          U.go('practice/' + active.id);
          return;
        }
      }
      ui.loading(true, '正在组卷…');
      const s = await HY.quiz.start(cfg);
      ui.loading(false);
      if(s){
        if(cfg.subjectId) HY.settings.set('lastSubject', cfg.subjectId);
        U.go('practice/' + s.id);
      }
    }catch(e){
      ui.loading(false);
      ui.toast('无法开始：' + e.message);
    }
  },

  async daily(){
    const metas = (D.manifest||{}).subjects || [];
    const last = HY.app.defaultSubject(HY.settings.get('lastSubject'));
    const subject = await D.loadSubject(last);
    const wrongs = await HY.db.getAll('wrong');
    const wrongIds = wrongs.filter(w => w.subjectId === last).slice(0, 8).map(w=>w.qid);
    const fresh = subject.questions.filter(q => !wrongIds.includes(q.i));
    const freshLimit = Math.max(0, 20 - wrongIds.length);
    const qids = wrongIds.concat(U.shuffle(fresh).slice(0, freshLimit).map(q=>q.i));
    HY.app.startPractice({ mode:'daily', subjectId:last, qids, title:'每日一练 · ' + subject.name });
  },

  async random(subjectId, n){
    const id = HY.app.defaultSubject(subjectId || HY.settings.get('lastSubject'));
    const s = await D.loadSubject(id);
    HY.app.startPractice({ mode:'random', subjectId:id, limit:n||20, title:'随机练习 · ' + s.name });
  },

  async exam(){
    const metas = HY.app.targetMetas();
    const targetIds = HY.app.targetIds();
    const last = HY.app.defaultSubject(HY.settings.get('lastSubject'));
    const m = ui.modal({
      title: '模拟考试',
      html: `<div class="setting-row" style="padding:0 0 12px;border:0">
        <div class="sr-main"><b>科目</b><span>按科目随机组卷</span></div>
        <select class="input" id="examSub" style="width:auto;max-width:200px">${metas.map(x=>`<option value="${x.id}" ${x.id===last?'selected':''}>${U.esc(x.name)}</option>`).join('')}</select>
      </div>
      <div class="setting-row" style="padding:0 0 12px;border:0">
        <div class="sr-main"><b>题量</b><span>建议 50–100 题</span></div>
        <div class="seg-ctrl" id="examNum">${[20,50,100].map((n,i)=>`<button data-v="${n}" class="${i===1?'on':''}">${n}</button>`).join('')}</div>
      </div>
      <div class="setting-row" style="padding:0 0 12px;border:0">
        <div class="sr-main"><b>时长</b><span>倒计时结束后自动交卷</span></div>
        <div class="seg-ctrl" id="examTime">${[30,60,90].map((n,i)=>`<button data-v="${n}" class="${i===1?'on':''}">${n} 分钟</button>`).join('')}</div>
      </div>
      <p class="small muted">${targetIds.length?`当前只显示 ${targetIds.length} 个目标科目。`:''}考试中不显示答案解析，交卷后统一查看。</p>`,
      actions: `<button class="btn btn-ghost" data-act="cancel">取消</button><button class="btn btn-primary" data-act="start">开始考试</button>`
    });
    let num = 50, mins = 60;
    m.el.querySelectorAll('#examNum button').forEach(el=>el.onclick=()=>{ num=+el.dataset.v; m.el.querySelectorAll('#examNum button').forEach(b=>b.classList.toggle('on',b===el)); });
    m.el.querySelectorAll('#examTime button').forEach(el=>el.onclick=()=>{ mins=+el.dataset.v; m.el.querySelectorAll('#examTime button').forEach(b=>b.classList.toggle('on',b===el)); });
    m.el.querySelector('[data-act="cancel"]').onclick = () => m.close();
    m.el.querySelector('[data-act="start"]').onclick = async () => {
      const sid = m.el.querySelector('#examSub').value;
      m.close();
      try{
        ui.loading(true, '正在载入考试科目…');
        const s = await D.loadSubject(sid);
        ui.loading(false);
        HY.app.startPractice({ mode:'exam', subjectId:sid, limit:num, title:'模拟考试 · ' + s.name, exam:true, judgeMode:'submit', timeLimit:mins });
      }catch(e){
        ui.loading(false);
        ui.toast('无法开始：' + e.message);
      }
    };
  }
};

/* ============================================================
   首页
   ============================================================ */
V.home = async function(root){
  const [progress, daily, wrongs, favs, sessions] = await Promise.all([
    HY.db.getAll('progress'), HY.db.getAll('daily'), HY.db.getAll('wrong'), HY.db.getAll('fav'), HY.sessions.all()
  ]);
  const pmap = D.progressMap(progress);
  const total = D.totalCount();
  const done = progress.length;
  const ok = progress.filter(p=>p.status==='ok').length;
  const graded = progress.filter(p=>p.status==='ok'||p.status==='bad').length;
  const rate = graded ? ok/graded : 0;
  const today = daily.find(d=>d.date === U.todayStr()) || { answered:0, correct:0, durationMs:0 };
  const todayGraded = U.dailyGraded(today);
  const todayRate = todayGraded ? (today.correct||0)/todayGraded : 0;
  const goal = HY.settings.get('dailyGoal') || 30;
  const examDate = HY.settings.get('examDate');
  let daysLeft = null;
  if(examDate){
    const t = new Date(examDate + 'T00:00:00');
    daysLeft = Math.ceil((t - new Date()) / 86400000);
  }
  // 连续打卡
  const dayMap = {}; daily.forEach(d=>dayMap[d.date]=d);
  let streak = 0;
  for(let i=0;i<400;i++){
    const d=new Date(); d.setDate(d.getDate()-i);
    const k=U.dateStr(d);
    if(dayMap[k] && dayMap[k].answered>0) streak++;
    else if(i>0) break;
  }
  // 最近未完成会话
  const active = sessions.filter(s=>!s.finished).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0];
  // 薄弱科目
  const bySub = {};
  progress.forEach(p=>{
    const s=bySub[p.subjectId]=bySub[p.subjectId]||{done:0,ok:0,graded:0};
    s.done++; s.ok += p.status==='ok'?1:0;
    if(p.status==='ok'||p.status==='bad') s.graded++;
  });
  const smap = {}; (D.manifest.subjects||[]).forEach(s=>smap[s.id]=s);
  const targetIds = HY.app.targetIds();
  const targetMode = targetIds.length > 0;
  const targetMetas = HY.app.targetMetas();
  const weak = Object.keys(bySub).filter(id=>bySub[id].done>=5 && (!targetMode || targetIds.includes(id))).map(id=>({
    id, name:(smap[id]||{}).name||id, rate:bySub[id].graded?bySub[id].ok/bySub[id].graded:0, done:bySub[id].done
  })).sort((a,b)=>a.rate-b.rate).slice(0,3);

  const last = HY.app.defaultSubject(HY.settings.get('lastSubject'));
  const lastName = (smap[last]||{}).name || '题库';
  const examTarget = HY.settings.get('examKlass') || HY.settings.get('examMajor') || '';
  const engSummary = window.HY.english ? window.HY.english.summary() : null;
  const mnSummary = mnemonicStats();

  root.innerHTML = `<div class="hero">
    <div class="hero-top">
      <div>
        <div class="hero-greet">${U.greet()} · ${new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})}</div>
        <h1 class="hero-title">${daysLeft!=null ? (daysLeft>0?`距离考试还有 ${daysLeft} 天`:'考试日期已到，稳住心态') : '今天也要稳稳拿下'}</h1>
        <div class="hero-sub">${daysLeft!=null ? '按计划推进，错题优先消化' : '设定考试日期，让每日目标更清晰'}</div>
      </div>
      <div class="hero-ring">${ui.ring(total?done/total:0, 64, {stroke:5, label:true})}</div>
    </div>
    <div class="hero-stat">
      <div><b>${U.fmtNum(done)}</b><span>累计做题</span></div>
      <div><b>${(rate*100).toFixed(0)}%</b><span>总正确率</span></div>
      <div><b>${today.answered}</b><span>今日题量</span></div>
      <div><b>${streak}</b><span>连续打卡</span></div>
    </div>
  </div>

  <a class="home-ai-note" href="#/about" aria-label="查看 AI 维护说明与关于">
    <span class="hai-badge">AI</span>
    <span class="hai-copy"><b>AI 维护说明</b><span>题目与解析由 AI 辅助巡检、校验和整理；题库永久免费，不设付费墙。</span></span>
    <span class="action-link home-action" aria-hidden="true">查看</span>
  </a>

  <div class="section">
    ${active ? `${continueHTML(active)}` : `
    <div class="continue-card">
      <div class="continue-ring continue-ring-empty" aria-hidden="true"><span>${U.esc((lastName||'系').slice(0,1))}</span></div>
      <div class="continue-main"><h3>从「${U.esc(lastName)}」开始</h3><p>按顺序练习本科目，建立今天的节奏</p></div>
      <div class="continue-actions"><button class="action-link is-solid home-action" id="startLast">开始练习</button></div>
    </div>`}
  </div>

  <a class="exam-home-entry" href="#/exams">
    <span class="exam-home-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M4 9.5h16M8 3.8v3.4M16 3.8v3.4M8.5 13h2M13.5 13h2M8.5 16.5h2"/></svg></span>
    <div class="exam-home-copy"><h3>考试日程</h3><p>${examTarget ? `已记住：${U.esc(examTarget)}` : '查看科目、时间与考场'}</p></div>
    <span class="action-link home-action">查看</span>
  </a>

  <a class="exam-home-entry eng-home-entry" href="#/english">
    <span class="eng-home-ic" aria-hidden="true">Aa</span>
    <div class="exam-home-copy"><h3>英语学习</h3>${engSummary ? `<div class="eng-home-progress"><span class="eng-home-bar"><i style="width:${Math.min(100, Math.round((engSummary.today||0)/(engSummary.goal||30)*100))}%"></i></span><span>今日进度</span></div>` : ''}</div>
    <span class="action-link is-glass home-action">${engSummary && engSummary.today ? '继续' : '开始背'}</span>
  </a>

  ${mnSummary.subjects.length ? `<a class="mn-entry mn-home-entry" href="#/mnemonics">
    <span class="mn-entry-ic">${QIC.book}</span>
    <span class="mn-entry-main"><b>口诀速记</b><span>${mnSummary.subjects.length} 科 · ${U.fmtNum(mnSummary.total)} 条精选钩子</span></span>
    <span class="action-link home-action">打开</span>
  </a>` : ''}

  <div class="section">
    <div class="section-head"><h2 class="section-title">快捷入口</h2></div>
    <div class="quick-grid">
      <button class="quick-item" id="qDaily">${QIC.sun}<b>每日一练</b><span>20 题 · 错题优先</span></button>
      <button class="quick-item" id="qRandom">${QIC.shuffle}<b>随机 20 题</b><span>${U.esc(lastName)}</span></button>
      <button class="quick-item" id="qExam">${QIC.clock}<b>模拟考试</b><span>计时组卷 · 交卷评分</span></button>
      <button class="quick-item" id="qRecite">${QIC.book}<b>边做边学</b><span>逐题解析 · ${U.esc(lastName)}</span></button>
      <button class="quick-item quick-wide" id="qHandbook">${QIC.book}<b>背诵手册</b><span>分科知识点 · 连续阅读</span></button>
    </div>
  </div>

  <div class="section">
    <div class="section-head"><h2 class="section-title">今日数据</h2><a class="section-more" href="#/stats">查看统计 ›</a></div>
    <div class="today-grid">
      
      <div class="today-item"><b>${todayGraded?Math.round(todayRate*100)+'%':'—'}</b><span>正确率</span></div>
      <div class="today-item"><b>${U.fmtTime(today.durationMs||0)}</b><span>用时</span></div>
      <div class="today-item"><b>${Math.min(today.answered,goal)}/${goal}</b><span>目标</span></div>
    </div>
    <div class="bar" style="margin-top:10px"><i style="width:${Math.min(100,today.answered/goal*100)}%"></i></div>
  </div>

  <div class="section">
    <div class="section-head"><h2 class="section-title">${targetMode?'目标科目薄弱项':'薄弱科目'}</h2><a class="section-more" href="#/library">全部科目 ›</a></div>
    ${weak.length ? `<div class="weak-list">${weak.map(w=>`
      <div class="weak-row"><span class="name ellipsis">${U.esc(w.name)}</span>
        <div class="bar"><i style="width:${Math.round(w.rate*100)}%"></i></div>
        <span class="pct">${Math.round(w.rate*100)}%</span>
        <a class="go" href="#/subject/${w.id}">去强化</a>
      </div>`).join('')}</div>` : `<p class="small muted">${targetMode?'目标科目做题满 5 题后，这里会显示正确率最低的科目。':'做题满 5 题后，这里会显示正确率最低的科目。'}</p>`}
  </div>

  <p class="small muted" style="text-align:center;padding:8px 0 30px">仅供学习参考 · 不构成医疗建议</p>`;

  const startLast = root.querySelector('#startLast');
  if(startLast) startLast.onclick = () => HY.app.startPractice({ mode:'subject', subjectId:last, title:'顺序练习 · ' + lastName });
  const qd = root.querySelector('#qDaily'); if(qd) qd.onclick = () => HY.app.daily();
  const qr = root.querySelector('#qRandom'); if(qr) qr.onclick = () => HY.app.random(last, 20);
  const qe = root.querySelector('#qExam'); if(qe) qe.onclick = () => HY.app.exam();
  const qrc = root.querySelector('#qRecite'); if(qrc) qrc.onclick = () => HY.app.startPractice({ mode:'subject', subjectId:last, recite:true, title:'边做边学 · ' + lastName });
  const qhb = root.querySelector('#qHandbook'); if(qhb) qhb.onclick = () => U.go('handbooks');
  root.querySelectorAll('[data-resume]').forEach(el => el.onclick = () => U.go('practice/' + el.dataset.resume));
};

function continueHTML(s){
  const done = Object.keys(s.answers||{}).filter(k=>s.answers[k].submitted).length;
  const total = s.qids.length;
  const pct = total ? done / total : 0;
  const pos = total ? Math.min((Number(s.index)||0) + 1, total) : 0;
  return `<div class="continue-card">
    <div class="continue-ring">${ui.ring(pct, 54, {stroke:4, label:true})}</div>
    <div class="continue-main">
      <div class="kicker">CONTINUE</div>
      <h3>${U.esc(s.subjectName || s.title)}</h3>
      <p>已完成 ${done}/${total} · 上次断点 第 ${pos}/${total} 题 · ${new Date(s.updatedAt||s.startedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</p>
    </div>
    <div class="continue-actions">
      <button class="action-link is-solid home-action" data-resume="${s.id}">继续</button>
    </div>
  </div>`;
}

/* ============================================================
   题库
   ============================================================ */
V.library = async function(root){
  const progress = await HY.db.getAll('progress');
  const metas = (D.manifest||{}).subjects || [];
  const allCats = D.categories();
  const subjectTags = window.HY_SUBJECT_TAGS || {};
  const subjectTitle = name => String(name || '').replace(/（(?:A|B)平台）/g, '').replace(/（第[一二三四]学期）/g, '').trim();
  const tagHtml = id => {
    const t = subjectTags[id] || {};
    const list = [];
    if(t.platform) list.push(`<span class="tag ${t.platform.indexOf('B') >= 0 ? 'tag-warning' : 'tag-primary'}" title="来源平台：${U.escAttr(t.platform)}">${U.esc(t.platform)}</span>`);
    if(t.semester) list.push(`<span class="tag tag-blue" title="学期：${U.escAttr(t.semester)}">${U.esc(t.semester)}</span>`);
    return list.length ? `<div class="sc-tags">${list.join('')}</div>` : '';
  };
  const readTargets = () => {
    const raw = HY.settings.get('targetSubjects') || '';
    const ids = String(raw).split(',').map(s=>s.trim()).filter(id => metas.some(m=>m.id===id));
    return ids.length && ids.length < metas.length ? ids : [];
  };
  const state = { cat:'all', key:'', target:readTargets() };
  // 一次遍历 progress，避免每个科目都全量扫一遍（重度用户可少 60×N 次循环）
  const bySub = {};
  progress.forEach(p => {
    const id = p.subjectId;
    if(!id) return;
    const st = bySub[id] = bySub[id] || { done:0, ok:0, graded:0 };
    st.done++;
    if(p.status === 'ok') st.ok++;
    if(p.status === 'ok' || p.status === 'bad') st.graded++;
  });
  function statsFor(m){
    const st = bySub[m.id] || { done:0, ok:0, graded:0 };
    return { done: st.done, ok: st.ok, graded: st.graded, rate: st.graded ? st.ok/st.graded : 0, progress: m.count ? st.done/m.count : 0 };
  }
  function targetMetas(){
    return state.target.length ? metas.filter(m=>state.target.includes(m.id)) : metas;
  }

  function openTargetPicker(){
    const selected = new Set(state.target.length ? state.target : metas.map(m=>m.id));
    const groups = allCats.filter(cat => metas.some(m=>m.category===cat)).map(cat=>{
      const list = metas.filter(m=>m.category===cat);
      return `<div class="target-group" data-cat="${U.esc(cat)}">
        <div class="target-group-head"><b>${U.esc(cat)}</b><span>${list.length} 科</span><button class="target-mini" type="button">全选本类</button></div>
        ${list.map(m=>`<label class="target-row"><input type="checkbox" value="${U.escAttr(m.id)}" ${selected.has(m.id)?'checked':''}><span class="tr-name">${U.esc(m.name)}</span><span class="tr-count">${U.fmtNum(m.count)} 题</span></label>`).join('')}
      </div>`;
    }).join('');
    const m = ui.modal({
      title: '选择目标科目',
      html: `<p class="target-intro">勾选你正在学的科目，题库只显示这些科目。以后可以随时回来调整，也可以恢复全部 ${metas.length} 科。</p>
        <div class="target-quick"><button class="btn btn-ghost btn-sm" type="button" data-act="all">全选</button><button class="btn btn-ghost btn-sm" type="button" data-act="none">清空</button><span id="targetCountLabel"></span></div>
        <div class="target-list" id="targetList">${groups}</div>`,
      actions: `<button class="btn btn-ghost" data-act="cancel">取消</button><button class="btn btn-primary" data-act="save">保存目标</button>`
    });
    const list = m.el.querySelector('#targetList');
    const countLabel = m.el.querySelector('#targetCountLabel');
    const save = m.el.querySelector('[data-act="save"]');
    const selectedIds = () => Array.from(list.querySelectorAll('input:checked')).map(el=>el.value);
    const sync = () => {
      const ids = selectedIds();
      countLabel.textContent = `已选 ${ids.length} / ${metas.length} 科`;
      save.disabled = ids.length === 0;
      list.querySelectorAll('.target-group').forEach(g=>{
        const boxes = Array.from(g.querySelectorAll('input'));
        const checked = boxes.filter(b=>b.checked).length;
        const mini = g.querySelector('.target-mini');
        if(mini) mini.textContent = checked === boxes.length ? '取消本类' : '全选本类';
      });
    };
    list.addEventListener('change', sync);
    m.el.querySelector('[data-act="all"]').onclick = () => { list.querySelectorAll('input').forEach(b=>b.checked=true); sync(); };
    m.el.querySelector('[data-act="none"]').onclick = () => { list.querySelectorAll('input').forEach(b=>b.checked=false); sync(); };
    list.querySelectorAll('.target-mini').forEach(btn=>{
      btn.onclick = () => {
        const group = btn.closest('.target-group');
        const boxes = Array.from(group.querySelectorAll('input'));
        const all = boxes.every(b=>b.checked);
        boxes.forEach(b=>b.checked=!all);
        sync();
      };
    });
    m.el.querySelector('[data-act="cancel"]').onclick = m.close;
    save.onclick = () => {
      const ids = selectedIds();
      if(!ids.length){ ui.toast('至少选择 1 个科目'); return; }
      const all = ids.length === metas.length;
      HY.settings.set('targetSubjects', all ? '' : ids.join(','));
      if(!all && !ids.includes(HY.settings.get('lastSubject'))) HY.settings.set('lastSubject', ids[0]);
      state.target = all ? [] : ids;
      state.cat = 'all';
      m.close();
      ui.toast(all ? '已恢复显示全部科目' : `已设为 ${ids.length} 个目标科目`);
      render();
    };
    sync();
  }

  function applySearch(){
    const key = state.key.trim().toLowerCase();
    let hitCount = 0;
    root.querySelectorAll('.subject-card').forEach(card=>{
      const hit = !key || (card.dataset.name||'').toLowerCase().includes(key);
      if(hit) hitCount++;
      card.style.display = hit ? '' : 'none';
    });
    root.querySelectorAll('.cat-block').forEach(block=>{
      const any = Array.from(block.querySelectorAll('.subject-card')).some(c=>c.style.display !== 'none');
      block.style.display = any ? '' : 'none';
    });
    const count = root.querySelector('.lib-count');
    if(count){
      count.textContent = `共 ${hitCount} 科${state.target.length ? ` / ${metas.length}` : ''}`;
    }
  }

  function render(){
    const visible = targetMetas();
    const cats = allCats.filter(cat=>visible.some(m=>m.category===cat));
    if(state.cat!=='all' && !cats.includes(state.cat)) state.cat='all';
    const blocks = cats.map(cat=>{
      const list = visible.filter(m=>m.category===cat);
      if(!list.length) return '';
      return `<div class="cat-block" data-cat="${U.esc(cat)}">
        <div class="cat-head"><h2>${U.esc(cat)}</h2><span class="count">${list.length} 科 · ${U.fmtNum(U.sum(list,m=>m.count))} 题</span><div class="line"></div></div>
        <div class="subject-grid">${list.map(m=>{
          const st = statsFor(m);
          const stTags = subjectTags[m.id] || {};
          const searchName = [m.name, stTags.platform, stTags.semester].filter(Boolean).join(' ');
          return `<a class="subject-card" data-cat="${U.esc(m.category)}" href="#/subject/${m.id}" data-name="${U.escAttr(searchName)}">
            <div class="sc-top"><div class="sc-title-wrap">${tagHtml(m.id)}<h3>${U.esc(subjectTitle(m.name))}</h3></div><span class="sc-cat">${U.esc(m.category)}</span></div>
            <div class="sc-meta"><span><b>${U.fmtNum(m.count)}</b> 题</span><span>已做 <b>${st.done}</b></span><span>正确率 <b>${st.graded?Math.round(st.rate*100)+'%':'—'}</b></span></div>
            <div class="bar"><i style="width:${Math.round(st.progress*100)}%"></i></div>
            <div class="sc-foot"><span class="sc-pct">${Math.round(st.progress*100)}%</span><span class="sc-go">进入 ›</span></div>
          </a>`;
        }).join('')}</div>
      </div>`;
    }).join('');

    const targetCount = state.target.length;
    const desc = targetCount
      ? `当前只显示 <b>${targetCount}</b> 个目标科目 · ${U.fmtNum(U.sum(visible,m=>m.count))} 道题。点右侧「目标科目」可随时调整。`
      : `${metas.length} 个科目 · ${U.fmtNum(D.totalCount())} 道题 · 覆盖医学基础、临床、口腔与思政。点击科目进入章节练习。`;
    const opIndex = window.HY_ONEPAGER_INDEX;
    const knIndex = window.HY_KNOWLEDGE_INDEX;
    const mnSummary = mnemonicStats();
    const resourceCards = [
      opIndex ? `<a class="lib-resource-card" href="#/onepagers"><span class="lr-kicker">ONE-PAGE</span><b>一页纸速览</b><span>${U.fmtNum(opIndex.totalSubjects || 0)} 科高频结论 · 考前扫一遍</span><i>进入 ›</i></a>` : '',
      `<a class="lib-resource-card" href="#/handbooks"><span class="lr-kicker">HANDBOOK</span><b>背诵手册</b><span>分科知识卡 · 可按章节连续阅读</span><i>进入 ›</i></a>`,
      mnSummary.subjects.length ? `<a class="lib-resource-card" href="#/mnemonics"><span class="lr-kicker">MNEMONIC</span><b>口诀速记</b><span>${mnSummary.subjects.length} 科 · ${U.fmtNum(mnSummary.total)} 条精选口诀</span><i>进入 ›</i></a>` : '',
      knIndex ? `<a class="lib-resource-card" href="#/knowledge"><span class="lr-kicker">KNOWLEDGE</span><b>知识点图谱</b><span>${U.fmtNum(knIndex.totalPoints || 0)} 个高频考点 · 点题即练</span><i>进入 ›</i></a>` : ''
    ].filter(Boolean).join('');
    const resourceRow = resourceCards ? `<div class="lib-resource-row" aria-label="学习资源入口">${resourceCards}</div>` : '';
    root.innerHTML = `<div class="page-head">
      <div class="page-kicker">QUESTION BANK</div>
      <h1 class="page-title">题库</h1>
      <p class="page-desc">${desc}</p>
    </div>
    ${resourceRow}
    <div class="library-toolbar">
      <div class="search-box"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.6"/></svg>
        <input class="input" id="libSearch" placeholder="搜索科目，如：内科" value="${U.escAttr(state.key)}"></div>
      <button class="btn btn-ghost target-btn${targetCount?' on':''}" id="btnTarget" type="button">${targetCount?`目标科目 · ${targetCount}`:'选择目标科目'}</button>
      <span class="lib-count">共 ${visible.length} 科${targetCount?` / ${metas.length}`:''}</span>
    </div>
    <div class="pill-row" id="catPills">
      <button class="pill ${state.cat==='all'?'active':''}" data-cat="all">全部</button>
      ${cats.map(c=>`<button class="pill ${state.cat===c?'active':''}" data-cat="${U.esc(c)}">${U.esc(c)}</button>`).join('')}
    </div>
    <div id="libBody">${blocks}</div>`;

    const search = root.querySelector('#libSearch');
    search.oninput = U.debounce(()=>{
      state.key = search.value.trim();
      applySearch();
    }, 200);
    root.querySelector('#btnTarget').onclick = openTargetPicker;
    root.querySelectorAll('#catPills .pill').forEach(el=>el.onclick=()=>{
      state.cat = el.dataset.cat;
      root.querySelectorAll('#catPills .pill').forEach(b=>b.classList.toggle('active',b===el));
      root.querySelectorAll('.cat-block').forEach(block=>{
        block.style.display = (state.cat==='all' || block.dataset.cat===state.cat) ? '' : 'none';
      });
    });
    applySearch();
  }
  render();
};

/* ============================================================
   科目详情
   ============================================================ */
V.subject = async function(root, id){
  if(!id){ U.go('library'); return; }
  ui.loading(true, '正在加载科目…');
  let s;
  try{ s = await D.loadSubjectMeta(id); }
  catch(e){ ui.loading(false); root.innerHTML = ui.empty('加载失败', e.message, '返回题库', '#/library'); return; }
  ui.loading(false);
  const progress = await HY.db.getAll('progress');
  const pmap = D.progressMap(progress);
  const st = D.subjectStats(s, pmap);
  const activeSeq = await HY.quiz.findSequential(id, false);
  const seqPos = activeSeq ? Math.min((Number(activeSeq.index)||0) + 1, activeSeq.qids.length) : 0;
  const meta = D.subjectMeta(id);
  const typeIndex = (window.HY_TYPE_INDEX || {})[id] || {};
  const typeTotals = typeIndex.types || {};
  const chapterTypes = typeIndex.chapters || {};
  const TYPE_GROUPS = [
    { name:'客观题', hint:'先做单选、多选、判断、填空', types:['single','multiple','judge','blank'] },
    { name:'大题', hint:'名词解释、简答、问答、病例、论述', types:['term','short','qa','case','essay'] }
  ];
  const bigTypes = ['term','short','qa','case','essay'];
  const studyGate = (HY.study && HY.study.has(id)) ? HY.study.gateHTML(id) : '';

  const chapters = s.chapters.map((c, i)=>{
    const cs = D.chapterStats(c, s, pmap);
    const ct = chapterTypes[c.id] || {};
    const choice = (ct.single || 0) + (ct.multiple || 0);
    const big = bigTypes.reduce((n,t)=>n+(ct[t] || 0), 0);
    const tags = [
      ['选择', choice], ['判断', ct.judge || 0], ['填空', ct.blank || 0], ['大题', big]
    ].filter(x=>x[1] > 0).map(([name,n]) =>
      `<span class="ch-type-tag">${name} <b>${U.fmtNum(n)}</b></span>`
    ).join('');
    return `<div class="chapter-row" data-ch="${c.id}">
      <span class="ch-index"><b>${String(i+1).padStart(2,'0')}</b><span>章</span></span>
      <div class="ch-main">
        <div class="ch-name">${U.esc(c.name)}</div>
        <div class="ch-sub">${cs.total} 题 · 已做 ${cs.done} · 正确率 ${(cs.ok+cs.bad)?Math.round(cs.rate*100)+'%':'—'}</div>
        ${tags ? `<div class="ch-type-tags">${tags}</div>` : ''}
      </div>
      <div class="ch-bar"><div class="bar"><i style="width:${Math.round(cs.progress*100)}%"></i></div></div>
      <span class="ch-pct">${Math.round(cs.progress*100)}%</span>
      <div class="ch-side">
        <span class="ch-go">顺序 ›</span>
        <button class="ch-type-btn" data-ch-type="${c.id}" type="button">题型</button>
      </div>
    </div>`;
  }).join('');

  const typeCards = TYPE_GROUPS.map(group => {
    const total = group.types.reduce((n,t)=>n+(typeTotals[t] || 0), 0);
    const cards = group.types.map(t => {
      const n = typeTotals[t] || 0;
      return `<button class="type-card ${n?'':'is-empty'}" data-type="${t}" type="button" ${n?'':'disabled'}>
        <span class="type-card-kicker">${group.name}</span>
        <b>${U.esc(D.typeName(t))}</b>
        <span class="type-card-count">${U.fmtNum(n)} 题</span>
      </button>`;
    }).join('');
    return `<div class="type-group">
      <div class="type-group-head"><h3>${group.name}</h3><span>${U.fmtNum(total)} 题 · ${group.hint}</span></div>
      <div class="type-grid">${cards}</div>
    </div>`;
  }).join('');

  root.innerHTML = `<div class="subject-hero">
    <div class="sh-main">
      <div class="sh-topline">
        <div class="sh-cat">${U.esc(s.category)} · ${U.esc(s.short||'')}</div>
        <span class="sh-chapters">${s.chapters.length} 章 · 解析 ${meta?meta.analysisRate:0}%</span>
      </div>
      <h1>${U.esc(s.name)}</h1>
      <div class="sh-meta"><span>总题 <b>${U.fmtNum(st.total)}</b></span><span>已做 <b>${st.done}</b></span><span>正确率 <b>${(st.ok+st.bad)?Math.round(st.rate*100)+'%':'—'}</b></span>${activeSeq ? `<span>上次断点 <b>第 ${seqPos}/${U.fmtNum(st.total)} 题</b></span>` : ''}</div>
      <div class="subject-actions">
        <button class="btn btn-primary sa-main" id="sContinue">${activeSeq?'继续顺序练习':'开始顺序练习'}</button>
        <button class="btn btn-ghost sa-quick" id="sRandom">随机 20 题</button>
        <button class="btn btn-ghost sa-quick" id="sWrong">本科错题</button>
      </div>
      <div class="subject-tools" aria-label="学习工具">
        <button class="subject-tool" id="sExport" type="button">导出题目</button>
        <button class="subject-tool" id="sHandbook" type="button">背诵手册</button>
        ${(window.HY_ONEPAGER_INDEX && (window.HY_ONEPAGER_INDEX.subjects || []).some(x => x.id === id)) ? '<button class="subject-tool" id="sOnepager" type="button">一页纸</button>' : ''}
        ${(window.HY_KNOWLEDGE_INDEX && (window.HY_KNOWLEDGE_INDEX.subjects || []).some(x => x.id === id)) ? '<button class="subject-tool" id="sKnowledge" type="button">知识图谱</button>' : ''}
        ${(MNEMONICS_ENABLED && window.HY_MNEMONIC_INDEX && window.HY_MNEMONIC_INDEX[id]) ? '<button class="subject-tool" id="sMnemonics" type="button">口诀速记</button>' : ''}
      </div>
    </div>
    <div class="sh-ring-wrap"><div class="sh-ring">${ui.ring(st.progress, 72, {stroke:5})}</div><span>总进度</span></div>
  </div>
  ${studyGate}
  <div class="practice-switch">
    <div class="seg-ctrl" id="practiceMode" role="tablist" aria-label="刷题方式">
      <button data-mode="chapter" class="on" type="button">按章节</button>
      <button data-mode="type" type="button">按题型</button>
    </div>
    <p class="practice-order" id="practiceOrderHint">章节默认顺序：选择 → 判断 → 填空 → 大题</p>
  </div>
  <div class="section" id="chapterSection">
    <div class="section-head"><div><h2 class="section-title">章节练习</h2><span class="section-sub">共 ${s.chapters.length} 章 · 按科目顺序排列</span></div><span class="small muted">点章节开始，点“题型”只刷本章某类题</span></div>
    <div class="chapter-list">${chapters}</div>
  </div>
  <div class="section" id="typeSection" hidden>
    <div class="section-head"><div><h2 class="section-title">按题型练习</h2><span class="section-sub">全科题型分布 · 按章节顺序组卷</span></div><span class="small muted">适合专项突破</span></div>
    <div class="type-groups">${typeCards}</div>
  </div>`;

  root.querySelector('#sContinue').onclick = () => HY.app.startPractice({ mode:'subject', subjectId:id, title:'顺序练习 · ' + s.name });
  root.querySelector('#sHandbook').onclick = () => U.go('handbook/' + id);
  const sOnepager = root.querySelector('#sOnepager');
  if(sOnepager) sOnepager.onclick = () => U.go('onepager/' + id);
  const sKnowledge = root.querySelector('#sKnowledge');
  if(sKnowledge) sKnowledge.onclick = () => U.go('knowledge/' + id);
  const sMnemonics = root.querySelector('#sMnemonics');
  if(sMnemonics) sMnemonics.onclick = () => U.go('mnemonics/' + id);
  root.querySelector('#sRandom').onclick = () => HY.app.random(id, 20);
  root.querySelector('#sWrong').onclick = async () => {
    const ws = await HY.db.getAll('wrong');
    const ids = ws.filter(w=>w.subjectId===id).map(w=>w.qid);
    if(!ids.length){ ui.toast('本科还没有错题'); return; }
    HY.app.startPractice({ mode:'wrong', subjectId:id, qids:ids, title:'错题重做 · ' + s.name });
  };
  root.querySelector('#sExport').onclick = () => {
    if(HY.exporter && HY.exporter.open) HY.exporter.open(id);
    else ui.toast('导出组件未加载，请刷新后重试');
  };

  const chapterSection = root.querySelector('#chapterSection');
  const typeSection = root.querySelector('#typeSection');
  root.querySelectorAll('#practiceMode [data-mode]').forEach(btn => {
    btn.onclick = () => {
      const mode = btn.dataset.mode;
      root.querySelectorAll('#practiceMode [data-mode]').forEach(b => {
        b.classList.toggle('on', b === btn);
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      chapterSection.hidden = mode !== 'chapter';
      typeSection.hidden = mode !== 'type';
      const orderHint = root.querySelector('#practiceOrderHint');
      if(orderHint) orderHint.textContent = mode === 'type'
        ? '按题型：全科同题型组卷，按章节顺序排列'
        : '章节默认顺序：选择 → 判断 → 填空 → 大题';
    };
  });

  async function startType(type){
    const n = typeTotals[type] || 0;
    if(!n){ ui.toast('本科没有' + D.typeName(type)); return; }
    ui.loading(true, '正在按题型组卷…');
    try{
      const full = await D.loadSubject(id);
      const qids = full.chapters.flatMap(ch => ch.qids).filter(qid => {
        const q = full._map[qid];
        return q && q.t === type;
      });
      ui.loading(false);
      if(!qids.length){ ui.toast('该题型暂时没有题目'); return; }
      HY.app.startPractice({ mode:'type', subjectId:id, qids, title:D.typeName(type) + ' · ' + s.name });
    }catch(e){ ui.loading(false); ui.toast('组卷失败：' + e.message); }
  }
  root.querySelectorAll('#typeSection .type-card').forEach(card => {
    card.onclick = () => startType(card.dataset.type);
  });

  async function startChapterType(ch, type){
    const ct = chapterTypes[ch.id] || {};
    if(!(ct[type] || 0)){ ui.toast('本章没有' + D.typeName(type)); return; }
    try{
      const full = await D.loadSubjectMeta(id);
      const loaded = await D.loadChapter(id, ch.id);
      const qids = loaded.qids.filter(qid => {
        const q = full._map[qid];
        return q && q.t === type;
      });
      if(!qids.length){ ui.toast('本章该题型暂时没有题目'); return; }
      HY.app.startPractice({ mode:'chapter-type', subjectId:id, chapterId:ch.id, qids, title:D.typeName(type) + ' · ' + ch.name + ' · ' + s.name });
    }catch(e){ ui.toast('组卷失败：' + e.message); }
  }

  function openChapterTypeSheet(ch){
    const ct = chapterTypes[ch.id] || {};
    const list = TYPE_GROUPS.flatMap(g => g.types).filter(t => (ct[t] || 0) > 0);
    if(!list.length){ ui.toast('本章暂无题型统计'); return; }
    const buttons = list.map(t => `<button class="type-sheet-btn" data-type="${t}" type="button"><b>${U.esc(D.typeName(t))}</b><span>${U.fmtNum(ct[t] || 0)} 题</span></button>`).join('');
    const m = ui.modal({
      title: '按题型刷 · ' + ch.name,
      html: `<p class="small muted" style="margin-bottom:12px">本章共 ${ch.count} 题。选择一种题型，系统只组本章该题型。</p><div class="type-sheet-grid">${buttons}</div>`,
      actions: `<button class="btn btn-ghost" data-act="cancel" type="button">取消</button>`
    });
    m.el.querySelector('[data-act="cancel"]').onclick = () => m.close();
    m.el.querySelectorAll('.type-sheet-btn').forEach(btn => {
      btn.onclick = () => { m.close(); startChapterType(ch, btn.dataset.type); };
    });
  }

  root.querySelectorAll('[data-ch]').forEach(el => {
    el.onclick = (e) => {
      if(e.target.closest('[data-ch-type]')) return;
      const ch = s.chapters.find(c=>c.id===el.dataset.ch);
      if(!ch) return;
      HY.app.startPractice({ mode:'chapter', subjectId:id, chapterId:ch.id, title:ch.name + ' · ' + s.name });
    };
  });
  root.querySelectorAll('[data-ch-type]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const ch = s.chapters.find(c=>c.id===btn.dataset.chType);
      if(ch) openChapterTypeSheet(ch);
    };
  });
};

/* ============================================================
   口诀速记 · 精选索引 + 科目卡
   ============================================================ */
V.mnemonicsHome = function(root){
  if(!MNEMONICS_ENABLED){ U.go('library'); return; }
  const { idx, subjects, total } = mnemonicStats();
  if(!subjects.length){
    root.innerHTML = `<div class="page-head"><div class="page-kicker">MNEMONICS</div><h1 class="page-title">口诀速记</h1><p class="page-desc">精选口诀正在整理，先回题库继续刷题。</p></div>${ui.empty('还没有精选口诀', '数据整理完成后会自动出现在这里。', '返回题库', '#/library')}`;
    return;
  }
  const historyTotal = Number((window.HY_MNEMONIC_META || {}).historyTotal || 0);
  const keepRate = historyTotal ? Math.round(total / historyTotal * 100) : 0;
  const cats = D.categories().filter(cat => subjects.some(m => m.category === cat));
  const state = { q:'', cat:'all' };
  const subjectCard = m => {
    const d = idx[m.id] || {};
    const sample = (d.samples || [])[0] || {};
    const search = [m.name, m.category, sample.t, sample.m].filter(Boolean).join(' ');
    const sampleM = sample.m || '';
    const lead = sample.t && !sampleM.startsWith(sample.t) ? `<b>${U.esc(sample.t)}</b>：` : '';
    return `<a class="mn-subject-card" href="#/mnemonics/${U.escAttr(m.id)}" data-cat="${U.escAttr(m.category)}" data-search="${U.escAttr(search)}" aria-label="${U.escAttr(m.name + ' 口诀速记')}">
      <div class="mn-subject-top"><span class="mn-subject-cat">${U.esc(m.category)}</span><span class="mn-subject-count">${U.fmtNum(d.cards || 0)} 条</span></div>
      <h3>${U.esc(m.name)}</h3>
      <p class="mn-subject-sample">${sampleM ? lead + U.esc(sampleM) : '精选口诀，按章节整理。'}</p>
      <div class="mn-subject-foot"><span>${U.fmtNum(d.chapters || 0)} 章</span><span class="mn-subject-go">打开 ›</span></div>
    </a>`;
  };
  function paint(){
    const q = state.q.trim().toLowerCase();
    const list = subjects.filter(m => (state.cat === 'all' || m.category === state.cat) && (!q || [m.name, m.category, (idx[m.id] || {}).samples].map(x => Array.isArray(x) ? x.map(s => [s.t, s.m].join(' ')).join(' ') : String(x || '')).join(' ').toLowerCase().includes(q)));
    const groups = cats.filter(cat => list.some(m => m.category === cat)).map(cat => {
      const items = list.filter(m => m.category === cat);
      return `<div class="mn-cat-block" data-cat="${U.escAttr(cat)}"><div class="mn-cat-head"><h2>${U.esc(cat)}</h2><span>${items.length} 科 · ${items.reduce((n,m)=>n+Number((idx[m.id]||{}).cards||0),0)} 条</span></div><div class="mn-subject-grid">${items.map(subjectCard).join('')}</div></div>`;
    }).join('');
    root.querySelector('#mnGlobalList').innerHTML = groups || ui.empty('没有匹配的科目', '换个关键词，或把分类切回“全部”。');
    root.querySelector('#mnGlobalCount').textContent = `共 ${list.length} 科 · ${list.reduce((n,m)=>n+Number((idx[m.id]||{}).cards||0),0)} 条精选`;
  }
  root.innerHTML = `<div class="page-head">
    <div class="page-kicker">MNEMONICS</div>
    <h1 class="page-title">口诀速记</h1>
    <p class="page-desc">只留能背的钩子。按科目进入，每条口诀都能直接练关联题。</p>
  </div>
  <section class="mn-global-hero">
    <div class="mn-global-copy">
      <span class="mn-hero-label">SELECTED DECK</span>
      <h2>把一整页答案，压成一句能背的话</h2>
      <p>${historyTotal ? `从 ${U.fmtNum(historyTotal)} 条历史卡中筛出 ${U.fmtNum(total)} 条。` : ''}不抄答案、不堆选项，只保留真正能带走的关键词和对比。</p>
    </div>
    <div class="mn-global-stats"><span><b>${subjects.length}</b>科</span><span><b>${U.fmtNum(total)}</b>条</span><span><b>${keepRate}%</b>精选率</span></div>
  </section>
  <div class="mn-global-tools">
    <div class="mn-search mn-search-lg"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.6"/></svg><input class="input" id="mnGlobalSearch" placeholder="搜科目或口诀关键词，如：缓冲、牙周"></div>
    <span class="mn-global-count" id="mnGlobalCount"></span>
  </div>
  <div class="pill-row mn-global-pills" id="mnGlobalPills"><button class="pill active" data-cat="all" type="button">全部</button>${cats.map(c=>`<button class="pill" data-cat="${U.escAttr(c)}" type="button">${U.esc(c)}</button>`).join('')}</div>
  <div class="mn-global-list" id="mnGlobalList"></div>`;
  root.querySelector('#mnGlobalSearch').oninput = U.debounce(e => { state.q = e.target.value; paint(); }, 180);
  root.querySelectorAll('#mnGlobalPills .pill').forEach(el => {
    el.onclick = () => {
      state.cat = el.dataset.cat;
      root.querySelectorAll('#mnGlobalPills .pill').forEach(b => b.classList.toggle('active', b === el));
      paint();
    };
  });
  paint();
};

V.mnemonics = async function(root, id){
  if(!MNEMONICS_ENABLED){ U.go(id ? 'subject/' + id : 'library'); return; }
  if(!id){ V.mnemonicsHome(root); return; }
  ui.loading(true, '正在加载口诀…');
  let data;
  try{ data = await loadMnemonicData(id); }
  catch(e){
    ui.loading(false);
    root.innerHTML = `<div class="page-head">
      <div class="page-kicker">MNEMONICS</div>
      <h1 class="page-title">口诀速记</h1>
      <p class="page-desc">只保留短句记忆线索，不混入题目内容。</p>
    </div>${ui.empty('口诀加载失败', '请刷新页面重试；如果仍然失败，先返回题库继续刷题。', '返回题库', '#/library')}`;
    return;
  }
  ui.loading(false);
  const cards = Array.isArray(data.cards) ? data.cards : [];
  const chapters = (Array.isArray(data.chapters) && data.chapters.length)
    ? data.chapters
    : Array.from(new Set(cards.map(c=>c.chapter).filter(Boolean))).map(name=>({id:name,name,count:cards.filter(c=>c.chapter===name).length}));
  const state = { chapter:'all', q:'', shown:cards.length };
  function matches(card){
    if(state.chapter !== 'all' && card.chapterId !== state.chapter && card.chapter !== state.chapter) return false;
    if(!state.q) return true;
    const hay = [card.title, card.mnemonic, card.chapter].join(' ').toLowerCase();
    return hay.includes(state.q.toLowerCase());
  }
  function visible(){ return cards.filter(matches); }
  function cardHtml(card){
    const qids = (card.sourceQuestionIds || []).filter(Boolean);
    return `<article class="mn-card" id="mn-${U.escAttr(card.id)}" data-chapter="${U.escAttr(card.chapterId||'')}">
      <div class="mn-card-meta"><span>${U.esc(card.chapter || '')}</span>${card.priority === 'high' ? '<b>精选</b>' : ''}</div>
      <h3>${U.esc(card.title || '')}</h3>
      <div class="mn-mnemonic"><span class="mn-mark">口诀</span><p>${U.esc(card.mnemonic || '')}</p></div>
      <div class="mn-card-foot"><button class="mn-practice" data-qids="${U.escAttr(qids.join(','))}" ${qids.length?'':'disabled'}>练相关题 <span>→</span></button></div>
    </article>`;
  }
  function paint(){
    const list = visible();
    const shown = list.slice(0, state.shown);
    const countEl = root.querySelector('#mnCount');
    if(countEl) countEl.textContent = `共 ${cards.length} 条精选 · 当前 ${list.length} 条`;
    const result = root.querySelector('#mnResults');
    result.innerHTML = shown.length ? shown.map(cardHtml).join('') : ui.empty('没有匹配的口诀', '换个关键词，或把章节切回“全部”。');
    const more = root.querySelector('#mnMore');
    if(more){ more.hidden = list.length <= state.shown; more.textContent = `加载更多（还有 ${Math.max(0,list.length-state.shown)} 条）`; }
    result.querySelectorAll('.mn-practice').forEach(btn=>{
      btn.onclick = () => {
        const qids = (btn.dataset.qids || '').split(',').filter(Boolean);
        if(!qids.length) return;
        HY.app.startPractice({ mode:'mnemonic', subjectId:id, qids, title:'口诀关联 · ' + data.name });
      };
    });
  }
  root.innerHTML = `<div class="page-head">
    <div class="page-kicker">MNEMONICS · ${U.esc(data.id || id)}</div>
    <h1 class="page-title">${U.esc(data.name || '口诀速记')}</h1>
    <p class="page-desc">精选 ${cards.length} 条 · ${chapters.length} 个章节 · 只背钩子，再用关联题验证。</p>
  </div>
  <div class="mn-return"><a href="#/mnemonics">← 全部口诀</a><span>${U.esc(data.category || '')}</span></div>
  <section class="mn-hero">
    <div class="mn-hero-copy"><span class="mn-hero-label">SELECTED SHORTCUTS</span><h2>${cards.length} 条，先记钩子再做题</h2><p>删掉答案堆砌和截断句，只留下能复述的关键词、对比与顺序。</p></div>
    <div class="mn-stats"><span><b>${cards.length}</b>条精选</span><span><b>${chapters.length}</b>个章节</span></div>
  </section>
  <div class="mn-tools mn-tools-compact">
    <div class="mn-search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.6"/></svg><input class="input" id="mnSearch" placeholder="搜知识点或口诀" value="${U.escAttr(state.q)}"></div>
    <select class="input" id="mnChapter"><option value="all">全部章节</option>${chapters.map(ch=>`<option value="${U.escAttr(ch.id||ch.name)}">${U.esc(ch.name)}（${ch.count||0}）</option>`).join('')}</select>
    <button class="btn btn-soft btn-sm" id="mnRandom" type="button">随机一条</button>
  </div>
  <div class="mn-list-head"><span id="mnCount"></span><span class="small muted">按章节筛选</span></div>
  <main id="mnResults" class="mn-results"></main>
  <button class="hb-more" id="mnMore" type="button" hidden></button>`;
  root.querySelector('#mnSearch').oninput = U.debounce(e=>{ state.q = e.target.value.trim(); state.shown = cards.length; paint(); }, 180);
  root.querySelector('#mnChapter').onchange = e=>{ state.chapter = e.target.value; state.shown = cards.length; paint(); };
  root.querySelector('#mnMore').onclick = () => { state.shown += 8; paint(); };
  root.querySelector('#mnRandom').onclick = () => {
    let list = visible();
    if(!list.length){ state.chapter='all'; state.q=''; root.querySelector('#mnSearch').value=''; root.querySelector('#mnChapter').value='all'; paint(); list = visible(); }
    if(!list.length) return;
    const pick = list[Math.floor(Math.random()*list.length)];
    if(state.shown < list.indexOf(pick)+1) state.shown = list.indexOf(pick)+1;
    paint();
    const el = document.getElementById('mn-' + pick.id);
    if(el){ el.classList.add('is-hit'); el.scrollIntoView({behavior:'smooth',block:'center'}); setTimeout(()=>el.classList.remove('is-hit'), 1200); }
  };
  paint();
};

/* ============================================================
   练习入口
   ============================================================ */
V.practice = async function(root){
  const [sessions, wrongs, favs] = await Promise.all([
    HY.sessions.all(), HY.db.getAll('wrong'), HY.db.getAll('fav')
  ]);
  const metas = (D.manifest||{}).subjects || [];
  const last = HY.app.defaultSubject(HY.settings.get('lastSubject'));
  const smap = {}; metas.forEach(m=>smap[m.id]=m);
  const recent = sessions.sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)).slice(0,8);
  const activeSeq = await HY.quiz.findSequential(last, false);
  const seqPos = activeSeq ? Math.min((Number(activeSeq.index)||0) + 1, activeSeq.qids.length) : 0;
  const mnStats = mnemonicStats();
  const mnEntry = (MNEMONICS_ENABLED && mnStats.subjects.length)
    ? `<a class="mn-entry" href="#/mnemonics">
    <span class="mn-entry-ic">${QIC.book}</span>
    <span class="mn-entry-main"><b>口诀速记</b><span>${mnStats.subjects.length} 科 · ${U.fmtNum(mnStats.total)} 条精选钩子，按科目直接背</span></span>
    <span class="action-link">查看</span>
  </a>`
    : '';

  root.innerHTML = `<div class="page-head">
    <div class="page-kicker">PRACTICE</div>
    <h1 class="page-title">练习</h1>
    <p class="page-desc">选择一种模式开始。所有模式共用同一套答题记录，错题会自动收录。</p>
  </div>

  <div class="quick-grid quick-grid-3" style="margin-bottom:20px">
    <button class="quick-item" id="pStart">${QIC.play}<b>${activeSeq?'继续顺序练习':'顺序练习'}</b><span>${U.esc((smap[last]||{}).name||'')}${activeSeq?` · 第 ${seqPos}/${U.fmtNum((smap[last]||{}).count || activeSeq.qids.length)} 题`:''}</span></button>
    <button class="quick-item" id="pDaily">${QIC.sun}<b>每日一练</b><span>20 题 · 错题优先</span></button>
    <button class="quick-item" id="pExam">${QIC.clock}<b>模拟考试</b><span>计时 · 交卷评分</span></button>
    <a class="quick-item" href="#/wrong">${QIC.x}<b>错题重做</b><span>${wrongs.length} 题</span></a>
    <button class="quick-item" id="pRandom">${QIC.shuffle}<b>随机 20 题</b><span>${U.esc((smap[last]||{}).name||'')}</span></button>
    <button class="quick-item" id="pFav">${QIC.star}<b>收藏重做</b><span>${favs.length} 题</span></button>
  </div>

  ${mnEntry}

  <div class="section">
    <div class="section-head"><h2 class="section-title">最近的练习</h2></div>
    ${recent.length ? `<div class="list">${recent.map(s=>{
      const done = Object.keys(s.answers||{}).filter(k=>s.answers[k].submitted).length;
      return `<div class="q-row" data-resume="${s.id}">
        <div class="qr-main"><div class="qr-stem" style="font-weight:500">${U.esc(s.title)}</div>
          <div class="qr-meta"><span class="tag ${s.finished?'tag-success':'tag-primary'}">${s.finished?'已完成':'进行中'}</span>
            <span>${U.esc(s.subjectName)}</span><span>${done}/${s.qids.length} 题</span>
            <span>${new Date(s.updatedAt||s.startedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</span></div></div>
        <span class="qr-state ${s.finished?'ok':'mid'}">${s.finished?'✓':'›'}</span>
      </div>`;
    }).join('')}</div>` : ui.empty('还没有练习记录', '先从「题库」选一科，或点上方「每日一练」。', '去题库', '#/library')}
  </div>`;

  root.querySelector('#pStart').onclick = () => HY.app.startPractice({ mode:'subject', subjectId:last, title:'顺序练习 · ' + ((smap[last]||{}).name||'') });
  root.querySelector('#pDaily').onclick = () => HY.app.daily();
  root.querySelector('#pExam').onclick = () => HY.app.exam();
  root.querySelector('#pRandom').onclick = () => HY.app.random(last, 20);
  root.querySelector('#pFav').onclick = () => U.go('fav');
  root.querySelectorAll('[data-resume]').forEach(el=>el.onclick=()=>U.go('practice/'+el.dataset.resume));
};

/* ============================================================
   路由与启动
   ============================================================ */
function cleanupPractice(){
  document.body.classList.remove('practice-mode');
  if(HY.quiz && HY.quiz.stopTick) HY.quiz.stopTick();
  HY.quiz.s = null;
  if(HY.ui && HY.ui.closeSheet) HY.ui.closeSheet();
}

function updateNav(name){
  const side = name === 'handbook' ? 'handbooks'
    : (name === 'subject' || name === 'search' || name === 'mnemonics' || name === 'study' || name === 'onepager' || name === 'onepagers' || name === 'knowledge' || name === 'knowledges' ? 'library'
      : name === 'about' || name === 'manual' ? 'me' : name);
  document.querySelectorAll('.nav-item').forEach(el=>{
    const on = el.dataset.route === side;
    el.classList.toggle('active', on);
    if(on) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  const tab = ({subject:'library', study:'library', mnemonics:'library', onepager:'library', onepagers:'library', knowledge:'library', knowledges:'library', search:'library', fav:'me', stats:'me', about:'me', manual:'me', handbook:'library', handbooks:'library', exams:'home'})[name] || name;
  document.querySelectorAll('.tab-item').forEach(el=>{
    const on = el.dataset.route === tab;
    el.classList.toggle('active', on);
    if(on) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}

/* 应用内返回：优先沿真实浏览历史回退；直接打开子页面时回退到最近的上一级。 */
const navStack = [];
let lastRoute = null;
let lastIndex = (history.state && Number.isInteger(history.state.idx)) ? history.state.idx : 0;
let skipStackPush = false;

function fallbackRoute(path){
  const [name, id] = path.split('/');
  switch(name){
    case 'handbook': return 'handbooks';
    case 'onepager': return 'onepagers';
    case 'onepagers': return 'library';
    case 'knowledge': return 'knowledges';
    case 'knowledges': return 'library';
    case 'study': return id ? 'subject/' + id : 'library';
    case 'subject': return 'library';
    case 'mnemonics': return id ? 'subject/' + id : 'library';
    case 'practice': return 'home';
    case 'exams':
    case 'handbooks':
    case 'english':
    case 'library':
    case 'search':
    case 'wrong':
    case 'fav':
    case 'stats':
    case 'me':
    case 'about':
    case 'manual': return 'home';
    default: return 'home';
  }
}

/* ---------------- 全屏：站内沉浸，不调用视频式系统全屏 ---------------- */
function isFullscreen(){
  return document.documentElement.classList.contains('fs-active');
}
function syncFullscreen(){
  const on = isFullscreen();
  document.querySelectorAll('[data-fullscreen-toggle]').forEach(btn => {
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    const label = on ? '退出全屏' : '进入全屏';
    btn.setAttribute('aria-label', label);
    btn.title = label;
  });
  document.documentElement.classList.toggle('fs-active', on);
  document.body.classList.toggle('fs-mode', on);
  const hud = document.getElementById('fsHud');
  if(hud) hud.setAttribute('aria-hidden', on ? 'false' : 'true');
  const back = document.getElementById('fsBack');
  if(back) back.hidden = !on || (U.parseHash() === 'home' && !document.body.classList.contains('practice-mode'));
}
function toggleFullscreen(){
  const on = !isFullscreen();
  document.documentElement.classList.toggle('fs-active', on);
  document.body.classList.toggle('fs-mode', on);
  if(on){
    const sidebar = document.getElementById('sidebar');
    if(sidebar) sidebar.classList.remove('open');
    const mask = document.querySelector('.sidebar-mask');
    if(mask) mask.remove();
    ui.toast('已进入全屏，再点右上角按钮退出');
  }else{
    ui.toast('已退出全屏');
  }
  syncFullscreen();
}
function fullscreenBack(){
  if(document.body.classList.contains('practice-mode')){
    const pBack = document.getElementById('pBack');
    if(pBack){ pBack.click(); return; }
  }
  appBack();
}
HY.fullscreen = { toggle: toggleFullscreen, sync: syncFullscreen, back: fullscreenBack, active: isFullscreen };
document.addEventListener('click', e => {
  const btn = e.target && e.target.closest && e.target.closest('[data-fullscreen-toggle]');
  if(!btn) return;
  e.preventDefault();
  toggleFullscreen();
});
const fsBackBtn = document.getElementById('fsBack');
if(fsBackBtn) fsBackBtn.onclick = fullscreenBack;
const fsFontBtn = document.getElementById('fsFont');
if(fsFontBtn) fsFontBtn.onclick = () => openFontSheet();
const fsSheetBtn = document.getElementById('fsSheet');
if(fsSheetBtn) fsSheetBtn.onclick = () => { if(HY.quiz && HY.quiz.s && HY.quiz.openSheet) HY.quiz.openSheet(); };
window.addEventListener('pageshow', syncFullscreen);

function updateBackButton(path){
  const btn = document.getElementById('btnBack');
  const header = document.getElementById('appHeader');
  const isHome = path === 'home';
  if(btn){
    btn.hidden = isHome;
    btn.dataset.fallback = fallbackRoute(path);
  }
  if(header) header.classList.toggle('has-back', !isHome);
}

function appBack(){
  const path = U.parseHash();
  if(navStack.length){
    history.back();
    return;
  }
  const fallback = fallbackRoute(path);
  if(fallback && fallback !== path){
    // 直接打开子页面时回到上一级，不把当前子页面再压入返回栈。
    skipStackPush = true;
    U.go(fallback);
  }
}
HY.app.back = appBack;

async function route(){
  const path = U.parseHash();
  const stateIdx = (history.state && Number.isInteger(history.state.idx)) ? history.state.idx : null;
  const pathChanged = !!lastRoute && lastRoute !== path;
  const isBack = stateIdx !== null && stateIdx < lastIndex;
  if(pathChanged){
    if(isBack){
      if(navStack.length) navStack.pop();
    }else if(skipStackPush){
      skipStackPush = false;
    }else{
      navStack.push(lastRoute);
      if(navStack.length > 40) navStack.shift();
    }
  }
  if(!pathChanged) skipStackPush = false;
  // 用 history.state.idx 区分浏览器前进/后退；hash 新增条目可能继承旧 state，需要主动递增。
  if(stateIdx === null){
    lastIndex = Math.max(lastIndex + 1, 1);
  }else if(stateIdx < lastIndex || stateIdx > lastIndex){
    lastIndex = stateIdx;
  }else if(pathChanged){
    lastIndex = stateIdx + 1;
  }
  lastRoute = path;
  try{ history.replaceState(Object.assign({}, history.state || {}, {idx:lastIndex}), ''); }catch(e){}
  updateBackButton(path);
  syncFullscreen();
  const parts = path.split('/');
  const name = parts[0] || 'home';
  const root = document.getElementById('view');
  if(name === 'practice' && parts[1]){
    updateNav('practice');
    await HY.quiz.open(parts[1]);
    return;
  }
  cleanupPractice();
  updateNav(name);
  try{
    switch(name){
      case 'library': await V.library(root); break;
      case 'exams': await V.exams(root); break;
      case 'handbooks': await V.handbooks(root); break;
      case 'english': await V.english(root); break;
      case 'handbook': await V.handbook(root, parts[1]); break;
      case 'onepagers': await V.onepagers(root); break;
      case 'onepager': await V.onepager(root, parts[1]); break;
      case 'knowledge': await (parts[1] ? V.knowledge(root, parts[1]) : V.knowledges(root)); break;
      case 'knowledges': await V.knowledges(root); break;
      case 'subject': await V.subject(root, parts[1]); break;
      case 'study': await V.study(root, parts[1]); break;
      case 'mnemonics': await V.mnemonics(root, parts[1]); break;
      case 'practice': await V.practice(root); break;
      case 'wrong': await V.wrong(root); break;
      case 'fav': await V.fav(root); break;
      case 'stats': await V.stats(root); break;
      case 'me': await V.me(root); break;
      case 'about': await V.about(root); break;
      case 'manual': await V.manual(root); break;
      case 'search': await V.search(root); break;
      default: await V.home(root); break;
    }
    if(HY.math) HY.math.renderIn(root);
  }catch(e){
    console.error(e);
    root.innerHTML = `<div class="empty"><h3>页面加载出错</h3><p>${U.esc(e.message||'未知错误')}</p><button class="btn btn-primary" onclick="location.reload()">刷新重试</button></div>`;
  }
  U.scrollTop();
}

/* ---------------- 全局阅读字号 ---------------- */
function fontLevel(size){
  if(size <= 14) return '小';
  if(size <= 17) return '标准';
  if(size <= 21) return '大';
  if(size <= 24) return '特大';
  return '超大';
}
function openFontSheet(){
  const size = HY.settings.fontPx();
  const isEnglish = (location.hash || '').indexOf('#/english') === 0;
  ui.openSheet(`<div class="sheet-head font-sheet-head"><h3>${isEnglish ? '英语阅读字号' : '阅读字号'}</h3><button class="icon-btn" id="fontClose" aria-label="关闭">✕</button></div>
    <div class="font-sheet-body">
      <div class="font-readout"><strong id="fontValue">${size}</strong><span class="font-unit">px</span><span class="font-level" id="fontLevel">${fontLevel(size)}</span></div>
      <div class="font-range-wrap">
        <input type="range" class="font-range" id="fontRange" min="14" max="28" step="1" value="${size}" aria-label="阅读字号" aria-valuetext="${size} 像素">
      </div>
      <div class="font-preview"><span>${isEnglish ? '英语预览' : '题干预览'}</span><p>${isEnglish ? '<span style="font-family:var(--eng-serif);font-size:1.35em;font-weight:600;letter-spacing:-.02em;">vocabulary</span><br>词汇；用语 · 单词、音标、释义和词表同步缩放' : '医学题干的字号会随滑块变化，选项自动换行，解析同步放大。'}</p></div>
      <p class="font-sheet-note">设置自动保存在本机，返回后全站生效。</p>
      <button class="btn btn-ghost btn-block" id="fontReset">恢复默认字号</button>
    </div>`);
  const range = document.getElementById('fontRange');
  const value = document.getElementById('fontValue');
  const level = document.getElementById('fontLevel');
  const close = document.getElementById('fontClose');
  const reset = document.getElementById('fontReset');
  if(!range) return;
  const paint = () => {
    const v = +range.value;
    const pct = ((v - 14) / 14 * 100) + '%';
    range.style.setProperty('--pct', pct);
    range.setAttribute('aria-valuetext', v + ' 像素');
    if(value) value.textContent = v;
    if(level) level.textContent = fontLevel(v);
  };
  range.addEventListener('input', () => {
    HY.settings.setFont(+range.value);
    paint();
  });
  if(close) close.onclick = () => ui.closeSheet();
  if(reset) reset.onclick = () => {
    range.value = 20;
    HY.settings.setFont(20);
    paint();
    ui.toast('已恢复默认字号');
  };
  paint();
}
HY.openFontSheet = openFontSheet;

/* momo 寄语：首次进入首页出现一次，之后可从「我的」随时重读。 */
function showMomoLetter(force){
  if(document.querySelector('#modalRoot .modal-mask') || document.getElementById('sheetDrawer')) return false;
  const disc = document.getElementById('disclaimer');
  if(disc && !disc.hidden) return false;
  if(!force && HY.settings.get('momoSeen')) return false;
  const route = (location.hash.replace(/^#\//, '').split('?')[0].split('/')[0] || 'home');
  if(!force && route !== 'home') return false;
  if(document.body.classList.contains('no-scroll')) return false;

  HY.settings.set('momoSeen', true);
  const m = ui.modal({
    html: `<div class="momo-paper">
      <div class="momo-top">
        <div class="momo-avatar"><img src="assets/images/momo-avatar.png" alt="momo 的头像" width="76" height="76" decoding="async"></div>
        <div class="momo-head-copy">
          <span class="momo-kicker">A LETTER FROM MOMO</span>
          <h2 id="momo-title">momo 寄语</h2>
          <p class="momo-sub">一个普通医学生的来信</p>
          <span class="momo-free">题库免费 · 不设付费墙</span>
        </div>
        <button class="momo-close" id="momoClose" type="button" aria-label="关闭 momo 寄语">×</button>
      </div>
      <div class="momo-scroll-wrap">
      <div class="momo-scroll">
        <div class="momo-letter">
          <p>嗨，我是 momo，这个站的创建者，一个还在读书的普通大学生。和你们一样，我也会在深夜背了又忘，也会为一套资料的价格犹豫很久。</p>
          <p>叫“momo”，一半是想匿名，安安静静做点事；一半是因为它简单、好记，能少一点传播的门槛。说不想被更多人看见是假的，但我更希望被记住的，是这个免费的小站，不是我。</p>
          <p>做这个站，不是因为我有多厉害，只是我知道医学生有多累：书很厚，课很满，考试很近，资料还要到处找、反复买。我想，能不能把自己能整理的都整理好，放在一个不用付费、不用注册、打开就能用的地方。哪怕只帮你省下几十块钱、几个小时的找资料时间，也值得。</p>
          <p>现在不收钱，以后也不会把题库关进付费墙。别的赚钱方式我还没想好，也可能就一直免费下去。<strong>不是不缺钱，是觉得有些事不该等有钱了才做。</strong></p>
          <p>资料能帮你少走弯路，但不能替你走路。它不该是收藏夹里的安全感，而应该是你看懂、记住、用出来的东西。真正值钱的，从来是你把它学进脑子、变成手上的本事。</p>
          <p>后面我会继续修题、补解析、把手册做得更好。只要还有人用，我就继续维护。</p>
          <p>AI 时代，很多原来看起来很难的事，普通人也能一点点做出来。你查不到的、买不起的、没人帮你整理的，都可能被一群人慢慢补齐。这个小站就是一次尝试。愿你在这里少一点焦虑，多一点把握；也愿你有天走得更远，回头时，愿意把伞递给下一个人。</p>
          <div class="momo-quote">别怕慢，别怕笨，别怕现在不够好。你已经在路上了。</div>
        </div>
        <div class="momo-sign"><b>—— momo</b><span>湖医刷题 Pro · 题库免费</span></div>
      </div>
      <div class="momo-scroll-fade" aria-hidden="true"></div>
      </div>
      <div class="momo-actions">
        <button class="btn btn-primary" id="momoGo" type="button">收下，去刷题</button>
        <button class="momo-later" id="momoLater" type="button">先留在首页</button>
      </div>
    </div>`
  });
  const modal = m.el.querySelector('.modal');
  if(modal){
    modal.classList.add('momo-modal');
    modal.setAttribute('aria-labelledby','momo-title');
  }
  const close = () => m.close();
  const closeBtn = m.el.querySelector('#momoClose');
  const later = m.el.querySelector('#momoLater');
  const go = m.el.querySelector('#momoGo');
  if(closeBtn) closeBtn.onclick = close;
  if(later) later.onclick = close;
  if(go) go.onclick = () => { close(); U.go('library'); };
  return true;
}
HY.app.showMomoLetter = showMomoLetter;

async function updateSideProgress(){
  try{
    const n = await HY.db.count('progress');
    const total = D.totalCount();
    const pct = total ? n/total*100 : 0;
    const pctEl = document.getElementById('sideProgressPct');
    const barEl = document.getElementById('sideProgressBar');
    if(pctEl) pctEl.textContent = Math.round(pct) + '%';
    if(barEl) barEl.style.width = pct + '%';
  }catch(e){}
}

async function init(){
  try{ D.init(); }catch(e){ console.error(e); }
  HY.settings.apply();
  syncFullscreen();
  // 旧记录迁移必须串行，并等完成后再渲染首个页面：repairOrphans 与章节迁移
  // 若同时读写同一记录，旧快照会把刚迁好的章节号覆盖回旧章节。
  const migrateReady = (async () => {
    try{ if(HY.db && HY.db.repairOrphans) await HY.db.repairOrphans(); }
    catch(e){ console.warn('orphan repair',e); }
    try{ if(HY.progress && HY.progress.migrateOldChapters) await HY.progress.migrateOldChapters(); }
    catch(e){ console.warn('progress migrate',e); }
  })();

  // 免责声明只在首次打开网页出现；接受后永久不再出现。
  const firstVisit = !HY.settings.get('disclaimer');
  if(firstVisit){
    const d = document.getElementById('disclaimer');
    const agree = document.getElementById('disc-agree');
    const enter = document.getElementById('disc-enter');
    if(d){
      d.hidden = false;
      document.body.classList.add('no-scroll');
      agree.onchange = () => { enter.disabled = !agree.checked; };
      enter.onclick = () => {
        HY.settings.set('disclaimer', true);
        d.hidden = true;
        document.body.classList.remove('no-scroll');
      };
    }
  }

  // 侧栏
  const sidebar = document.getElementById('sidebar');
  const mask = document.getElementById('sidebarMask');
  const btnMenu = document.getElementById('btnMenu');
  if(btnMenu) btnMenu.onclick = () => { sidebar.classList.add('open'); mask.hidden = false; };
  if(mask) mask.onclick = () => { sidebar.classList.remove('open'); mask.hidden = true; };
  sidebar.querySelectorAll('.nav-item').forEach(el => el.addEventListener('click', () => {
    sidebar.classList.remove('open'); mask.hidden = true;
  }));

  // 全局字号
  const btnFont = document.getElementById('btnFont');
  if(btnFont) btnFont.onclick = openFontSheet;

  // 主题
  const btnTheme = document.getElementById('btnTheme');
  if(btnTheme) btnTheme.onclick = () => {
    // 顶栏按钮按当前实际主题切换，避免“跟随系统且系统为浅色”时第一次点击没有视觉变化。
    // 仍可在「我的-设置」里选择跟随系统。
    const dark = document.documentElement.dataset.theme === 'dark';
    const next = dark ? 'light' : 'dark';
    HY.settings.set('theme', next);
    ui.toast({light:'浅色模式',dark:'深色模式'}[next]);
  };

  // 搜索
  const goSearch = () => U.go('search');
  const bs = document.getElementById('btnSearch'); if(bs) bs.onclick = goSearch;
  const bst = document.getElementById('btnSearchTop'); if(bst) bst.onclick = goSearch;

  // 键盘
  document.addEventListener('keydown', e => {
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'){ e.preventDefault(); U.go('search'); }
    if(HY.quiz && HY.quiz.s) HY.quiz.onKey(e);
  });

  // 路由
  window.addEventListener('hashchange', route);
  const backBtn = document.getElementById('btnBack');
  if(backBtn) backBtn.onclick = (e) => { e.preventDefault(); appBack(); };
  await migrateReady;
  route();
  updateSideProgress();
  setInterval(()=>{ if(!document.hidden) updateSideProgress(); }, 12000);

  // 横竖屏切换：练习页重绘
  let rotTimer = null;
  window.addEventListener('orientationchange', () => {
    clearTimeout(rotTimer);
    rotTimer = setTimeout(() => {
      if(HY.quiz && HY.quiz.s && !HY.quiz.finished){
        const idx = HY.quiz.index;
        HY.quiz.renderQuestion();
      }
    }, 320);
  });
}

if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

window.addEventListener('beforeinstallprompt', function(e){
  e.preventDefault();
  window._deferredPrompt = e;
});

})();
