/* ============================================================
   db.js · 工具 + 设置 + IndexedDB
   ============================================================ */
(function(){
'use strict';
const HY = window.HY = window.HY || {};

/* ---------------- 工具 ---------------- */
const U = HY.util = {
  $(sel, root){ return (root || document).querySelector(sel); },
  $$(sel, root){ return Array.from((root || document).querySelectorAll(sel)); },
  esc(s){
    return String(s == null ? '' : s)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  },
  fmtNum(n){ return (n == null || isNaN(n)) ? '0' : Number(n).toLocaleString('zh-CN'); },
  fmtPct(n, d){ if(!n && n !== 0) return '—'; return (n*100).toFixed(d == null ? 0 : d) + '%'; },
  // 每日已判分题量：兼容旧版没有 graded/pending 的 daily 记录，避免分母被新字段覆盖。
  dailyGraded(d){
    if(!d) return 0;
    const answered = Number(d.answered) || 0;
    const pending = Number(d.pending) || 0;
    const correct = Number(d.correct) || 0;
    const graded = d.graded == null ? answered : (Number(d.graded) || 0);
    return Math.max(graded, answered - pending, correct);
  },
  fmtTime(ms){
    const s = Math.max(0, Math.round(ms/1000));
    if(s < 60) return s + '秒';
    const m = Math.floor(s/60), ss = s%60;
    if(m < 60) return m + '分' + (ss ? ss + '秒' : '');
    const h = Math.floor(m/60), mm = m%60;
    return h + '小时' + (mm ? mm + '分' : '');
  },
  fmtClock(ms){
    const s = Math.max(0, Math.floor(ms/1000));
    const h = Math.floor(s/3600), m = Math.floor((s%3600)/60), ss = s%60;
    return (h?String(h).padStart(2,'0')+':':'') + String(m).padStart(2,'0') + ':' + String(ss).padStart(2,'0');
  },
  dateStr(d){
    d = d || new Date();
    const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0');
    return y + '-' + m + '-' + day;
  },
  todayStr(){ return U.dateStr(new Date()); },
  nowHour(){ return new Date().getHours(); },
  greet(){
    const h = U.nowHour();
    if(h < 6) return '夜深了';
    if(h < 11) return '早上好';
    if(h < 14) return '中午好';
    if(h < 18) return '下午好';
    return '晚上好';
  },
  debounce(fn, wait){
    let t = null;
    const wrapped = function(){ const args = arguments, ctx = this; clearTimeout(t); t = setTimeout(()=>fn.apply(ctx,args), wait); };
    // 允许即时提交（如搜索回车）取消尚未执行的防抖任务，避免同一次输入触发两次查询。
    wrapped.cancel = function(){ clearTimeout(t); t = null; };
    return wrapped;
  },
  throttle(fn, wait){
    let last = 0, t = null;
    return function(){ const now = Date.now(), args = arguments, ctx = this;
      if(now - last > wait){ last = now; fn.apply(ctx,args); }
      else { clearTimeout(t); t = setTimeout(()=>{ last = Date.now(); fn.apply(ctx,args); }, wait - (now-last)); }
    };
  },
  uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); },
  clamp(n, a, b){ return Math.max(a, Math.min(b, n)); },
  parseHash(){ return location.hash.replace(/^#\/?/, '') || 'home'; },
  go(path){ location.hash = '#/' + path.replace(/^#?\/?/, ''); },
  scrollTop(){ window.scrollTo({ top:0, behavior:'instant' }); },
  shuffle(arr){
    const a = arr.slice();
    for(let i=a.length-1;i>0;i--){ const j = Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; }
    return a;
  },
  sum(arr, fn){ return arr.reduce((s,x)=>s + (fn?fn(x):x), 0); },
  groupBy(arr, fn){
    return arr.reduce((m,x)=>{ const k = fn(x); (m[k]=m[k]||[]).push(x); return m; }, {});
  },
  isNarrow(){ return window.matchMedia('(max-width: 900px)').matches; },
  isLandscapePhone(){ return window.matchMedia('(max-width: 1000px) and (max-height: 560px) and (orientation: landscape)').matches; },
  hasImage(q){ return q && q.im && q.im.length; },
  imgSrc(url){
    const map = window.HY_IMAGE_MAP || {};
    if(Object.prototype.hasOwnProperty.call(map, url)) return map[url] || 'assets/images/missing.svg';
    return url;
  },
  imgMissing(url){
    const map = window.HY_IMAGE_MAP || {};
    if(!Object.prototype.hasOwnProperty.call(map, url)) return true;
    const v = map[url];
    return !v || String(v).indexOf('missing.svg') >= 0;
  },
  escAttr(s){ return U.esc(s).replace(/"/g,'&quot;'); },
  plainText(s){ return String(s || '').replace(/<[^>]*>/g,''); },
  truncate(s, n){ s = U.plainText(s); return s.length > n ? s.slice(0,n) + '…' : s; }
};

/* ---------------- 设置（localStorage） ---------------- */
const DEFAULTS = {
  theme: 'auto',
  font: 'xl',
  fontSize: '',
  judgeMode: 'immediate',   // immediate | submit
  autoNext: false,
  wrongStay: true,
  showTimer: true,
  shuffleOptions: false,
  reduceMotion: false,
  highContrast: false,
  sound: false,
  examDate: '',
  dailyGoal: 30,
  disclaimer: false,
  lastSubject: '',
  targetSubjects: '',
  statsDays: 7
};

const FONT_PRESET_PX = { sm:14, std:16, lg:20, xl:24 };
const FONT_MIN = 14, FONT_MAX = 28, FONT_DEFAULT = 20;
function clampFont(px){
  const n = Math.round(Number(px));
  return Math.min(FONT_MAX, Math.max(FONT_MIN, Number.isFinite(n) ? n : FONT_DEFAULT));
}
function fontPreset(px){
  const n = clampFont(px);
  if(n <= 14) return 'sm';
  if(n <= 17) return 'std';
  if(n <= 21) return 'lg';
  return 'xl';
}

HY.settings = {
  get(k, d){
    try{
      const v = localStorage.getItem('hy_' + k);
      if(v == null) return (k in DEFAULTS ? DEFAULTS[k] : d);
      if(v === 'true') return true;
      if(v === 'false') return false;
      return v;
    }catch(e){ return (k in DEFAULTS ? DEFAULTS[k] : d); }
  },
  fontPx(){
    const raw = parseFloat(HY.settings.get('fontSize'));
    if(Number.isFinite(raw) && raw > 0) return clampFont(raw);
    return clampFont(FONT_PRESET_PX[HY.settings.get('font')] || FONT_DEFAULT);
  },
  setFont(px){
    const size = clampFont(px);
    try{
      localStorage.setItem('hy_fontSize', String(size));
      localStorage.setItem('hy_font', fontPreset(size));
    }catch(e){}
    HY.settings.apply();
    try{ window.dispatchEvent(new CustomEvent('hy:fontchange', { detail:{ size } })); }catch(e){}
  },
  set(k, v){
    if(k === 'font'){
      const px = FONT_PRESET_PX[v];
      if(px) { try{ localStorage.setItem('hy_fontSize', String(px)); }catch(e){} }
    }
    if(k === 'fontSize') v = clampFont(v);
    try{ localStorage.setItem('hy_' + k, String(v)); }catch(e){}
    HY.settings.apply();
  },
  all(){
    const o = {};
    Object.keys(DEFAULTS).forEach(k => o[k] = HY.settings.get(k));
    return o;
  },
  apply(){
    const t = HY.settings.get('theme');
    const dark = t === 'dark' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const size = HY.settings.fontPx();
    const stem = Math.round(size * 1.135);
    const small = Math.max(12, size - 2);
    document.documentElement.dataset.font = fontPreset(size);
    document.documentElement.style.setProperty('--fs-body', size + 'px');
    document.documentElement.style.setProperty('--fs-stem', stem + 'px');
    document.documentElement.style.setProperty('--fs-small', small + 'px');
    /* 英语模块按全站字号等比缩放正文、词条和背词界面 */
    document.documentElement.style.setProperty('--ui-scale', (size / 15).toFixed(3));
    document.documentElement.dataset.contrast = HY.settings.get('highContrast') ? 'high' : 'normal';
    const meta = document.querySelector('meta[name="theme-color"]');
    if(meta) meta.setAttribute('content', dark ? '#0F1413' : '#0F5E5A');
  }
};

/* 跟随系统：系统深浅色变化时，auto 主题即时刷新 */
try{
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onSchemeChange = () => { if(HY.settings.get('theme') === 'auto') HY.settings.apply(); };
  if(mq.addEventListener) mq.addEventListener('change', onSchemeChange);
  else if(mq.addListener) mq.addListener(onSchemeChange);
}catch(e){}

/* ---------------- IndexedDB ---------------- */
const DB_NAME = 'hyQuizDB';
const DB_VER = 1;
const STORES = ['progress','wrong','fav','notes','marks','sessions','exams','daily'];
let dbPromise = null;

function openDB(){
  if(dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      STORES.forEach(name => {
        if(!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: name === 'sessions' || name === 'exams' ? 'id' : (name === 'daily' ? 'date' : 'qid') });
      });
    };
    req.onsuccess = e => resolve(e.target.result);
    req.onerror = e => reject(e.target.error);
  });
  return dbPromise;
}

function wrap(storeName, mode, fn){
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try{ result = fn(store); }catch(e){ reject(e); return; }
    tx.oncomplete = () => resolve(result && result.result !== undefined ? result.result : result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

const DB = HY.db = {
  get(store, key){
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  },
  getAll(store){
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    }));
  },
  put(store, val){
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(val);
      tx.oncomplete = () => resolve(val);
      tx.onerror = () => reject(tx.error);
    }));
  },
  del(store, key){
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }));
  },
  clear(store){
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }));
  },
  count(store){
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  },
  clearAll(){
    return Promise.all(STORES.map(s => DB.clear(s)));
  },
  async exportAll(){
    const out = { app:'huYiQuiz', version:'1.0.0', dbVersion:DB_VER, exportedAt:new Date().toISOString(), data:{} };
    for(const s of STORES){ out.data[s] = await DB.getAll(s); }
    out.settings = HY.settings.all();
    return out;
  },
  validateBackup(payload){
    if(!payload || payload.app !== 'huYiQuiz') throw new Error('不是湖医刷题备份文件');
    if(!payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) throw new Error('备份数据格式不正确');
    const storeNames = { progress:'学习进度', wrong:'错题', fav:'收藏', notes:'笔记', marks:'标记', sessions:'答题会话', exams:'考试记录', daily:'每日统计' };
    const storeKeys = { progress:'qid', wrong:'qid', fav:'qid', notes:'qid', marks:'qid', sessions:'id', exams:'id', daily:'date' };
    for(const s of STORES){
      const rows = payload.data[s];
      if(rows == null) continue;
      if(!Array.isArray(rows)) throw new Error('备份中的' + (storeNames[s] || s) + '数据格式不正确');
      const keyField = storeKeys[s];
      rows.forEach((row, index) => {
        if(!row || typeof row !== 'object' || Array.isArray(row)){
          throw new Error('备份中的' + (storeNames[s] || s) + '第 ' + (index + 1) + ' 条记录格式不正确');
        }
        const key = row[keyField];
        if((typeof key !== 'string' && typeof key !== 'number') || String(key).trim() === ''){
          throw new Error('备份中的' + (storeNames[s] || s) + '第 ' + (index + 1) + ' 条缺少' + keyField);
        }
      });
    }
    if(payload.settings != null && (typeof payload.settings !== 'object' || Array.isArray(payload.settings))) throw new Error('备份中的设置数据格式不正确');
    // 备份格式版本必须可识别；当前仅支持不高于当前 IndexedDB schema 的备份，避免误导入未来结构。
    if(payload.dbVersion == null) return null;
    if(typeof payload.dbVersion === 'string' && !payload.dbVersion.trim()) throw new Error('备份格式版本无效');
    const backupVersion = Number(payload.dbVersion);
    if(!Number.isInteger(backupVersion) || backupVersion < 0) throw new Error('备份格式版本无效');
    if(backupVersion > DB_VER) throw new Error('备份格式版本过新（' + backupVersion + '），当前仅支持 v' + DB_VER);
    return backupVersion;
  },
  async importAll(payload, mode){
    DB.validateBackup(payload);
    if(mode === 'replace'){
      for(const s of STORES) await DB.clear(s);
    }
    for(const s of STORES){
      const arr = payload.data[s] || [];
      for(const item of arr){
        const key = s === 'sessions' || s === 'exams' ? 'id' : (s === 'daily' ? 'date' : 'qid');
        try{ await DB.put(s, item); }catch(e){}
      }
    }
    if(payload.settings){
      Object.keys(payload.settings).forEach(k => {
        if(!Object.prototype.hasOwnProperty.call(DEFAULTS, k)) return;
        /* 界面偏好（字号/主题）各设备保持自己的，不随学习数据备份互相覆盖 */
        if(k === 'disclaimer' || k === 'font' || k === 'fontSize' || k === 'theme') return;
        HY.settings.set(k, payload.settings[k]);
      });
    }
  },
  /* 旧版本可能把错题/进度/会话存成没有 subjectId 的记录，题号前缀就是科目 ID */
  async repairOrphans(){
    const metas = ((window.HY_MANIFEST || {}).subjects) || [];
    const ids = new Set(metas.map(m => m.id));
    const sidOf = qid => {
      const p = String(qid || '').split('-')[0];
      return ids.has(p) ? p : '';
    };
    let fixed = 0;
    for(const store of ['wrong','fav','progress','sessions']){
      let list = [];
      try{ list = await DB.getAll(store); }catch(e){ continue; }
      for(const rec of list){
        if(!rec || (rec.subjectId && ids.has(rec.subjectId))) continue;
        const sid = sidOf(rec.qid || (Array.isArray(rec.qids) ? rec.qids[0] : ''));
        if(!sid) continue;
        rec.subjectId = sid;
        if(store === 'sessions'){
          const meta = metas.find(m => m.id === sid);
          if(meta && (!rec.subjectName || rec.subjectName === 'undefined')) rec.subjectName = meta.name;
        }
        try{ await DB.put(store, rec); fixed++; }catch(e){}
      }
    }
    return fixed;
  }
};

