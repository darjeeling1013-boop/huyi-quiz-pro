/* ============================================================
   exams.js · 考试日程
   数据：data/exams.json.gz（由 tools/build_exams.py 从教务汇总表生成）
   ============================================================ */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const U = HY.util;
const V = HY.views = HY.views || {};
const WEEK = ['周日','周一','周二','周三','周四','周五','周六'];

function pad(n){ return String(n).padStart(2,'0'); }
function dateObj(s){ const p = String(s).split('-'); return new Date(+p[0], +p[1]-1, +p[2]); }
function dayDiff(s){
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((dateObj(s) - today) / 86400000);
}
function weekdayName(s){ return WEEK[dateObj(s).getDay()]; }
function dateLabel(s){
  const d = dateObj(s);
  return `${d.getMonth()+1}月${d.getDate()}日`;
}
function yearLabel(s){ return String(s).slice(0,4); }
function classYear(k){
  const s = String(k || '');
  let m = s.match(/^药护(?:20)?(\d{2})/) || s.match(/^(\d{4})/) || s.match(/^(\d{2})/);
  if(!m) return '其他';
  let y = m[1];
  if(y.length === 2) y = '20' + y;
  return y;
}
function timeText(v){ return String(v || '').slice(0,5); }
function nowText(){
  const d = new Date();
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function statusOf(rec, today, now){
  if(rec.date < today) return 'past';
  if(rec.date > today) return 'future';
  return rec.end > now ? 'future' : 'past';
}
function daysText(rec){
  const d = dayDiff(rec.date);
  if(d === 0) return '今天';
  if(d === 1) return '明天';
  if(d === 2) return '后天';
  return `${d} 天后`;
}
function courseCount(records){ return new Set(records.map(r=>r.course)).size; }
function dateCount(records){ return new Set(records.map(r=>r.date)).size; }

/* ---------------- 数据加载 ---------------- */
const EX = HY.exams = {
  data: null,
  pending: null,
  async load(){
    if(this.data) return this.data;
    if(this.pending) return this.pending;
    const version = encodeURIComponent((HY.data && HY.data.manifest && HY.data.manifest.version) || '');
    this.pending = (async () => {
      const resp = await fetch('data/exams.json.gz?v=' + version, {cache:'force-cache'});
      if(!resp.ok) throw new Error('考试安排数据加载失败（' + resp.status + '）');
      const bytes = new Uint8Array(await resp.arrayBuffer());
      let text = '';
      try{
        if(window.pako && window.pako.ungzip) text = window.pako.ungzip(bytes, {toText:true});
      }catch(_){}
      if(!text && typeof DecompressionStream !== 'undefined'){
        const ds = new DecompressionStream('gzip');
        const stream = new Blob([bytes]).stream().pipeThrough(ds);
        text = await new Response(stream).text();
      }
      if(!text) throw new Error('当前浏览器无法解压考试安排数据');
      const parsed = JSON.parse(text);
      if(!parsed || !Array.isArray(parsed.records)) throw new Error('考试安排数据格式异常');
      this.data = parsed;
      return parsed;
    })();
    this.pending.catch(()=>{}).then(()=>{ this.pending = null; });
    return this.pending;
  }
};

/* ---------------- 页面 ---------------- */
V.exams = async function(root){
  let payload;
  try{
    HY.ui.loading(true, '正在加载考试日程…');
    payload = await EX.load();
    HY.ui.loading(false);
  }catch(e){
    HY.ui.loading(false);
    root.innerHTML = HY.ui.empty('考试日程暂时打不开', e.message, '返回首页', '#/home');
    return;
  }

  const records = payload.records || [];
  const meta = payload.meta || {};
  const today = U.todayStr();
  const savedMajor = String(HY.settings.get('examMajor','') || '');
  const savedClass = String(HY.settings.get('examKlass','') || '');
  const state = { major:savedMajor, klass:savedClass, q:'', range:'upcoming', shown:60 };
  if(state.klass){
    const hit = records.find(r=>r.klass===state.klass);
    if(hit) state.major = hit.major;
    else state.klass = '';
  }
  if(state.major && !records.some(r=>r.major===state.major)) state.major = '';
  const hasFuture = records.some(r=>statusOf(r,today,nowText()) === 'future');
  if(!hasFuture) state.range = 'all';

  const majorMap = {};
  records.forEach(r=>{
    const m = majorMap[r.major] = majorMap[r.major] || {name:r.major, classes:new Set(), count:0};
    m.classes.add(r.klass); m.count++;
  });
  const majorList = Object.values(majorMap).map(m=>({name:m.name, classCount:m.classes.size, count:m.count}))
    .sort((a,b)=> (b.count-a.count) || a.name.localeCompare(b.name,'zh-CN'));
  const classMap = {};
  records.forEach(r=>{
    const c = classMap[r.klass] = classMap[r.klass] || {name:r.klass, major:r.major, dept:r.studentDept, count:0};
    c.count++;
  });
  const classList = Object.values(classMap).sort((a,b)=>{
    const ay = classYear(a.name), by = classYear(b.name);
    if(ay !== by) return (by === '其他' ? -1 : ay === '其他' ? 1 : by.localeCompare(ay, 'zh-CN', {numeric:true}));
    return a.name.localeCompare(b.name, 'zh-CN', {numeric:true});
  });

  function majorOptions(){
    return `<option value="">全部专业</option>${majorList.map(m=>
      `<option value="${U.escAttr(m.name)}">${U.esc(m.name)}</option>`
    ).join('')}`;
  }
  function classOptions(){
    const list = state.major ? classList.filter(c=>c.major===state.major) : classList;
    const groups = {};
    list.forEach(c=>{
      const y = classYear(c.name);
      (groups[y] = groups[y] || []).push(c);
    });
    const years = Object.keys(groups).sort((a,b)=>{
      if(a === '其他') return 1;
      if(b === '其他') return -1;
      return Number(b) - Number(a);
    });
    const groupsHTML = years.map(y=>`<optgroup label="${U.escAttr(y === '其他' ? '其他班级' : y + ' 级')}">
      ${groups[y].map(c=>`<option value="${U.escAttr(c.name)}">${U.esc(c.name)}</option>`).join('')}
    </optgroup>`).join('');
    return `<option value="">全部班级</option>${groupsHTML}`;
  }

  const initialStats = records.filter(r=>statusOf(r,today,nowText()) === 'future');
  root.innerHTML = `<div class="page-head exam-page-head">
    <div class="page-kicker">EXAM SCHEDULE · ${U.esc(meta.semester || '2026-2027-1')}</div>
    <h1 class="page-title">考试日程</h1>
    <p class="page-desc">按专业和班级查看未来要考的科目、日期、时间与考场。选择一次，下次打开自动记住。</p>
    <div class="exam-sum-chips">
      <span><b>${U.fmtNum(initialStats.length)}</b> 条待考</span>
      <span><b>${U.fmtNum(courseCount(initialStats))}</b> 门课程</span>
      <span><b>${U.fmtNum(dateCount(initialStats))}</b> 个考试日</span>
      <span class="exam-sum-source">依据教务汇总表整理</span>
    </div>
  </div>

  <div id="examNext"></div>

  <section class="exam-board">
    <div class="exam-board-head">
      <div>
        <div class="exam-kicker">MY EXAM PLAN</div>
        <h2>选择我的专业</h2>
        <p>先选专业，再按班级精确查看；不选也可以浏览全部安排。</p>
      </div>
      <button type="button" class="exam-clear" id="examClear">清除我的选择</button>
    </div>
    <div class="exam-selects">
      <label class="exam-select"><span>专业</span><select id="examMajor">${majorOptions()}</select></label>
      <label class="exam-select"><span>班级</span><select id="examKlass">${classOptions()}</select></label>
    </div>
    <div class="exam-tools">
      <label class="exam-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.3"/><path d="M16 16l4 4"/></svg><input id="examSearch" type="search" placeholder="搜课程、班级、考场"></label>
      <div class="seg-ctrl exam-range" id="examRange" role="group" aria-label="考试时间范围">
        <button type="button" data-range="upcoming" class="${state.range==='upcoming'?'on':''}">待考</button>
        <button type="button" data-range="7d" class="${state.range==='7d'?'on':''}">7 天内</button>
        <button type="button" data-range="all" class="${state.range==='all'?'on':''}">全部</button>
      </div>
    </div>
    <div class="exam-current" id="examActive"></div>
  </section>

  <div class="exam-result-head">
    <div><h2>考试时间线</h2><span id="examResultMeta"></span></div>
    <span class="exam-result-count" id="examShown"></span>
  </div>
  <div id="examList" class="exam-list"></div>`;

  const majorSel = root.querySelector('#examMajor');
  const classSel = root.querySelector('#examKlass');
  const search = root.querySelector('#examSearch');
  const range = root.querySelector('#examRange');
  const active = root.querySelector('#examActive');
  const nextBox = root.querySelector('#examNext');
  const list = root.querySelector('#examList');
  const resultMeta = root.querySelector('#examResultMeta');
  const shownBox = root.querySelector('#examShown');
  const clearBtn = root.querySelector('#examClear');
  clearBtn.textContent = '清除我的选择';

  majorSel.value = state.major || '';
  classSel.innerHTML = classOptions(); classSel.value = state.klass || '';

  function persist(){
    HY.settings.set('examMajor', state.major || '');
    HY.settings.set('examKlass', state.klass || '');
  }
  function inSelection(rec){
    if(state.major && rec.major !== state.major) return false;
    if(state.klass && rec.klass !== state.klass) return false;
    return true;
  }
  function inRange(rec, status){
    if(state.range === 'all') return true;
    if(status !== 'future') return false;
    if(state.range === '7d'){
      const d = dayDiff(rec.date);
      return d >= 0 && d <= 7;
    }
    return true;
  }
  function inSearch(rec){
    if(!state.q) return true;
    return [rec.course, rec.klass, rec.room, rec.studentDept, rec.dept, rec.major].join(' ').toLowerCase().indexOf(state.q.toLowerCase()) >= 0;
  }
  function filtered(){
    return records.filter(rec=>{
      const st = statusOf(rec,today,nowText());
      return inSelection(rec) && inRange(rec, st) && inSearch(rec);
    }).sort((a,b)=> (a.date.localeCompare(b.date)) || (a.start.localeCompare(b.start)) || (a.course.localeCompare(b.course,'zh-CN')));
  }
  function nextRecord(){
    return records.filter(rec=>inSelection(rec) && statusOf(rec,today,nowText()) === 'future')
      .sort((a,b)=> (a.date.localeCompare(b.date)) || (a.start.localeCompare(b.start)))[0] || null;
  }
  function currentLabel(){
    if(state.klass) return `<span class="exam-current-tag">我的班级</span><b>${U.esc(state.klass)}</b>`;
    if(state.major) return `<span class="exam-current-tag">我的专业</span><b>${U.esc(state.major)}</b><span class="exam-current-sub">全部班级</span>`;
    return `<span class="exam-current-tag muted">全部专业</span><b>正在浏览全部考试安排</b>`;
  }
  function nextHTML(){
    const hasSelection = !!(state.major || state.klass);
    if(!hasSelection){
      return `<section class="exam-next exam-next-empty">
        <div class="exam-next-icon">${calendarIcon()}</div>
        <div class="exam-next-main"><div class="exam-kicker">NEXT EXAM</div>
          <h3>选择专业后查看下一场</h3>
          <p>在下方选择你的专业和班级，这里会显示最近一场考试。</p>
        </div>
      </section>`;
    }
    const rec = nextRecord();
    if(!rec){
      return `<section class="exam-next exam-next-empty">
        <div class="exam-next-icon">${calendarIcon()}</div>
        <div class="exam-next-main"><div class="exam-kicker">NEXT EXAM</div>
          <h3>该范围暂无待考安排</h3>
          <p>可以切换「全部」查看已结束的考试安排。</p>
        </div>
      </section>`;
    }
    const d = dateObj(rec.date);
    return `<section class="exam-next">
      <div class="exam-next-date"><span>${d.getMonth()+1}月</span><b>${d.getDate()}</b><small>${weekdayName(rec.date)}</small></div>
      <div class="exam-next-main">
        <div class="exam-next-top"><span class="exam-kicker">NEXT EXAM · ${daysText(rec)}</span><span class="exam-countdown">${U.esc(rec.start)}–${U.esc(rec.end)}</span></div>
        <h3>${U.esc(rec.course)}</h3>
        <p class="exam-next-meta"><span class="exam-room">考场 ${U.esc(rec.room)}</span><span>${U.esc(rec.klass)}</span><span>${U.esc(rec.studentDept)}</span></p>
      </div>
    </section>`;
  }
  function listHTML(rows, total){
    if(!rows.length){
      const hasFilter = !!(state.major || state.klass || state.q || state.range !== 'all');
      return `<div class="exam-empty">
        <div class="exam-empty-icon">${calendarIcon()}</div>
        <h3>${state.q ? '没有找到相关考试' : state.range === 'upcoming' ? '暂无待考安排' : '没有符合条件的考试'}</h3>
        <p>${state.q ? '换一个课程、班级或考场关键词试试。' : state.range === 'upcoming' ? '切换「全部」可以查看已结束的考试。' : hasFilter ? '试试放宽筛选条件。' : '这份安排表暂时没有记录。'}</p>
        ${state.range === 'upcoming' ? '<button type="button" class="btn btn-ghost btn-sm" id="examSeeAll">查看全部考试</button>' : ''}
      </div>`;
    }
    let html = '', lastDate = '';
    const dateCounts = {};
    rows.forEach(r=>{ dateCounts[r.date] = (dateCounts[r.date] || 0) + 1; });
    rows.slice(0, state.shown).forEach(r=>{
      if(r.date !== lastDate){
        lastDate = r.date;
        const d = dateObj(r.date);
        html += `<div class="exam-day-head">
          <div class="exam-day-date"><b>${d.getMonth()+1}月${d.getDate()}日</b><span>${weekdayName(r.date)}</span></div>
          <div class="exam-day-sub">${yearLabel(r.date)} 年 · 本日 ${dateCounts[r.date]} 条</div>
        </div>`;
      }
      const st = statusOf(r,today,nowText());
      html += `<article class="exam-item${st==='past'?' is-past':''}">
        <div class="exam-time"><b>${U.esc(r.start)}</b><span>${U.esc(r.end)}</span></div>
        <div class="exam-main">
          <div class="exam-course-line"><h3>${U.esc(r.course)}</h3><span class="exam-room">考场 ${U.esc(r.room)}</span></div>
          <div class="exam-meta-line"><span class="exam-class">${U.esc(r.klass)}</span><span>${U.esc(r.studentDept)}</span><span>${U.esc(r.count)} 人</span></div>
        </div>
        ${st==='past'?'<span class="exam-past-tag">已结束</span>':''}
      </article>`;
    });
    const more = total > state.shown ? `<div class="exam-more"><button type="button" class="btn btn-ghost" id="examMore">加载更多 <span>还有 ${U.fmtNum(total-state.shown)} 条</span></button></div>` : `<p class="exam-list-end">已显示全部 ${U.fmtNum(total)} 条</p>`;
    return html + more;
  }

  function paint(reset){
    if(reset) state.shown = 60;
    majorSel.value = state.major || '';
    // 专业变化时重建班级列表；保留当前班级若它仍在范围内。
    const wantedClass = state.klass;
    classSel.innerHTML = classOptions();
    classSel.value = wantedClass && Array.from(classSel.options).some(o=>o.value===wantedClass) ? wantedClass : '';
    const rows = filtered();
    const st = currentLabel();
    active.innerHTML = `<div class="exam-current-line">${st}</div>
      <div class="exam-current-stats"><span><b>${U.fmtNum(rows.length)}</b> 条</span><span><b>${U.fmtNum(courseCount(rows))}</b> 门课程</span><span><b>${U.fmtNum(dateCount(rows))}</b> 个考试日</span></div>`;
    nextBox.innerHTML = nextHTML();
    resultMeta.textContent = state.q ? `搜索「${state.q}」` : state.range === 'all' ? '全部考试安排' : state.range === '7d' ? '未来 7 天' : '待考安排';
    shownBox.textContent = rows.length ? `显示 ${Math.min(state.shown, rows.length)} / ${U.fmtNum(rows.length)}` : '';
    list.innerHTML = listHTML(rows, rows.length);
    const selected = !!(state.major || state.klass);
    clearBtn.hidden = !selected;
    clearBtn.disabled = !selected;
    active.hidden = !selected;
    const seeAll = list.querySelector('#examSeeAll');
    if(seeAll) seeAll.onclick = () => { state.range = 'all'; syncRange(); paint(true); };
    const moreBtn = list.querySelector('#examMore');
    if(moreBtn) moreBtn.onclick = () => { state.shown += 60; paint(false); };
  }
  function syncRange(){
    range.querySelectorAll('button').forEach(b=>b.classList.toggle('on', b.dataset.range === state.range));
  }

  majorSel.onchange = () => {
    state.major = majorSel.value;
    state.klass = '';
    persist(); paint(true);
  };
  classSel.onchange = () => {
    state.klass = classSel.value;
    if(state.klass){
      const hit = classMap[state.klass];
      if(hit) state.major = hit.major;
    }
    persist(); paint(true);
  };
  search.oninput = U.debounce(()=>{ state.q = search.value.trim(); paint(true); }, 220);
  range.querySelectorAll('button').forEach(btn=>btn.onclick = () => {
    state.range = btn.dataset.range;
    syncRange(); paint(true);
  });
  clearBtn.onclick = () => {
    state.major = ''; state.klass = ''; state.q = ''; search.value = '';
    persist(); syncRange(); paint(true);
  };

  paint(true);
};

function calendarIcon(){
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M4 9.5h16M8 3.8v3.4M16 3.8v3.4M8.5 13h2M13.5 13h2M8.5 16.5h2"/></svg>';
}
})();
