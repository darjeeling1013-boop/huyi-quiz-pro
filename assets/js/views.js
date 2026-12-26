/* ============================================================
   views.js · 错题本 / 统计 / 我的 / 关于 / 搜索 / 公告
   ============================================================ */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const U = HY.util, ui = HY.ui, D = HY.data;
const V = HY.views = HY.views || {};

/* 撤销记录保留到下一次移除或撤销，切到统计/题库再返回仍可恢复。 */
let undoWrong = null;
let undoFav = null;

/* ---------- 公共 ---------- */
function subjectMap(){
  const m = {};
  (HY.data.manifest ? HY.data.manifest.subjects : []).forEach(s => m[s.id] = s);
  return m;
}
/* 错题/收藏只需要展示记录对应的题目，不能因为一条记录把整科题目都拉下来。
   优先按 chapterId 加载单章；旧记录缺章节时用 progress 的 chapterId 兜底，
   只有确实找不到章节的记录才回退整科。 */
async function loadRecordQuestions(records, subjectOf, chapterOf, qidOf, progressMap){
  const groups = new Map();
  (records || []).forEach(rec => {
    const sid = subjectOf(rec);
    if(!sid) return;
    let group = groups.get(sid);
    if(!group){ group = { chapters:new Set(), full:false }; groups.set(sid, group); }
    const progress = progressMap && progressMap[qidOf(rec)];
    const cid = chapterOf(rec) || (progress && progress.chapterId) || '';
    if(cid) group.chapters.add(cid); else group.full = true;
  });

  const loaded = {};
  const queue = Array.from(groups.entries());
  async function worker(){
    while(queue.length){
      const [sid, group] = queue.shift();
      if(group.full){
        try{ loaded[sid] = await D.loadSubject(sid); }catch(e){}
        continue;
      }
      try{
        const meta = await D.loadSubjectMeta(sid);
        const chapters = Array.from(group.chapters);
        const results = await Promise.all(chapters.map(cid =>
          D.loadChapter(sid, cid).then(() => true).catch(() => false)
        ));
        if(results.every(Boolean)) loaded[sid] = meta;
        else loaded[sid] = await D.loadSubject(sid).catch(() => meta);
      }catch(e){
        loaded[sid] = await D.loadSubject(sid).catch(() => null);
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(6, queue.length)}, worker));
  return loaded;
}
function qRow(q, subjectId, subjectName, extra, metaExtra, hl){
  const stateText = (extra || '') + (metaExtra || '');
  let stem = U.esc(q.s || '');
  const needle = String(hl || '').trim();
  if(needle){
    const safeNeedle = U.esc(needle).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    stem = stem.replace(new RegExp(safeNeedle, 'gi'), m => `<mark class="qr-hit">${m}</mark>`);
  }
  return `<div class="q-row" data-qid="${q.i}" data-sub="${subjectId}" data-chapter="${q.ch||''}">
    <div class="qr-main">
      <div class="qr-stem clamp2">${stem}</div>
      <div class="qr-meta">
        <span class="tag tag-primary">${D.typeShort(q.t)}</span>
        <span>${U.esc(subjectName || '')}</span>
        ${metaExtra || ''}
      </div>
    </div>
    ${extra ? `<div class="qr-actions">${extra}</div>` : ''}
    <span class="qr-state ${stateText.indexOf('错')>=0 ? 'bad' : 'mid'}">›</span>
  </div>`;
}

/* ============================================================
   错题本
   ============================================================ */