/* ---------------- 进度/错题/收藏 ---------------- */
HY.progress = {
  async get(qid){ return DB.get('progress', qid); },

  /* 章节合并后，把错题/收藏/会话里的旧章节号迁到新章节，避免旧记录筛选错章。 */
  async migrateRecordChapters(){
    if(!HY.data || !HY.data.chapterAlias) return 0;
    let n = 0;
    for(const store of ['wrong','fav','sessions']){
      let list = [];
      try{ list = await DB.getAll(store); }catch(e){ continue; }
      for(const rec of list){
        if(!rec || !rec.chapterId) continue;
        let sid = rec.subjectId || '';
        if(!sid && HY.data.subjectOfQid) sid = HY.data.subjectOfQid(rec.qid || (Array.isArray(rec.qids) ? rec.qids[0] : '')) || '';
        if(!sid) continue;
        const next = HY.data.chapterAlias(sid, rec.chapterId);
        if(!next || next === rec.chapterId) continue;
        rec.chapterId = next;
        if(Object.prototype.hasOwnProperty.call(rec, 'chapter')) {
          const sm = HY.data.subjectMeta ? HY.data.subjectMeta(sid) : null;
          const cm = sm && sm.chapters ? sm.chapters.find(c => c.id === next) : null;
          rec.chapter = cm ? cm.name : (rec.chapter || '');
        }
        try{ await DB.put(store, rec); n++; }catch(e){}
      }
    }
    return n;
  },

  async migrateOldChapters(){
    await this.migrateRecordChapters();
    const list = await DB.getAll('progress');
    let n = 0;
    for(const p of list){
      if(!p) continue;
      const oldQid = p.qid;
      const resolved = HY.data && HY.data.resolveQid ? HY.data.resolveQid(oldQid) : oldQid;
      let changed = false;
      if(resolved && resolved !== oldQid){ p.qid = resolved; changed = true; }
      if(!p.subjectId && HY.data && HY.data.subjectOfQid){
        const sid = HY.data.subjectOfQid(resolved || oldQid);
        if(sid){ p.subjectId = sid; changed = true; }
      }
      if(p.chapterId && p.subjectId && HY.data && HY.data.chapterAlias){
        const nextChapter = HY.data.chapterAlias(p.subjectId, p.chapterId);
        if(nextChapter && nextChapter !== p.chapterId){ p.chapterId = nextChapter; changed = true; }
      }
      const legacyCv = (Number(p.cv) || 0) < 2;
      if(legacyCv){ p.cv = 2; changed = true; }
      // 旧题号合并后章节可能已变；旧版本进度即使 chapterId 存在也必须按保留题回写，避免章节进度漂移。
      if((resolved !== oldQid || legacyCv || !p.chapterId) && p.subjectId && HY.data && HY.data.question){
        try{
          const q = await HY.data.question(p.subjectId, p.qid || resolved);
          if(q && q.ch && p.chapterId !== q.ch){ p.chapterId = q.ch; changed = true; }
        }catch(e){}
      }
      if(!changed) continue;
      if(resolved && resolved !== oldQid){
        const existing = await DB.get('progress', resolved);
        if(existing){
          p.correctCount = (p.correctCount || 0) + (existing.correctCount || 0);
          p.wrongCount = (p.wrongCount || 0) + (existing.wrongCount || 0);
          p.durationMs = (p.durationMs || 0) + (existing.durationMs || 0);
          p.lastAt = Math.max(p.lastAt || 0, existing.lastAt || 0);
          p.mastery = Math.max(p.mastery || 0, existing.mastery || 0);
          if(!p.lastAnswer) p.lastAnswer = existing.lastAnswer;
        }
        await DB.put('progress', p);
        await DB.del('progress', oldQid);
      }else{
        await DB.put('progress', p);
      }
      n++;
    }
    return n;
  },

  async record(q, subjectId, chapterId, result){
    const now = Date.now();
    const old = await DB.get('progress', q.i) || {};
    // 主观题没有自动判分结果：仍然记为“已作答”，但不算对也不算错，避免丢失做题记录。
    const verdict = result.correct === true ? true : (result.correct === false ? false : null);
    const rec = {
      qid: q.i, subjectId, chapterId, cv: 2,
      status: verdict === null ? (old.status || 'done') : (verdict ? 'ok' : 'bad'),
      lastAnswer: (result.answer && result.answer.length) ? result.answer : (old.lastAnswer || []),
      correctCount: old.correctCount || 0,
      wrongCount: old.wrongCount || 0,
      lastAt: now,
      durationMs: (old.durationMs || 0) + (result.duration || 0),
      mastery: old.mastery == null ? 0 : old.mastery
    };
    if(verdict === true){
      rec.correctCount++;
      rec.mastery = HY.util.clamp(rec.mastery + 1, 0, 5);
    }else if(verdict === false){
      rec.wrongCount++;
      rec.mastery = HY.util.clamp(rec.mastery - 1, 0, 5);
    }
    await DB.put('progress', rec);
    // 每日统计
    const d = HY.util.todayStr();
    const daily = await DB.get('daily', d) || { date:d, answered:0, correct:0, durationMs:0, subjects:{} };
    const subjects = daily.subjects = daily.subjects || {};
    // 旧版 daily 没有 graded/pending 字段；按旧口径把已有作答视为已判分，避免升级后分母丢失。
    const oldGraded = U.dailyGraded(daily);
    const oldPending = daily.pending != null ? daily.pending : 0;
    daily.answered = (daily.answered || 0) + 1;
    daily.correct = (daily.correct || 0) + (verdict === true ? 1 : 0);
    daily.graded = oldGraded + (verdict === null ? 0 : 1);
    daily.pending = oldPending + (verdict === null ? 1 : 0);
    daily.durationMs = (daily.durationMs || 0) + (result.duration || 0);
    const sub = subjects[subjectId] = subjects[subjectId] || { answered:0, correct:0 };
    sub.answered = (sub.answered || 0) + 1;
    sub.correct = (sub.correct || 0) + (verdict === true ? 1 : 0);
    await DB.put('daily', daily);
    return rec;
  },
  async all(){ return DB.getAll('progress'); }
};