V.wrong = async function(root){
  let wrongs = await HY.db.getAll('wrong');
  const sidOf = w => (w.subjectId && D.subjectMeta(w.subjectId)) ? w.subjectId : (D.subjectOfQid(w.qid) || '');
  const qidOf = w => D.resolveQid(w.qid);
  wrongs.forEach(w => { const sid = sidOf(w); if(sid && sid !== w.subjectId) w.subjectId = sid; });
  const smap = subjectMap();
  let subIds = Array.from(new Set(wrongs.map(w => sidOf(w)).filter(Boolean)));
  let pmap = null;
  if(wrongs.some(w => !w.chapterId)){
    pmap = D.progressMap(await HY.db.getAll('progress'));
  }
  const loaded = await loadRecordQuestions(wrongs, sidOf, w => w.chapterId, qidOf, pmap);
  wrongs.forEach(w => {
    if(w.chapterId) return;
    const sid = sidOf(w);
    const q = loaded[sid] && loaded[sid]._map[qidOf(w)];
    if(q && q.ch){ w.chapterId = q.ch; HY.db.put('wrong', w).catch(()=>{}); }
  });

  const state = { subject:'all', sort:'recent', keyword:'' };
  function chapterCount(){
    const set = new Set();
    wrongs.forEach(w => {
      const sid = sidOf(w);
      const q = loaded[sid] && loaded[sid]._map[qidOf(w)];
      const cid = w.chapterId || (q && q.ch) || '';
      if(cid) set.add(sid + ':' + cid);
    });
    return set.size;
  }

  function filtered(){
    return wrongs.filter(w => {
      const sid = sidOf(w);
      if(state.subject !== 'all' && sid !== state.subject) return false;
      if(state.keyword){
        const s = loaded[sid];
        const q = s && s._map[qidOf(w)];
        if(!q) return false;
        const hay = (q.s + ' ' + (q.an||'')).toLowerCase();
        if(hay.indexOf(state.keyword.toLowerCase()) < 0) return false;
      }
      return true;
    }).sort((a,b)=>{
      if(state.sort === 'recent') return (b.lastWrongAt||0) - (a.lastWrongAt||0);
      if(state.sort === 'count') return (b.wrongCount||0) - (a.wrongCount||0);
      return 0;
    });
  }

  function render(){
    const list = filtered();
    const totalWrong = wrongs.length;
    const today = U.todayStr();
    const todayWrong = wrongs.filter(w => U.dateStr(new Date(w.firstWrongAt || w.lastWrongAt || 0)) === today).length;
    let rows = '';
    list.slice(0, 120).forEach(w => {
      const sid = sidOf(w);
      const s = loaded[sid];
      const q = s && s._map[qidOf(w)];
      if(!q){
        rows += `<div class="q-row q-row-missing" data-sub="${U.escAttr(sid)}" data-chapter="">
          <div class="qr-main">
            <div class="qr-stem clamp2">题目已从题库移除</div>
            <div class="qr-meta"><span class="tag tag-primary">失效</span><span>${U.esc((smap[sid]||{}).name||'')}</span><span>题号 ${U.esc(w.qid)}</span></div>
          </div>
          <div class="qr-actions"><button class="btn btn-ghost btn-sm" type="button" data-remove-wrong="${U.escAttr(w.qid)}">移除</button></div>
          <span class="qr-state bad">›</span>
        </div>`;
        return;
      }
      rows += qRow(q, sid, (smap[sid]||{}).name, `
        <button class="btn btn-ghost btn-sm" type="button" data-remove-wrong="${w.qid}">移除</button>`, `
        <span class="tag tag-danger">错 ${w.wrongCount||0} 次</span>`);
    });
    root.innerHTML = `<div class="page-head">
      <div class="page-kicker">WRONG BOOK</div>
      <h1 class="page-title">错题本</h1>
      <p class="page-desc">答错自动收录；按科目、错误次数和最近错误复盘。</p>
    </div>
    <div class="stat-cards">
      <div class="stat-card"><div class="k">错题总数</div><div class="v">${U.fmtNum(totalWrong)}</div><div class="sub">待消化</div></div>
      <div class="stat-card"><div class="k">今日新增</div><div class="v" style="color:var(--danger)">${todayWrong}</div><div class="sub">及时复盘</div></div>
      <div class="stat-card"><div class="k">涉及章节</div><div class="v">${chapterCount()}</div><div class="sub">错题所在章节</div></div>
      <div class="stat-card"><div class="k">覆盖科目</div><div class="v">${subIds.length}</div><div class="sub">按科目清理</div></div>
    </div>
    ${undoWrong ? `<div class="batch-bar" id="wrongUndo" style="position:static;margin:0 0 14px">
      <span class="small muted" style="flex:1">已移除 1 道错题，可撤销恢复。</span>
      <button class="btn btn-soft btn-sm" type="button" id="wUndo">撤销移除</button>
    </div>` : ''}
    <div class="filter-bar">
      <select class="input" id="wSubject" style="width:auto;min-width:130px">
        <option value="all">全部科目</option>
        ${subIds.map(id=>`<option value="${id}" ${state.subject===id?'selected':''}>${U.esc((smap[id]||{}).name||id)}</option>`).join('')}
      </select>
      <select class="input" id="wSort" style="width:auto">
        <option value="recent" ${state.sort==='recent'?'selected':''}>最近错误</option>
        <option value="count" ${state.sort==='count'?'selected':''}>错误次数</option>
      </select>
      <div class="search-box" style="min-width:180px"><input class="input" id="wKey" placeholder="搜索题干 / 解析" value="${U.escAttr(state.keyword)}"></div>
    </div>
    ${list.length ? `<div class="list" id="wrongList">${rows}</div>
      ${list.length>120?`<p class="small muted" style="margin-top:10px">仅显示前 120 条，共 ${list.length} 条。请用筛选缩小范围。</p>`:''}
      <div class="batch-bar">
        <span class="small muted" style="flex:1">共 ${list.length} 条错题</span>
        <button class="btn btn-ghost btn-sm" id="wExport">导出错题</button>
        <button class="btn btn-primary btn-sm" id="wRedo">重做全部</button>
      </div>` : ui.empty('还没有错题', '去刷题吧，答错的题会自动出现在这里。', '去题库', '#/library')}`;

    const sSel = root.querySelector('#wSubject'), sortSel = root.querySelector('#wSort'), key = root.querySelector('#wKey');
    sSel.onchange = () => { state.subject = sSel.value; render(); };
    sortSel.onchange = () => { state.sort = sortSel.value; render(); };
    key.oninput = U.debounce(() => {
      state.keyword = key.value.trim();
      render();
      const nk = root.querySelector('#wKey');
      if(nk){ nk.focus(); const end = nk.value.length; try{ nk.setSelectionRange(end, end); }catch(e){} }
    }, 300);

    root.querySelectorAll('[data-qid]').forEach(el => el.onclick = () => {
      HY.app.startPractice({ mode:'wrong', subjectId:el.dataset.sub, qids:[el.dataset.qid], title:'错题单题' });
    });
    root.querySelectorAll('[data-remove-wrong]').forEach(btn => {
      btn.onclick = async e => {
        e.preventDefault();
        e.stopPropagation();
        const qid = btn.dataset.removeWrong;
        const rec = await HY.db.get('wrong', qid);
        if(!rec) return;
        await HY.wrongbook.remove(qid);
        undoWrong = rec;
        wrongs = await HY.db.getAll('wrong');
        subIds = Array.from(new Set(wrongs.map(w => sidOf(w)).filter(Boolean)));
        if(state.subject !== 'all' && !subIds.includes(state.subject)) state.subject = 'all';
        render();
        ui.toast('已移除错题，可撤销恢复');
      };
    });
    const undo = root.querySelector('#wUndo');
    if(undo) undo.onclick = async () => {
      if(!undoWrong) return;
      await HY.db.put('wrong', undoWrong);
      undoWrong = null;
      // 返回错题本时可能尚未加载被恢复题目的科目数据，重新打开本页确保列表行可见。
      await V.wrong(root);
      ui.toast('错题已恢复');
    };
    const exp = root.querySelector('#wExport');
    if(exp) exp.onclick = async () => {
      const out = [];
      filtered().forEach(w => {
        const sid = sidOf(w); const s = loaded[sid]; const q = s && s._map[qidOf(w)];
        if(!q) return;
        const ans = q.at || (Array.isArray(q.a) ? q.a.join('、') : String(q.a || ''));
        out.push(`【${(smap[sid]||{}).name||''}】${q.s}\n` + (q.o||[]).map(o=>Array.isArray(o) ? o[0]+'. '+o[1] : String(o)).join('\n') + `\n答案：${ans}\n解析：${(q.an||'').replace(/\n/g,' ')}\n错误次数：${w.wrongCount||0}\n`);
      });
      const blob = new Blob([out.join('\n\n')], { type:'text/plain;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '错题本-' + U.todayStr() + '.txt'; a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
    };
    const redo = root.querySelector('#wRedo');
    if(redo) redo.onclick = () => {
      const raw = filtered();
      const list = raw.filter(w => { const sid = sidOf(w); const s = loaded[sid]; return !!(s && s._map[qidOf(w)]); });
      if(!list.length){ ui.toast('当前筛选没有错题'); return; }
      const subjects = Array.from(new Set(list.map(w=>sidOf(w)).filter(Boolean)));
      const subjectId = state.subject !== 'all' ? state.subject : (subjects.length === 1 ? subjects[0] : '');
      if(!subjectId){ ui.toast('错题跨多个科目，请先选择科目再重做'); return; }
      const qids = list.filter(w=>sidOf(w)===subjectId).map(qidOf);
      HY.app.startPractice({ mode:'wrong', subjectId, qids, title:'错题重做 · ' + ((smap[subjectId]||{}).name || '') });
    };
  }
  render();
};

/* ============================================================
   统计
   ============================================================ */
V.stats = async function(root){
  const [progress, daily, wrongs, favs] = await Promise.all([
    HY.db.getAll('progress'), HY.db.getAll('daily'), HY.db.getAll('wrong'), HY.db.getAll('fav')
  ]);
  const pmap = D.progressMap(progress);
  const totalQ = D.totalCount();
  const done = progress.length;
  const ok = progress.filter(p=>p.status==='ok').length;
  const bad = progress.filter(p=>p.status==='bad').length;
  const pending = progress.filter(p=>p.status && p.status!=='ok' && p.status!=='bad').length;
  const graded = ok + bad;
  const rate = graded ? ok/graded : 0;
  const totalTime = U.sum(progress, p=>p.durationMs||0);
  const today = daily.find(d => d.date === U.todayStr()) || { answered:0, correct:0, durationMs:0 };
  const todayGraded = U.dailyGraded(today);
  // 旧备份可能缺少 correct/answered 字段：先归一化为数字，缺少正确数时不要把未知值当作 0%。
  const todayAnswered = Number(today.answered) || 0;
  const todayCorrectKnown = today.correct != null && Number.isFinite(Number(today.correct));
  const todayCorrect = Number(today.correct) || 0;
  const todayPending = Number(today.pending) || 0;
  const days = Number(HY.settings.get('statsDays') || 7) || 7;
  const recent = [];
  for(let i=days-1;i>=0;i--){
    const d = new Date(); d.setDate(d.getDate()-i);
    const key = U.dateStr(d);
    const rec = daily.find(x=>x.date===key) || { answered:0, correct:0 };
    // 旧备份的每日记录可能缺少 answered/correct：图表值统一归一化，避免 SVG 出现 NaN。
    recent.push({ label: `${d.getMonth()+1}/${d.getDate()}`, value: Number(rec.answered) || 0, correct: Number(rec.correct) || 0 });
  }
  const dayMap = {};
  daily.forEach(d => dayMap[d.date] = d);

  // 科目正确率
  const smap = subjectMap();
  const bySub = {};
  progress.forEach(p => {
    const s = bySub[p.subjectId] = bySub[p.subjectId] || { done:0, ok:0, graded:0, total:0 };
    s.done++; s.ok += p.status==='ok'?1:0;
    if(p.status==='ok'||p.status==='bad') s.graded++;
    if(!s.total){ s.total = (smap[p.subjectId]||{}).count || 0; }
  });
  const subItems = Object.keys(bySub).map(id => ({
    label: (smap[id]||{}).name || id,
    href: '#/subject/' + id,
    pct: bySub[id].graded ? bySub[id].ok/bySub[id].graded : 0,
    graded: !!bySub[id].graded,
    done: bySub[id].done, total: bySub[id].total
  })).sort((a,b)=>b.done-a.done).slice(0,12);

  const wrongSid = w => (w.subjectId && D.subjectMeta(w.subjectId)) ? w.subjectId : (D.subjectOfQid(w.qid) || '');
  const wrongBySub = {};
  wrongs.forEach(w => {
    const sid = wrongSid(w);
    if(!sid) return;
    wrongBySub[sid] = (wrongBySub[sid]||0)+1;
  });
  const wrongItems = Object.keys(wrongBySub).map(id=>({ label:(smap[id]||{}).name||id, pct: wrongBySub[id]/Math.max(1,wrongs.length) })).sort((a,b)=>b.pct-a.pct).slice(0,8);

  let streak = 0;
  for(let i=0;i<400;i++){
    const d = new Date(); d.setDate(d.getDate()-i);
    const key = U.dateStr(d);
    if(dayMap[key] && dayMap[key].answered > 0) streak++;
    else if(i > 0) break;
  }

  root.innerHTML = `<div class="page-head">
    <div class="page-kicker">LEARNING ANALYTICS</div>
    <h1 class="page-title">学习统计</h1>
    <p class="page-desc">正确率 = 答对次数 / 已判分次数；待自评题单独统计。</p>
  </div>
  <div class="stat-cards">
    <div class="stat-card"><div class="k">累计做题</div><div class="v">${U.fmtNum(done)}<small>/ ${U.fmtNum(totalQ)}</small></div><div class="sub">覆盖 ${(done/totalQ*100).toFixed(1)}% 题库</div></div>
    <div class="stat-card"><div class="k">正确率</div><div class="v">${graded ? (rate*100).toFixed(1)+'<small>%</small>' : '<small>—</small>'}</div><div class="sub">${ok} 对 / ${bad} 错${pending ? ' · ' + pending + ' 待自评' : ''}</div></div>
    <div class="stat-card"><div class="k">学习时长</div><div class="v">${U.fmtTime(totalTime)}</div><div class="sub">累计作答时间</div></div>
    <div class="stat-card"><div class="k">连续打卡</div><div class="v">${streak}<small>天</small></div><div class="sub">今日 ${todayAnswered} 题</div></div>
  </div>

  <div class="chart-card">
    <div class="chart-head"><h3>近 ${days} 天做题量</h3><div class="seg">
      ${[7,14,30].map(n=>`<button class="${days===n?'on':''}" data-days="${n}">${n}天</button>`).join('')}
    </div></div>
    ${ui.lineChart(recent, { width:680, height:190 })}
  </div>

  <div class="chart-card">
    <div class="chart-head"><h3>科目正确率（作答量 Top 12）</h3><span class="small muted">点击可进入科目</span></div>
    ${ui.hBars(subItems, { labelW:120 })}
  </div>

  <div class="chart-card">
    <div class="chart-head"><h3>打卡热力图</h3><span class="small muted">近 26 周</span></div>
    ${ui.heatmap(dayMap, 26)}
  </div>

  <div class="chart-card">
    <div class="chart-head"><h3>错题科目分布</h3><span class="small muted">共 ${wrongs.length} 题</span></div>
    ${ui.hBars(wrongItems, { labelW:120 })}
  </div>

  <div class="chart-card">
    <div class="chart-head"><h3>学习概览</h3></div>
    <div class="stat-cards stat-cards-3" style="margin-bottom:0">
      <div class="stat-card" style="border:0;background:var(--surface-2)"><div class="k">错题总数</div><div class="v">${wrongs.length}</div><div class="sub">待复盘</div></div>
      <div class="stat-card" style="border:0;background:var(--surface-2)"><div class="k">收藏</div><div class="v">${favs.length}</div><div class="sub">重点题</div></div>
      <div class="stat-card" style="border:0;background:var(--surface-2)"><div class="k">今日正确率</div><div class="v">${todayGraded && todayCorrectKnown ? Math.round(todayCorrect/todayGraded*100)+'%' : '—'}</div><div class="sub">${todayAnswered} 题${todayPending ? ' · ' + todayPending + ' 待自评' : ''}</div></div>
    </div>
  </div>`;

  root.querySelectorAll('[data-days]').forEach(el => el.onclick = () => { HY.settings.set('statsDays', +el.dataset.days); V.stats(root); });
};

/* ============================================================
   我的
   ============================================================ */
V.me = async function(root){
  const [progress, wrongs, favs] = await Promise.all([
    HY.db.getAll('progress'), HY.db.getAll('wrong'), HY.db.getAll('fav')
  ]);
  const done = progress.length;
  const ok = progress.filter(p=>p.status==='ok').length;
  const graded = progress.filter(p=>p.status==='ok'||p.status==='bad').length;
  const rate = graded?ok/graded:0;
  const s = HY.settings.all();
  try{ localStorage.removeItem('hy_reports'); }catch(e){}

  function seg(key, opts){
    return `<div class="seg-ctrl" data-key="${key}">${opts.map(o=>{
      const on = String(s[key])===String(o[0]);
      return `<button data-v="${o[0]}" class="${on?'on':''}" aria-pressed="${on}">${o[1]}</button>`;
    }).join('')}</div>`;
  }
  const SW_LABELS = { highContrast:'高对比', autoNext:'答对自动下一题', showTimer:'显示计时', sound:'答题音效' };
  function sw(key){
    return `<button class="switch ${s[key]?'on':''}" data-sw="${key}" role="switch" aria-checked="${!!s[key]}" aria-label="${SW_LABELS[key]||key}"></button>`;
  }

  root.innerHTML = `<div class="page-head">
    <div class="page-kicker">PROFILE & SETTINGS</div>
    <h1 class="page-title">我的</h1>
  </div>
  <div class="me-hero">
    <div class="me-avatar">我</div>
    <div class="grow">
      <h1>湖医刷题学习者</h1>
      <p>数据仅保存在本机 · 无需登录 · 离线可用</p>
      <div class="me-badge">
        <span class="tag tag-primary">已做 ${U.fmtNum(done)} 题</span>
        <span class="tag">正确率 ${(rate*100).toFixed(1)}%</span>
        <span class="tag">错题 ${wrongs.length}</span>
      </div>
    </div>
  </div>

  <div class="setting-group">
    <h3>学习数据</h3>
    <a class="setting-row setting-link" href="#/stats"><div class="sr-main"><b>学习统计</b><span>正确率、热力图与科目分布</span></div><span class="action-link">查看</span></a>
    <a class="setting-row setting-link" href="#/fav"><div class="sr-main"><b>收藏夹</b><span>重点题与待复习题</span></div><span class="action-link">查看</span></a>
    <a class="setting-row setting-link" href="#/wrong"><div class="sr-main"><b>错题本</b><span>按科目和错误次数整理</span></div><span class="action-link">查看</span></a>
    <a class="setting-row setting-link" href="#/exams"><div class="sr-main"><b>考试日程</b><span>按专业和班级查看未来考试与考场</span></div><span class="action-link">查看</span></a>
    <a class="setting-row setting-link" href="#/handbooks"><div class="sr-main"><b>背诵手册</b><span>分科知识点与连续阅读</span></div><span class="action-link">查看</span></a>
  </div>

  <div class="setting-group">
    <h3>学习目标</h3>
    <div class="setting-row"><div class="sr-main"><b>考试日期</b><span>首页倒计时与每日任务会参考该日期</span></div>
      <input class="input" type="date" id="examDate" value="${U.escAttr(s.examDate||'')}" style="width:auto">
    </div>
    <div class="setting-row is-control"><div class="sr-main"><b>每日目标</b><span>每日一练与打卡目标题量</span></div>
      ${seg('dailyGoal', [[20,'20题'],[30,'30题'],[50,'50题'],[80,'80题']])}
    </div>
  </div>

  <div class="setting-group">
    <h3>显示与阅读</h3>
    <div class="setting-row is-control"><div class="sr-main"><b>主题</b><span>跟随系统或固定深浅色</span></div>
      ${seg('theme', [['auto','跟随系统'],['light','浅色'],['dark','深色']])}
    </div>
    <div class="setting-row is-action"><div class="sr-main"><b>字号</b><span>滑动调节，题干与解析全站生效</span></div>
      <button class="action-link" id="btnFontSetting" type="button">滑动调节</button>
    </div>
    <div class="setting-row is-control"><div class="sr-main"><b>高对比</b><span>增强文字与边框对比度</span></div>
      ${sw('highContrast')}
    </div>
  </div>

  <div class="setting-group">
    <h3>答题偏好</h3>
    <div class="setting-row is-control"><div class="sr-main"><b>判分方式</b><span>即时判分为点选即出结果；提交判分为统一提交</span></div>
      ${seg('judgeMode', [['immediate','即时判分'],['submit','提交判分']])}
    </div>
    <div class="setting-row is-control"><div class="sr-main"><b>答对自动下一题</b><span>答错仍停留查看解析</span></div>
      ${sw('autoNext')}
    </div>
    <div class="setting-row is-control"><div class="sr-main"><b>显示计时</b><span>练习页顶部显示本次用时</span></div>
      ${sw('showTimer')}
    </div>
    <div class="setting-row is-control"><div class="sr-main"><b>答题音效</b><span>答对/答错的柔和提示音</span></div>
      ${sw('sound')}
    </div>
  </div>

  <div class="setting-group">
    <h3>云同步</h3>
    <div class="setting-row" style="display:block">
      <div class="sr-main"><b>GitHub 同步令牌</b><span>只保存在本机浏览器；手机和电脑填同一个令牌即可自动同步进度、错题、收藏等</span></div>
      <input class="input" id="cloudToken" type="password" placeholder="ghp_..." autocomplete="off" spellcheck="false" style="width:100%;margin-top:10px">
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn btn-primary" id="cloudSave" type="button">保存并立即同步</button>
        <button class="btn btn-ghost" id="cloudNow" type="button">立即同步</button>
        <button class="btn btn-ghost" id="cloudOff" type="button">关闭</button>
      </div>
      <p class="small muted" id="cloudStatus" style="margin-top:10px;line-height:1.7"></p>
      <details style="margin-top:10px">
        <summary class="small" style="cursor:pointer;color:var(--primary)">怎么获取 GitHub 令牌？点这里</summary>
        <ol class="small muted" style="padding-left:18px;line-height:1.9;margin-top:6px">
          <li>注册/登录 GitHub 后打开：<a href="https://github.com/settings/tokens/new?scopes=gist&description=HuYiQuiz" target="_blank" rel="noopener" style="color:var(--primary);text-decoration:underline">github.com/settings/tokens/new?scopes=gist</a></li>
          <li>Expiration 选 No expiration（永不过期）；确认只勾选了 <b>gist</b>；点 Generate token。</li>
          <li>复制 ghp_ 开头的那串字符，粘贴到上面的输入框 → 保存并立即同步。</li>
          <li>手机和电脑填同一个令牌；数据存在你自己的私密 Gist（huyi-quiz-sync.json）里，别人看不到。</li>
        </ol>
      </details>
    </div>
  </div>

  <div class="setting-group">
    <h3>数据管理</h3>
    <div class="setting-row is-action"><div class="sr-main"><b>导出备份</b><span>导出进度、错题、收藏、笔记、标记、会话、考试与统计为 JSON</span></div>
      <button class="action-link" id="btnExport" type="button">导出</button>
    </div>
    <div class="setting-row is-action"><div class="sr-main"><b>导入备份</b><span>支持合并或覆盖；建议导入前先导出当前备份</span></div>
      <button class="action-link" id="btnImport" type="button">选择文件</button>
      <input type="file" id="fileImport" accept=".json,application/json" hidden>
    </div>
    <div class="setting-row is-action"><div class="sr-main"><b>清除学习数据</b><span>清空全部学习数据（含进度、错题、收藏、笔记、标记、会话、考试与统计），不可恢复</span></div>
      <button class="action-link is-danger" id="btnReset" type="button">清空</button>
    </div>
  </div>

  <div class="setting-group">
    <h3>关于</h3>
    <div class="setting-row momo-setting" id="momoLetterRow">
      <div class="momo-setting-avatar" aria-hidden="true"><img src="assets/images/momo-avatar.png" alt=""></div>
      <div class="momo-setting-copy"><b>momo 寄语</b><span>一个普通医学生的来信 · 为什么这个站免费</span></div>
      <button class="action-link" id="btnMomoLetter" type="button">阅读</button>
    </div>
    <div class="setting-row is-action" id="installRow" hidden><div class="sr-main"><b>安装到桌面</b><span>像 App 一样全屏打开，离线可用</span></div>
      <button class="action-link" id="btnInstall" type="button">安装</button>
    </div>
    <a class="setting-row setting-link" href="#/manual"><div class="sr-main"><b>使用说明</b><span>微信 / QQ 打开、二维码、五入口与常见问题</span></div><span class="action-link">查看</span></a>
    <a class="setting-row setting-link" href="#/about"><div class="sr-main"><b>免责声明</b><span>来源、AI 生成、版权与使用说明</span></div><span class="action-link">查看</span></a>
  </div>`;

  // 安装到桌面
  const installRow = root.querySelector('#installRow');
  if(installRow && window._deferredPrompt){
    installRow.hidden = false;
    root.querySelector('#btnInstall').onclick = async () => {
      const ev = window._deferredPrompt;
      ev.prompt();
      try{ await ev.userChoice; }catch(e){}
      window._deferredPrompt = null;
      installRow.hidden = true;
    };
  }

  // 字号面板
  const fontSetting = root.querySelector('#btnFontSetting');
  if(fontSetting) fontSetting.onclick = () => HY.openFontSheet();

  // momo 寄语
  const momoBtn = root.querySelector('#btnMomoLetter');
  if(momoBtn && HY.app.showMomoLetter) momoBtn.onclick = () => HY.app.showMomoLetter(true);

  // 设置事件
  root.querySelectorAll('.seg-ctrl [data-v]').forEach(el => {
    el.onclick = () => {
      const key = el.parentElement.dataset.key;
      let v = el.dataset.v;
      if(key === 'dailyGoal') v = +v;
      HY.settings.set(key, v);
      root.querySelectorAll(`.seg-ctrl[data-key="${key}"] button`).forEach(b=>{
        b.classList.toggle('on', b===el);
        b.setAttribute('aria-pressed', b===el ? 'true' : 'false');
      });
      if(key === 'theme') ui.toast('主题已切换');
      if(key === 'font') ui.toast('字号已调整');
    };
  });
  root.querySelectorAll('[data-sw]').forEach(el => {
    el.onclick = () => {
      const key = el.dataset.sw;
      const v = !HY.settings.get(key);
      HY.settings.set(key, v);
      el.classList.toggle('on', v);
      el.setAttribute('aria-checked', v);
    };
  });
  const ed = root.querySelector('#examDate');
  if(ed) ed.onchange = () => { HY.settings.set('examDate', ed.value); ui.toast('考试日期已保存'); };

  // 云同步
  if(HY.cloud){
    const cInput = root.querySelector('#cloudToken');
    const cStatus = root.querySelector('#cloudStatus');
    const cSave = root.querySelector('#cloudSave');
    const cNow = root.querySelector('#cloudNow');
    const cOff = root.querySelector('#cloudOff');
    const paintCloud = () => {
      if(cStatus) cStatus.textContent = HY.cloud.status();
      if(cInput && document.activeElement !== cInput) cInput.value = HY.cloud.token();
    };
    paintCloud();
    const onCloudStatus = () => {
      if(!cStatus || !document.body.contains(cStatus)){ window.removeEventListener('hy-cloud-status', onCloudStatus); return; }
      paintCloud();
    };
    window.addEventListener('hy-cloud-status', onCloudStatus);
    if(cSave) cSave.onclick = async () => {
      cSave.disabled = true;
      try{
        const ok = await HY.cloud.setToken(cInput.value);
        ui.toast(ok ? '云同步已开启' : '保存失败，请查看下方状态');
      }finally{ cSave.disabled = false; paintCloud(); }
    };
    if(cNow) cNow.onclick = () => { HY.cloud.syncNow(); ui.toast('正在同步…'); paintCloud(); };
    if(cOff) cOff.onclick = () => { HY.cloud.disable(); paintCloud(); ui.toast('已关闭云同步'); };
  }

  // 导出
  root.querySelector('#btnExport').onclick = async () => {
    ui.loading(true, '正在打包…');
    try{
      const payload = await HY.db.exportAll();
      const blob = new Blob([JSON.stringify(payload, null, 1)], { type:'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '湖医刷题备份-' + U.todayStr() + '.json';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
      ui.toast('备份已导出');
    }catch(e){ ui.toast('导出失败：' + e.message); }
    ui.loading(false);
  };
  // 导入
  const file = root.querySelector('#fileImport');
  root.querySelector('#btnImport').onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0]; if(!f) return;
    try{
      const text = await f.text();
      let payload;
      try{ payload = JSON.parse(text); }
      catch(e){ throw new Error('文件不是有效的 JSON 备份'); }
      const backupVersionNumber = HY.db.validateBackup(payload);
      const backupVersion = backupVersionNumber == null ? '旧版' : ('v' + backupVersionNumber);
      const backupDate = (() => {
        const d = new Date(payload.exportedAt);
        return Number.isNaN(d.getTime()) ? '日期未知' : U.dateStr(d);
      })();
      const mode = await new Promise(resolve => {
        let done = false;
        const m = ui.modal({
          title: '导入备份',
          html: `<p class="muted" style="font-size:13px;line-height:1.8">将导入备份（日期 ${U.esc(backupDate)}，格式 ${U.esc(backupVersion)}）。合并导入保留现有记录，同题以备份覆盖；覆盖导入会先清空当前全部学习数据。</p>`,
          actions: `<button class="btn btn-ghost" data-act="cancel" type="button">取消</button>
            <button class="btn btn-primary" data-act="merge" type="button">合并导入</button>
            <button class="btn btn-danger" data-act="replace" type="button">覆盖导入</button>`
        });
        const finish = value => { if(done) return; done = true; m.close(); resolve(value); };
        m.el.querySelector('[data-act="cancel"]').onclick = () => finish(null);
        m.el.querySelector('[data-act="merge"]').onclick = () => finish('merge');
        m.el.querySelector('[data-act="replace"]').onclick = () => finish('replace');
        m.el.addEventListener('click', e => { if(e.target === m.el) finish(null); });
      });
      if(!mode) return;
      ui.loading(true, '正在导入…');
      await HY.db.importAll(payload, mode);
      ui.loading(false);
      ui.toast('导入完成'); setTimeout(()=>location.reload(), 900);
    }catch(e){ ui.loading(false); ui.toast('导入失败：' + e.message); }
    finally{ file.value = ''; }
  };
  // 重置
  root.querySelector('#btnReset').onclick = async () => {
    const ok = await ui.confirm('清空学习数据', '将删除全部学习数据，包括进度、错题、收藏、笔记、标记、答题会话、考试记录与统计。此操作不可恢复，建议先导出备份。', '确认清空', true);
    if(!ok) return;
    const ok2 = await ui.confirm('再次确认', '真的要清空吗？清空后无法恢复。', '确认清空', true);
    if(!ok2) return;
    ui.loading(true, '正在清空…');
    await HY.db.clearAll();
    ui.loading(false);
    ui.toast('已清空'); setTimeout(()=>location.reload(), 800);
  };
};

/* ============================================================
   简易使用说明
   ============================================================ */
V.manual = function(root){
  root.innerHTML = `<div class="page-head">
    <div class="page-kicker">QUICK GUIDE</div>
    <h1 class="page-title">使用说明</h1>
    <p class="page-desc">第一次使用先看这里：怎样在微信 / QQ 打开、怎样保存入口二维码，以及五个入口和练习设置。</p>
  </div>

  <section class="guide-hero">
    <div class="guide-hero-head"><span class="guide-label">打开方式</span><h2>链接前面必须加 https://</h2></div>
    <p class="guide-lead">在微信、QQ 里发送或打开时，请写成 <code class="guide-code">https://v9d3hb.kicp.fun</code>。只写域名，部分聊天窗口会把它当作普通文字，最后只能在手机浏览器里手动打开。</p>

    <div class="guide-link">
      <span>主入口</span>
      <a href="https://v9d3hb.kicp.fun" target="_blank" rel="noopener">https://v9d3hb.kicp.fun</a>
      <button class="action-link" id="copyGuideLink" type="button">复制</button>
    </div>

    <div class="guide-qr">
      <img src="assets/icons/main-entry-qr.png?v=1.6.197" alt="主入口二维码" width="142" height="142">
      <div class="guide-qr-copy">
        <b>长按二维码保存到相册</b>
        <p>微信内打开通常比 QQ 更稳定；QQ 若提示受限，复制完整链接到微信或手机浏览器。</p>
        <a class="action-link" href="assets/icons/main-entry-qr.png?v=1.6.197" download="湖医刷题Pro-主入口二维码.png">保存二维码图片</a>
      </div>
    </div>
  </section>

  <div class="guide-grid">
    <div class="guide-card">
      <span class="guide-no">01</span>
      <h3>首页</h3>
      <p>每日一练、随机 20 题、模拟考试、边做边学和背诵手册入口都在这里。momo 寄语可在「我的」里随时阅读；首页不再自动弹出启动提示或加群提示，学习交流群号显示在每道题的解析底部。</p>
    </div>
    <div class="guide-card">
      <span class="guide-no">02</span>
      <h3>题库与科目</h3>
      <p>题库按 ${(window.HY_MANIFEST && window.HY_MANIFEST.subjects ? window.HY_MANIFEST.subjects.length : 0)} 科分类，可筛选、搜索科目；点科目卡片进入章节，章节会显示题量与进度，点「继续练习」接着上次做。</p>
    </div>
    <div class="guide-card">
      <span class="guide-no">03</span>
      <h3>练习与答题卡</h3>
      <p>点 A–E 选项后按设置即时判分或统一提交；提交后显示正确答案和解析，解析可展开收起。答题卡可看已答/未答并跳题，右上角可退出或交卷。</p>
    </div>
    <div class="guide-card">
      <span class="guide-no">04</span>
      <h3>背诵手册</h3>
      <p>52 科手册按章节整理知识卡，卡片可展开；关联题可直接跳回练习。支持字号缩放、夜间模式和横屏阅读。</p>
    </div>
    <div class="guide-card">
      <span class="guide-no">05</span>
      <h3>搜索、错题与收藏</h3>
      <p>搜索支持题干、选项和解析；错题本按科目与错误次数整理，可重新练习；收藏夹用于考前只看重点题。</p>
    </div>
    <div class="guide-card">
      <span class="guide-no">06</span>
      <h3>阅读设置与数据</h3>
      <p>右上角 Aa 调字号，月亮按钮切夜间，横屏会自动适配。学习记录只保存在本机，换设备前在「我的-数据管理」导出备份。</p>
    </div>
  </div>

  <div class="guide-faq">
    <h2>常见问题</h2>
    <div class="guide-faq-row"><b>微信 / QQ 里点链接打不开？</b><span>确认链接是 <code class="guide-code">https://v9d3hb.kicp.fun</code>，不要漏掉 <code class="guide-code">https://</code>；也可以长按上方二维码保存后扫码。</span></div>
    <div class="guide-faq-row"><b>页面还是旧版本？</b><span>下拉刷新，或打开强制刷新页；更新期间出现短暂卡顿属于正常现象。</span></div>
    <div class="guide-faq-row"><b>换手机后记录还在吗？</b><span>不在。记录只在本机浏览器，请先在旧设备导出 JSON，再到新设备导入。</span></div>
    <div class="guide-faq-row"><b>二维码在哪里保存？</b><span>长按本页二维码，或在弹窗中长按保存；保存后从相册扫码即可进入主入口。</span></div>
  </div>

  <div class="guide-faq guide-disc">
    <h2>免责声明</h2>
    <p class="guide-disc-lead">本站为非官方学习工具，题目、答案与解析可能有错误，不构成医疗建议；完整条款共 10 条。</p>
    <details class="guide-disc-details">
      <summary>免责声明全文（10 条）</summary>
      <ol>
        <li><b>内容来源与整理方式</b>：题库、答案、解析与背诵手册内容，来源于网络公开资源、公开教材、习题资料、课堂笔记及学习反馈，并经整理、去重、排版和部分改写。本站不是官方题库，也不代表任何医学院校、医院、考试机构或教材出版社。</li>
        <li><b>AI 参与及核验限制</b>：部分题目、答案、解析、知识卡和解析文字由 AI 辅助生成、改写、校对或整理；虽经自动化校验和抽样复核，但无法保证逐题均由医学专家审定，可能存在事实错误、逻辑偏差、术语不统一、答案与解析不一致、图片识别错误或版本差异。发现错误可通过站点维护者公布的方式反馈，本站会按低风险原则修正，但不承诺即时处理或逐条回复。</li>
        <li><b>仅供个人学习参考</b>：本站内容用于医学课程复习、题目练习和知识点自测，不构成医疗建议、诊断依据、处方、治疗方案、用药指导、检验解读或任何形式的专业意见，也不承诺覆盖全部考点、押题命中或与考试原题一致。每日一练、随机练习、模拟考试、正确率与统计结果仅作练习反馈，不代表真实考试成绩或临床能力。</li>
        <li><b>答案与解析可能存在差异</b>：同一题目在不同教材、指南、版本或授课教师口径下可能存在答案差异；题目答案与解析也可能过时、截断、错位或存在争议。使用时应以最新版教材、权威指南、执业考试大纲及带教老师意见为准；对存疑题目应先核对原始资料，不应把本站答案作为唯一依据。</li>
        <li><b>严禁用于临床决策</b>：严禁将本站任何内容用于临床诊疗、处方、手术、麻醉、护理操作、急救、用药、检验结果解释或其他医疗行为；不得依据本站内容对真实患者作出诊断或治疗决定。临床问题应由具备资质的医务人员结合患者具体情况处理。</li>
        <li><b>禁止商业利用与侵权用途</b>：未经权利人书面许可，不得将本站内容用于商业售卖、付费题库、培训招生、出版、二次分发、批量爬取、镜像站、自动化采集、模型训练或其他侵犯著作权、商标权及数据库权利的用途；不得删除或伪造版权标识、来源说明。</li>
        <li><b>版权归属与侵权处理</b>：题库、教材、图片、商标及其他内容的版权归原权利人所有。本站仅出于学习交流目的整理公开资料，如与其他作品存在雷同，不代表本站拥有版权或认可其全部观点。权利人认为内容侵犯其合法权益的，请联系站点维护者并提供权属证明、具体题目编号或页面位置，本站将依法核实并删除、替换或断开相关链接。</li>
        <li><b>数据与隐私</b>：本站无账号体系，不收集姓名、手机号、身份证号等身份信息，不上传做题记录，不进行广告追踪或埋点分析。学习进度、错题、收藏、设置与背诵记录仅保存在当前设备的浏览器本地存储中；清除浏览器数据、卸载应用、更换设备或系统清理可能导致记录丢失，请定期使用「我的-数据管理」导出备份。你主动导出或分享的文件由你自行保管并承担相应风险。</li>
        <li><b>服务可用性与第三方内容</b>：本站为个人学习工具，可能因设备、浏览器、网络、服务器、域名、缓存或第三方服务原因出现中断、加载失败、版本延迟、数据不同步或内容缺失；本站不承诺服务永久可用、无错误或不中断。若页面包含第三方链接或服务，其内容、可用性与隐私政策由第三方负责，本站不承担由此产生的责任。</li>
        <li><b>责任限制与条款更新</b>：在法律法规允许的范围内，因使用或依赖本站内容、服务中断、数据丢失或第三方链接产生的直接或间接损失，由使用者自行承担；因故意或重大过失造成的损害，按法律规定处理。本站可因内容更新、合规要求或功能调整修改本声明，更新后的文本在页面公布后生效；你继续使用本站即视为接受更新后的声明。如不同意，请停止使用并清除本地数据。</li>
      </ol>
    </details>
    <a class="action-link" href="#/about">查看免责声明</a>
  </div>

  <p class="small muted" style="text-align:center;padding:12px 0 30px">湖医刷题 Pro · 仅供学习参考 · 不构成医疗建议 · 微信 / QQ 打开请认准 https://v9d3hb.kicp.fun</p>`;

  const copy = root.querySelector('#copyGuideLink');
  if(copy) copy.onclick = async () => {
    try{
      await navigator.clipboard.writeText('https://v9d3hb.kicp.fun');
      ui.toast('主入口链接已复制');
    }catch(e){
      ui.toast('请长按正确链接复制');
    }
  };
};

/* ============================================================
   关于 / 免责声明
   ============================================================ */
V.about = async function(root){
  const ql = window.HY_QUALITY_INDEX;
  const pct = (a, b) => b ? Math.round(a / b * 1000) / 10 + '%' : '—';
  const qualityBlock = ql ? `<div class="about-block quality-block">
    <div class="quality-head"><div><h3>内容质控</h3><p>可复核的结构指标，不代表逐题医学审定；争议题只标注，不硬改答案。</p></div><span class="quality-chip">AUTO CHECK</span></div>
    <div class="quality-grid">
      <div class="quality-stat"><b>${U.fmtNum(ql.metrics.answerOk)} / ${U.fmtNum(ql.total)}</b><span>答案字段完整</span></div>
      <div class="quality-stat"><b>${pct(ql.metrics.structured, ql.total)}</b><span>结构化解析</span></div>
      <div class="quality-stat"><b>${pct(ql.metrics.withKl, ql.total)}</b><span>带知识串联</span></div>
      <div class="quality-stat"><b>${U.fmtNum(ql.metrics.disputed)}</b><span>口径争议题</span></div>
    </div>
    <div class="quality-note">结构校验 0 error / 0 warning；${U.fmtNum(ql.metrics.template)} 题仍是简析，已保留原答案，不用模板话术强行扩写。${U.fmtNum(ql.metrics.auditFlags)} 项排版/截断标记已记录，其中高置信度项已批量规整。</div>
    <div class="quality-disputes">${Object.entries(ql.disputes || {}).map(([qid, d]) => `<button class="quality-dispute-row" type="button" data-dispute-qid="${U.escAttr(qid)}"><span class="qd-inline">${U.esc(d.title || '口径差异')}</span><b>${U.esc(qid)}</b><span>${U.esc(d.reason || '')}</span><i>查看原题 ›</i></button>`).join('')}</div>
  </div>` : '';
  root.innerHTML = `<div class="page-head">
    <div class="page-kicker">ABOUT</div>
    <h1 class="page-title">关于湖医刷题 Pro</h1>
    <p class="page-desc">离线优先、三端适配的医学题库刷题工具。无账号、无上传、无商业弹窗；题库、背诵手册与学习数据直接可用。</p>
  </div>
  ${qualityBlock}

  <div class="about-block">
    <h3>免责声明</h3>
    <div class="disc-full">
      <h4>请务必阅读</h4>
      <ol style="padding-left:18px;list-style:decimal;color:var(--text-2);line-height:1.9">
        <li><b>内容来源与整理方式</b>：题库、答案、解析与背诵手册内容，来源于网络公开资源、公开教材、习题资料、课堂笔记及学习反馈，并经整理、去重、排版和部分改写。本站不是官方题库，也不代表任何医学院校、医院、考试机构或教材出版社。</li>
        <li><b>AI 参与及核验限制</b>：部分题目、答案、解析、知识卡和解析文字由 AI 辅助生成、改写、校对或整理；虽经自动化校验和抽样复核，但无法保证逐题均由医学专家审定，可能存在事实错误、逻辑偏差、术语不统一、答案与解析不一致、图片识别错误或版本差异。发现错误可通过站点维护者公布的方式反馈，本站会按低风险原则修正，但不承诺即时处理或逐条回复。</li>
        <li><b>仅供个人学习参考</b>：本站内容用于医学课程复习、题目练习和知识点自测，不构成医疗建议、诊断依据、处方、治疗方案、用药指导、检验解读或任何形式的专业意见，也不承诺覆盖全部考点、押题命中或与考试原题一致。每日一练、随机练习、模拟考试、正确率与统计结果仅作练习反馈，不代表真实考试成绩或临床能力。</li>
        <li><b>答案与解析可能存在差异</b>：同一题目在不同教材、指南、版本或授课教师口径下可能存在答案差异；题目答案与解析也可能过时、截断、错位或存在争议。使用时应以最新版教材、权威指南、执业考试大纲及带教老师意见为准；对存疑题目应先核对原始资料，不应把本站答案作为唯一依据。</li>
        <li><b>严禁用于临床决策</b>：严禁将本站任何内容用于临床诊疗、处方、手术、麻醉、护理操作、急救、用药、检验结果解释或其他医疗行为；不得依据本站内容对真实患者作出诊断或治疗决定。临床问题应由具备资质的医务人员结合患者具体情况处理。</li>
        <li><b>禁止商业利用与侵权用途</b>：未经权利人书面许可，不得将本站内容用于商业售卖、付费题库、培训招生、出版、二次分发、批量爬取、镜像站、自动化采集、模型训练或其他侵犯著作权、商标权及数据库权利的用途；不得删除或伪造版权标识、来源说明。</li>
        <li><b>版权归属与侵权处理</b>：题库、教材、图片、商标及其他内容的版权归原权利人所有。本站仅出于学习交流目的整理公开资料，如与其他作品存在雷同，不代表本站拥有版权或认可其全部观点。权利人认为内容侵犯其合法权益的，请联系站点维护者并提供权属证明、具体题目编号或页面位置，本站将依法核实并删除、替换或断开相关链接。</li>
        <li><b>数据与隐私</b>：本站无账号体系，不收集姓名、手机号、身份证号等身份信息，不上传做题记录，不进行广告追踪或埋点分析。学习进度、错题、收藏、设置与背诵记录仅保存在当前设备的浏览器本地存储中；清除浏览器数据、卸载应用、更换设备或系统清理可能导致记录丢失，请定期使用「我的-数据管理」导出备份。你主动导出或分享的文件由你自行保管并承担相应风险。</li>
        <li><b>服务可用性与第三方内容</b>：本站为个人学习工具，可能因设备、浏览器、网络、服务器、域名、缓存或第三方服务原因出现中断、加载失败、版本延迟、数据不同步或内容缺失；本站不承诺服务永久可用、无错误或不中断。若页面包含第三方链接或服务，其内容、可用性与隐私政策由第三方负责，本站不承担由此产生的责任。</li>
        <li><b>责任限制与条款更新</b>：在法律法规允许的范围内，因使用或依赖本站内容、服务中断、数据丢失或第三方链接产生的直接或间接损失，由使用者自行承担；因故意或重大过失造成的损害，按法律规定处理。本站可因内容更新、合规要求或功能调整修改本声明，更新后的文本在页面公布后生效；你继续使用本站即视为接受更新后的声明。如不同意，请停止使用并清除本地数据。</li>
      </ol>
    </div>
  </div>

  <div class="about-block">
    <h3>使用建议</h3>
    <ul style="padding-left:18px;list-style:disc">
      <li>先按科目顺序过一遍，再用「错题重做」消化薄弱点。</li>
      <li>考前用「模拟考试」训练时间分配；日常用「每日一练」保持手感。</li>
      <li>重要题目加收藏，考前只看收藏夹。</li>
      <li>换设备前先导出备份，在新设备导入。</li>
    </ul>
  </div>

  <p class="small muted" style="text-align:center;padding:10px 0 30px">湖医刷题 Pro · 仅供学习参考 · 不构成医疗建议</p>`;
  root.querySelectorAll('[data-dispute-qid]').forEach(btn => {
    btn.onclick = () => {
      const qid = btn.dataset.disputeQid;
      if(qid) HY.app.startPractice({ mode:'dispute', qids:[qid], title:'口径争议题 · ' + qid });
    };
  });
};

/* ============================================================
   搜索
   ============================================================ */
V.search = async function(root){
  const metas = (HY.data.manifest||{}).subjects || [];
  const targetIds = HY.app.targetIds();
  const scopedMetas = targetIds.length ? metas.filter(m=>targetIds.includes(m.id)) : metas;
  const last = HY.app.defaultSubject(HY.settings.get('lastSubject'));
  const state = { scope:'all', subjectId:last, q:'', results:[], busy:false, pending:false, searchToken:0 };

  root.innerHTML = `<div class="page-head">
    <div class="page-kicker">SEARCH</div>
    <h1 class="page-title">搜索题库</h1>
    <p class="page-desc">${targetIds.length ? `当前只在 ${targetIds.length} 个目标科目中按题干关键词搜索；单科搜索可查全文。可到题库页调整目标科目。` : '全库搜索按题干关键词匹配，优先显示精确与短语命中，首次会加载索引；单科搜索可查该科题干、选项、答案与解析全文。'}</p>
  </div>
  <div class="library-toolbar">
    <div class="search-box" style="flex:2"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.6"/></svg>
      <input class="input" id="searchInput" placeholder="全库搜题干 / 单科搜全文" autofocus>
      <button type="button" class="search-clear" id="searchClear" aria-label="清空搜索">×</button>
    </div>
    <select class="input" id="searchScope" style="width:auto;min-width:110px">
      <option value="all" selected>${targetIds.length ? `目标科目 · ${targetIds.length}` : '全库'}</option>
      <option value="subject">当前科目</option>
    </select>
    <select class="input" id="searchSubject" style="width:auto;min-width:140px">
      ${scopedMetas.map(m=>`<option value="${m.id}" ${m.id===state.subjectId?'selected':''}>${U.esc(m.name)}</option>`).join('')}
    </select>
  </div>
  <div id="searchStatus" class="small muted" style="margin-bottom:10px"></div>
  <div id="searchResults"></div>`;

  const input = root.querySelector('#searchInput');
  const clearBtn = root.querySelector('#searchClear');
  const scope = root.querySelector('#searchScope');
  const subSel = root.querySelector('#searchSubject');
  const status = root.querySelector('#searchStatus');
  const results = root.querySelector('#searchResults');

  function syncScope(){
    subSel.style.display = state.scope === 'subject' ? '' : 'none';
  }
  subSel.onchange = () => { state.subjectId = subSel.value; HY.settings.set('lastSubject', subSel.value); if(state.q){ runDebounced.cancel(); run(); } };
  scope.onchange = () => { state.scope = scope.value; syncScope(); if(state.q){ runDebounced.cancel(); run(); } };
  syncScope();

  async function run(){
    const q = input.value.trim();
    state.q = q;
    // 每次输入都推进 token，旧请求返回时不得覆盖最新状态。
    const token = ++state.searchToken;
    if(!q){ state.pending = false; status.textContent=''; results.innerHTML=''; return; }
    if(state.busy){ state.pending = true; return; }
    state.busy = true;
    results.innerHTML = '';
    status.textContent = '搜索中…';
    try{
      if(state.scope === 'subject'){
        // 单科搜索保留章节全文检索：题干、选项、答案、解析都可以查
        const meta = HY.data.subjectMeta(state.subjectId) || metas.find(m=>m.id===state.subjectId) || {};
        const r = await HY.data.searchSubjectChapters(state.subjectId, q, 200);
        if(token !== state.searchToken) return;
        renderResults(r.map(x=>({subjectId:state.subjectId, subjectName:meta.name || state.subjectId, q:x})), q);
        status.textContent = `在「${meta.name || state.subjectId}」中找到 ${r.length} 条${r.length>=200?'（仅显示前 200 条）':''}`;
      }else{
        status.textContent = '正在加载题干索引…';
        let r;
        try{
          await HY.data.loadSearchStems();
          r = HY.data.searchStems(q, 300, targetIds.length ? targetIds : undefined);
        }catch(e){
          // 索引加载失败时回退到逐章搜索，不影响旧功能；目标科目下只搜目标科目
          if(targetIds.length){
            r = [];
            for(const id of targetIds){
              const meta = metas.find(m=>m.id===id) || {};
              const rr = await HY.data.searchSubjectChapters(id, q, 12);
              rr.forEach(x=>r.push({ subjectId:id, subjectName:meta.name || id, q:x }));
            }
          }else{
            r = await HY.data.searchAllChapters(q, 12);
          }
        }
        if(token !== state.searchToken) return;
        renderResults(r, q);
        status.textContent = `${targetIds.length?'目标科目':'全库'}命中 ${r.length} 条${r.length>=300?'（仅显示前 300 条）':''}`;
      }
    }catch(e){ if(token === state.searchToken) status.textContent = '搜索失败：' + e.message; }
    finally{
      state.busy = false;
      if(state.pending){ state.pending = false; setTimeout(run, 0); }
    }
  }

  function renderResults(list, hl){
    if(!list.length){ results.innerHTML = ui.empty('没有找到', targetIds.length ? '当前只在目标科目中搜索。试试更短的关键词，或到题库页调整目标科目。' : '试试更短的关键词，或切换搜索范围到「当前科目」。'); return; }
    results.innerHTML = `<div class="list">${list.map(r=>qRow(r.q, r.subjectId, r.subjectName, null, null, hl)).join('')}</div>`;
    results.querySelectorAll('[data-qid]').forEach(el => el.onclick = () => {
      HY.app.startPractice({ mode:'search', subjectId:el.dataset.sub, chapterId:el.dataset.chapter || undefined, qids:[el.dataset.qid], title:'搜索结果' });
    });
  }

  function syncClear(){ clearBtn.style.display = input.value ? 'grid' : 'none'; }
  const runDebounced = U.debounce(run, 400);
  input.oninput = () => { syncClear(); runDebounced(); };
  input.onkeydown = e => {
    if(e.key === 'Enter'){ runDebounced.cancel(); run(); }
    if(e.key === 'Escape' && input.value){ clearBtn.click(); }
  };
  clearBtn.onclick = () => {
    runDebounced.cancel();
    input.value = '';
    state.q = '';
    state.searchToken++;
    state.busy = false;
    state.pending = false;
    status.textContent = '';
    results.innerHTML = '';
    syncClear();
    input.focus();
  };
  syncClear();
  input.focus();
};

/* ============================================================
   收藏夹
   ============================================================ */
V.fav = async function(root){
  const progress = await HY.db.getAll('progress');
  const pmap = D.progressMap(progress);
  const smap = subjectMap();
  let favs = await HY.db.getAll('fav');
  const favQid = f => D.resolveQid(f.qid);
  const favSubject = f => f.subjectId || (pmap[favQid(f)]||{}).subjectId || D.subjectOfQid(favQid(f)) || '';
  let subIds = Array.from(new Set(favs.map(favSubject).filter(Boolean)));
  const loaded = await loadRecordQuestions(favs, favSubject, f => f.chapterId || '', favQid, pmap);
  favs.forEach(f => {
    if(f.chapterId) return;
    const sid = favSubject(f);
    const q = loaded[sid] && loaded[sid]._map[favQid(f)];
    if(q && q.ch){ f.chapterId = q.ch; HY.db.put('fav', f).catch(()=>{}); }
  });
  const state = { subject:'all', sort:'recent', keyword:'' };
  const today = U.todayStr();

  function subjectOf(f){ return favSubject(f); }
  function qOf(f){ const sid = subjectOf(f); const s = loaded[sid]; return s && s._map[favQid(f)]; }

  function filtered(){
    return favs.filter(f => {
      const sid = subjectOf(f);
      if(state.subject !== 'all' && sid !== state.subject) return false;
      if(state.keyword){
        const q = qOf(f);
        if(!q) return false;
        const hay = ((q.s||'') + ' ' + (q.at||'') + ' ' + (q.an||'')).toLowerCase();
        if(hay.indexOf(state.keyword.toLowerCase()) < 0) return false;
      }
      return true;
    }).sort((a,b) => state.sort === 'recent'
      ? (b.addedAt||0) - (a.addedAt||0)
      : (a.addedAt||0) - (b.addedAt||0));
  }

  function render(){
    const list = filtered();
    const mastered = favs.filter(f => {
      const p = pmap[favQid(f)];
      return p && (p.status === 'ok' || (p.correctCount||p.correct||0) > 0);
    }).length;
    const todayAdded = favs.filter(f => U.dateStr(new Date(f.addedAt||0)) === today).length;

    let rows = '';
    list.slice(0, 150).forEach(f => {
      const sid = subjectOf(f);
      const q = qOf(f);
      if(!q){
        rows += `<div class="q-row q-row-missing" data-sub="${U.escAttr(sid)}" data-chapter="">
          <div class="qr-main">
            <div class="qr-stem clamp2">收藏的题目已从题库移除</div>
            <div class="qr-meta"><span class="tag tag-primary">失效</span><span>${U.esc((smap[sid]||{}).name || f.subjectName || sid || '')}</span><span>题号 ${U.esc(f.qid)}</span></div>
          </div>
          <div class="qr-actions"><button class="btn btn-ghost btn-sm" type="button" data-unfav="${U.escAttr(f.qid)}">取消收藏</button></div>
          <span class="qr-state mid">›</span>
        </div>`;
        return;
      }
      rows += qRow(q, sid, (smap[sid]||{}).name || f.subjectName || sid, `
        <button class="btn btn-ghost btn-sm" data-unfav="${f.qid}">取消收藏</button>`, `
        <span class="tag">收藏于 ${U.esc(U.dateStr(new Date(f.addedAt||0)))}</span>`);
    });

    root.innerHTML = `<div class="page-head">
      <div class="page-kicker">FAVORITES</div>
      <h1 class="page-title">收藏夹</h1>
      <p class="page-desc">把反复要看、值得二刷的题留在这里。收藏按科目分组重做，解析随题保留。</p>
    </div>
    <div class="stat-cards">
      <div class="stat-card"><div class="k">收藏总数</div><div class="v">${U.fmtNum(favs.length)}</div><div class="sub">随时回看</div></div>
      <div class="stat-card"><div class="k">今日新增</div><div class="v" style="color:var(--primary)">${todayAdded}</div><div class="sub">顺手收藏</div></div>
      <div class="stat-card"><div class="k">已攻克</div><div class="v" style="color:var(--success)">${mastered}</div><div class="sub">做过且答对</div></div>
      <div class="stat-card"><div class="k">覆盖科目</div><div class="v">${subIds.length}</div><div class="sub">跨科收藏</div></div>
    </div>
    ${undoFav ? `<div class="batch-bar" id="favUndo" style="position:static;margin:0 0 14px">
      <span class="small muted" style="flex:1">已取消 1 道收藏，可撤销恢复。</span>
      <button class="btn btn-soft btn-sm" type="button" id="fUndo">撤销取消</button>
    </div>` : ''}
    <div class="filter-bar">
      <select class="input" id="fSubject" style="width:auto;min-width:130px">
        <option value="all">全部科目</option>
        ${subIds.map(id=>`<option value="${id}" ${state.subject===id?'selected':''}>${U.esc((smap[id]||{}).name||id)}</option>`).join('')}
      </select>
      <select class="input" id="fSort" style="width:auto">
        <option value="recent" ${state.sort==='recent'?'selected':''}>最近收藏</option>
        <option value="old" ${state.sort==='old'?'selected':''}>最早收藏</option>
      </select>
      <div class="search-box" style="min-width:180px"><input class="input" id="fKey" placeholder="搜索题干 / 答案 / 解析" value="${U.escAttr(state.keyword)}"></div>
    </div>
    ${list.length ? `<div class="list" id="favList">${rows}</div>
      ${list.length>150?`<p class="small muted" style="margin-top:10px">仅显示前 150 条，共 ${list.length} 条。请用筛选缩小范围。</p>`:''}
      <div class="batch-bar">
        <span class="small muted" style="flex:1">共 ${list.length} 条收藏</span>
        <button class="btn btn-ghost btn-sm" id="fExport">导出收藏</button>
        <button class="btn btn-primary btn-sm" id="fRedo">重做当前科目</button>
      </div>` : ui.empty('还没有收藏', '刷题时点右上角 ☆，题目就会出现在这里。', '去题库', '#/library')}`;

    const sSel = root.querySelector('#fSubject'), sortSel = root.querySelector('#fSort'), key = root.querySelector('#fKey');
    sSel.onchange = () => { state.subject = sSel.value; render(); };
    sortSel.onchange = () => { state.sort = sortSel.value; render(); };
    key.oninput = U.debounce(() => {
      state.keyword = key.value.trim();
      render();
      const nk = root.querySelector('#fKey');
      if(nk){ nk.focus(); const end = nk.value.length; try{ nk.setSelectionRange(end, end); }catch(e){} }
    }, 350);

    root.querySelectorAll('[data-qid]').forEach(el => {
      el.onclick = e => {
        if(e.target.closest('[data-unfav]')) return;
        HY.app.startPractice({ mode:'fav', subjectId:el.dataset.sub, qids:[el.dataset.qid], title:'收藏题 · ' + ((smap[el.dataset.sub]||{}).name||'') });
      };
    });
    root.querySelectorAll('[data-unfav]').forEach(btn => {
      btn.onclick = async e => {
        e.preventDefault();
        e.stopPropagation();
        const rec = favs.find(f => f.qid === btn.dataset.unfav) || await HY.db.get('fav', btn.dataset.unfav);
        if(!rec) return;
        await HY.fav.toggle(btn.dataset.unfav);
        undoFav = rec;
        favs = await HY.db.getAll('fav');
        subIds = Array.from(new Set(favs.map(favSubject).filter(Boolean)));
        if(state.subject !== 'all' && !subIds.includes(state.subject)) state.subject = 'all';
        render();
        ui.toast('已取消收藏，可撤销恢复');
      };
    });
    const undo = root.querySelector('#fUndo');
    if(undo) undo.onclick = async () => {
      if(!undoFav) return;
      await HY.db.put('fav', undoFav);
      undoFav = null;
      // 返回收藏夹时可能尚未加载被恢复题目的科目数据，重新打开本页确保列表行可见。
      await V.fav(root);
      ui.toast('收藏已恢复');
    };

    const redo = root.querySelector('#fRedo');
    if(redo) redo.onclick = () => {
      const list2 = filtered().filter(f => !!qOf(f));
      if(!list2.length) return ui.toast('当前没有可重做的收藏');
      const groups = {};
      list2.forEach(f => { const sid = subjectOf(f); (groups[sid] = groups[sid] || []).push(f.qid); });
      const sids = Object.keys(groups);
      if(sids.length > 1) return ui.toast('收藏跨多个科目，请先按科目筛选后再重做');
      HY.app.startPractice({ mode:'fav', subjectId:sids[0], qids:groups[sids[0]], title:'收藏重做 · ' + ((smap[sids[0]]||{}).name||'') });
    };

    const exp = root.querySelector('#fExport');
    if(exp) exp.onclick = () => {
      const list2 = filtered();
      const txt = list2.map((f, idx) => {
        const q = qOf(f);
        if(!q) return '';
        const opts = (q.o||[]).map((o,i)=>Array.isArray(o) ? `${o[0]}. ${o[1]}` : `${'ABCDEFGHIJ'[i]}. ${String(o)}`).join('\n');
        const ans = q.at || (Array.isArray(q.a) ? q.a.join('、') : String(q.a || ''));
        return `#${idx+1} [${(smap[subjectOf(f)]||{}).name||''}] ${q.s}\n${opts}\n答案：${ans}\n解析：${q.an||q.at||'（暂无）'}\n`;
      }).filter(Boolean).join('\n');
      const blob = new Blob([txt], { type:'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '湖医刷题Pro_收藏夹-' + U.todayStr() + '.txt';
      a.click();
    };
  }
  render();
};

})();