HY.wrongbook = {
  async add(q, subjectId, chapterId, reason){
    const old = await DB.get('wrong', q.i) || { qid:q.i, firstWrongAt:Date.now(), wrongCount:0, correctStreak:0, mastery:0, reasonTags:[] };
    old.subjectId = subjectId;
    old.chapterId = chapterId;
    old.lastWrongAt = Date.now();
    old.wrongCount = (old.wrongCount || 0) + 1;
    old.correctStreak = 0;
    old.mastery = HY.util.clamp((old.mastery || 0) - 1, 0, 5);
    if(reason && old.reasonTags.indexOf(reason) < 0) old.reasonTags = (old.reasonTags || []).concat(reason);
    await DB.put('wrong', old);
    return old;
  },
  async markCorrect(qid){
    const old = await DB.get('wrong', qid);
    if(!old) return null;
    old.correctStreak = (old.correctStreak || 0) + 1;
    old.mastery = HY.util.clamp((old.mastery || 0) + 1, 0, 5);
    await DB.put('wrong', old);
    return old;
  },
  async remove(qid){ return DB.del('wrong', qid); },
  async all(){ return DB.getAll('wrong'); }
};

HY.fav = {
  async toggle(qid, subjectId, subjectName, q){
    const cur = await DB.get('fav', qid);
    if(cur){ await DB.del('fav', qid); return false; }
    await DB.put('fav', { qid, subjectId, subjectName, chapterId:q ? (q.ch || '') : '', stem:q ? q.s : '', type:q ? q.t : '', addedAt: Date.now() });
    return true;
  },
  async has(qid){ return !!await DB.get('fav', qid); },
  async all(){ return DB.getAll('fav'); }
};

HY.marks = {
  async toggle(qid, type){
    const cur = await DB.get('marks', qid);
    if(cur && cur.type === type){ await DB.del('marks', qid); return null; }
    await DB.put('marks', { qid, type, updatedAt: Date.now() });
    return type;
  },
  async get(qid){ return DB.get('marks', qid); },
  async all(){ return DB.getAll('marks'); }
};

/* ---------------- session 存储 ---------------- */
HY.sessions = {
  async get(id){ return DB.get('sessions', id); },
  async save(s){ s.updatedAt = Date.now(); await DB.put('sessions', s); return s; },
  async all(){ return DB.getAll('sessions'); },
  async remove(id){ return DB.del('sessions', id); }
};

})();
