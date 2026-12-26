/* ============================================================
   data.js · 题库数据加载 / 缓存 / 搜索
   ============================================================ */
(function(){
'use strict';
// 章节/科目脚本直接挂到这两个全局容器；此前浏览器端未初始化会导致
// window.HY_DATA[...] 抛错，表现为所有科目打不开。
window.HY_DATA = window.HY_DATA || {};
window.HY_CH = window.HY_CH || {};
const HY = window.HY = window.HY || {};
const U = HY.util;

const TYPE_ORDER = { single:0, multiple:1, judge:2, blank:3, term:4, short:5, qa:6, case:7, essay:8 };
const typeRank = t => (TYPE_ORDER[t] == null ? 99 : TYPE_ORDER[t]);

const data = HY.data = {
  manifest: window.HY_MANIFEST || null,
  subjects: {},
  order: [],
  maxCache: 2,
  imageMap: window.HY_IMAGE_MAP || {},

  init(){
    this.manifest = window.HY_MANIFEST || this.manifest;
    if(!this.manifest) throw new Error('manifest 未加载');
    return this.manifest;
  },

  subjectMeta(id){
    if(!this.manifest) this.init();
    return this.manifest.subjects.find(s => s.id === id);
  },

  /* 已删除的临时章节（26期末新增、综合题、主观题综合）统一指向合并后的内容章节，兼容旧进度/错题/收藏/会话 */
  chapterAlias(subjectId, chapterId){
    if(!chapterId) return '';
    if(!this.manifest) this.init();
    const s = this.subjectMeta(subjectId);
    if(!s) return chapterId;
    const hit = (s.chapters || []).find(c => c.id === chapterId || (Array.isArray(c.legacy) && c.legacy.indexOf(chapterId) >= 0));
    return hit ? hit.id : chapterId;
  },

  /* 同科目重复题删除后，旧题号映射到仍存在的保留题；旧收藏/错题/历史会话继续可打开 */
  resolveQid(qid){
    const id = String(qid || '');
    const alias = window.HY_QID_ALIAS || {};
    return alias[id] || id;
  },

  resolveQids(list){
    const alias = window.HY_QID_ALIAS || {};
    const out = [];
    (list || []).forEach(raw => {
      const id = alias[String(raw || '')] || String(raw || '');
      if(id && out.indexOf(id) < 0) out.push(id);
    });
    return out;
  },

  /* 题号前缀即科目 ID（如 ZY-000010 → ZY），用于旧记录缺科目时的兜底 */
  subjectOfQid(qid){
    if(!this.manifest) this.init();
    const prefix = String(qid || '').split('-')[0];
    return prefix && this.subjectMeta(prefix) ? prefix : '';
  },

  categories(){
    if(!this.manifest) this.init();
    return this.manifest.categories || [];
  },

  subjectsByCategory(cat){
    if(!this.manifest) this.init();
    return this.manifest.subjects.filter(s => s.category === cat);
  },

  /* 只加载科目索引：章节标题、题量、文件；不拉题目正文 */
  loadSubjectMeta(id){
    const self = this;
    this.metaCache = this.metaCache || {};
    if(this.metaCache[id]) return Promise.resolve(this.metaCache[id]);
    this._metaPending = this._metaPending || {};
    if(this._metaPending[id]) return this._metaPending[id];
    const p = new Promise((resolve, reject) => {
      const meta = this.subjectMeta(id);
      if(!meta) return reject(new Error('未知科目: ' + id));
      const script = document.createElement('script');
      script.src = 'data/subjects/' + meta.file + '?v=' + encodeURIComponent((self.manifest && self.manifest.version) || '');
      script.async = true;
      script.onload = () => {
        const s = (window.HY_DATA || {})[id];
        if(!s) return reject(new Error('科目索引为空: ' + id));
        delete window.HY_DATA[id];
        s._map = {};
        s.questions = [];
        s.chapters.forEach(c => { c.loaded = false; c.qids = []; });
        s._allLoaded = false;
        self.metaCache[id] = s;
        resolve(s);
      };
      script.onerror = () => reject(new Error('加载失败: ' + meta.file));
      document.head.appendChild(script);
    });
    this._metaPending[id] = p;
    p.then(() => { if(self._metaPending) delete self._metaPending[id]; },
           () => { if(self._metaPending) delete self._metaPending[id]; });
    return p;
  },

  /* 只加载一个章节；章节文件比整科小一个数量级。
     发布包使用 .json.gz，本地保留 .js 作为回退，避免旧缓存/旧构建打不开。 */
  async loadChapter(id, chapterId){
    chapterId = this.chapterAlias(id, chapterId) || chapterId;
    const meta = await this.loadSubjectMeta(id);
    const ch = meta.chapters.find(c => c.id === chapterId);
    if(!ch) throw new Error('未知章节: ' + chapterId);
    if(ch.loaded) return ch;
    this._chapterPending = this._chapterPending || {};
    const key = id + ':' + chapterId;
    if(this._chapterPending[key]) return this._chapterPending[key];
    const self = this;
    const p = (async () => {
      const version = encodeURIComponent((self.manifest && self.manifest.version) || '');
      const apply = payload => {
        if(!payload || !Array.isArray(payload.questions)) throw new Error('章节数据为空: ' + chapterId);
        payload.questions.forEach(q => {
          q.ch = chapterId;
          meta.questions.push(q);
          meta._map[q.i] = q;
          ch.qids.push(q.i);
        });
        meta.questions.sort((a,b) => String(a.i).localeCompare(String(b.i), 'en', {numeric:true}));
        // 章节内按题型顺序：单选 → 多选 → 判断 → 填空 → 简答 → 问答 → 病例 → 论述；同题型按题号。
        ch.qids.sort((a,b) => {
          const qa = meta._map[a], qb = meta._map[b];
          return (typeRank(qa && qa.t) - typeRank(qb && qb.t)) || String(a).localeCompare(String(b), 'en', {numeric:true});
        });
        ch.loaded = true;
        return ch;
      };
      const gzName = /\.js$/.test(ch.file) ? ch.file.replace(/\.js$/, '.json.gz') : ch.file;
      try{
        const resp = await fetch('data/subjects/' + gzName + '?v=' + version + '&ch=' + encodeURIComponent(chapterId), {cache:'force-cache'});
        if(!resp.ok) throw new Error('压缩章节加载失败: ' + gzName);
        const bytes = new Uint8Array(await resp.arrayBuffer());
        let text;
        try{ text = window.pako.ungzip(bytes, {toText:true}); }
        catch(_){ text = new TextDecoder().decode(bytes); }
        return apply(JSON.parse(text));
      }catch(err){
        return await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'data/subjects/' + ch.file + '?v=' + version + '&ch=' + encodeURIComponent(chapterId);
          script.async = true;
          script.onload = () => {
            const payload = (window.HY_CH || {})[key];
            if(!payload) return reject(new Error('章节数据为空: ' + chapterId));
            delete window.HY_CH[key];
            try{ resolve(apply(payload)); }catch(e){ reject(e); }
          };
          script.onerror = () => reject(new Error('章节加载失败: ' + ch.file));
          document.head.appendChild(script);
        });
      }
    })();
    this._chapterPending[key] = p;
    p.then(() => { if(self._chapterPending) delete self._chapterPending[key]; },
           () => { if(self._chapterPending) delete self._chapterPending[key]; });
    return p;
  },

  /* 整科加载：顺序/随机/考试/搜索等确实需要全科时调用 */
  async loadAll(id){
    const meta = await this.loadSubjectMeta(id);
    if(meta._allLoaded) return meta;
    const self = this;
    if(meta._allPending) return meta._allPending;
    meta._allPending = (async () => {
      const queue = meta.chapters.slice();
      const workers = Math.min(4, queue.length);
      const runWorker = async () => {
        while(queue.length){
          const ch = queue.shift();
          if(!ch) return;
          await self.loadChapter(id, ch.id);
        }
      };
      await Promise.all(Array.from({length:workers}, runWorker));
      meta._allLoaded = true;
      return meta;
    })();
    const p = meta._allPending;
    p.then(() => { delete meta._allPending; }, () => { delete meta._allPending; });
    return p;
  },

  async loadSubject(id){
    const s = this.subjects[id];
    if(s && s._allLoaded){ this.touch(id); return s; }
    const full = await this.loadAll(id);
    this.subjects[id] = full;
    this.touch(id);
    return full;
  },

  touch(id){
    const i = this.order.indexOf(id);
    if(i >= 0) this.order.splice(i,1);
    this.order.push(id);
    while(this.order.length > this.maxCache){
      const old = this.order.shift();
      delete this.subjects[old];
      if(this.metaCache) delete this.metaCache[old];
      // 同步释放全局脚本对象，避免全库搜索时内存持续累积
      if(window.HY_DATA) delete window.HY_DATA[old];
    }
  },

  unloadSubject(id){
    if(this.metaCache) delete this.metaCache[id];
    if(this.subjects) delete this.subjects[id];
    if(this.order){ const i=this.order.indexOf(id); if(i>=0) this.order.splice(i,1); }
    if(window.HY_DATA) delete window.HY_DATA[id];
  },

  get(id){ return this.subjects[id]; },

  async question(subjectId, qid){
    const s = this.subjects[subjectId] || await this.loadSubject(subjectId);
    return s._map[this.resolveQid(qid)];
  },

  chapter(subjectId, chapterId){
    const s = this.subjects[subjectId];
    if(!s) return null;
    return s.chapters.find(c => c.id === chapterId) || null;
  },

  searchSubject(subject, query, limit){
    const q = String(query || '').trim().toLowerCase();
    if(!q) return [];
    const out = [];
    for(const item of subject.questions){
      const hay = (item.s + ' ' + (item.o || []).map(o => o[1]).join(' ') + ' ' + (item.at || '') + ' ' + (item.an || '')).toLowerCase();
      if(hay.indexOf(q) >= 0){
        out.push(item);
        if(out.length >= (limit || 50)) break;
      }
    }
    return out;
  },

  /* 全库题干索引：只用于搜索页，不参与首页加载；首次全库搜索时按需加载 */
  loadSearchStems(){
    if(window.HY_SEARCH_STEMS) return Promise.resolve(window.HY_SEARCH_STEMS);
    if(this._searchStemsPending) return this._searchStemsPending;
    const self = this;
    this._searchStemsPending = fetch('data/search_stems.json.gz?v=' + encodeURIComponent((self.manifest && self.manifest.version) || ''), {cache:'force-cache'})
      .then(r => { if(!r.ok) throw new Error('搜索索引加载失败'); return r.arrayBuffer(); })
      .then(buf => {
        let bytes;
        if(window.pako && pako.inflate) bytes = pako.inflate(new Uint8Array(buf));
        else throw new Error('缺少解压库');
        const text = new TextDecoder().decode(bytes);
        const rows = JSON.parse(text);
        if(!Array.isArray(rows) || !rows.length) throw new Error('搜索索引为空');
        window.HY_SEARCH_STEMS = rows;
        return rows;
      });
    this._searchStemsPending.then(() => { delete self._searchStemsPending; }, () => { delete self._searchStemsPending; });
    return this._searchStemsPending;
  },

  searchStems(query, limit, onlySubjectId){
    const q = String(query || '').trim().toLowerCase();
    if(!q || !window.HY_SEARCH_STEMS) return [];
    const onlySet = Array.isArray(onlySubjectId) ? new Set(onlySubjectId) : null;
    const rows = window.HY_SEARCH_STEMS;
    const matches = [];
    for(let i=0;i<rows.length;i++){
      const row = rows[i];
      if(onlySubjectId){
        if(onlySet){ if(!onlySet.has(row[0])) continue; }
        else if(row[0] !== onlySubjectId) continue;
      }
      const stem = String(row[4] || '');
      const low = stem.toLowerCase();
      const at = low.indexOf(q);
      if(at < 0) continue;
      // 全库搜索按相关度排序：完全匹配、前缀匹配优先，再按题干长度。
      let score = 200;
      if(low === q) score = 1000;
      else if(low.startsWith(q)) score = 600;
      score += Math.max(0, 60 - low.length / 10);
      matches.push({ row, at, score });
    }
    matches.sort((a,b) => (b.score - a.score) || (a.at - b.at) || (a.row[1] < b.row[1] ? -1 : 1));
    const out = matches.slice(0, limit || 300).map(({row}) => {
      const m = this.subjectMeta(row[0]) || {};
      return { subjectId:row[0], subjectName:m.name || row[0], q:{ i:row[1], ch:row[2], t:row[3], s:row[4], src:row[5] ? [row[5]] : [] } };
    });
    return out;
  },

  async searchSubjectChapters(subjectId, query, limit, onProgress){
    const q = String(query || '').trim().toLowerCase();
    if(!q) return [];
    const meta = await this.loadSubjectMeta(subjectId);
    const out = [];
    for(const ch of (meta.chapters || [])){
      const payload = await this.loadChapter(subjectId, ch.id);
      if(!payload || !payload.qids) continue;
      for(const qid of payload.qids){
        const item = meta._map[qid];
        if(!item) continue;
        const hay = (item.s + ' ' + (item.o || []).map(o => o[1]).join(' ') + ' ' + (item.at || '') + ' ' + (item.an || '')).toLowerCase();
        if(hay.indexOf(q) >= 0){
          out.push(item);
          if(out.length >= (limit || 50)) return out;
        }
      }
      if(onProgress) onProgress(ch, meta.chapters.length);
    }
    return out;
  },

  async searchAllChapters(query, limitPerSubject, onProgress){
    const metas = this.manifest.subjects;
    const results = [];
    for(let i=0; i<metas.length; i++){
      const m = metas[i];
      if(onProgress) onProgress(i+1, metas.length, m.name);
      try{
        const r = await this.searchSubjectChapters(m.id, query, limitPerSubject || 10);
        r.forEach(q => results.push({ subjectId: m.id, subjectName: m.name, q }));
      }catch(e){}
    }
    return results;
  },

  async searchAll(query, limitPerSubject, onProgress){
    const metas = this.manifest.subjects;
    const results = [];
    for(let i=0; i<metas.length; i++){
      const m = metas[i];
      if(onProgress) onProgress(i+1, metas.length, m.name);
      try{
        const s = await this.loadSubject(m.id);
        const r = this.searchSubject(s, query, limitPerSubject || 10);
        r.forEach(q => results.push({ subjectId: m.id, subjectName: m.name, q }));
      }catch(e){}
    }
    return results;
  },

  progressMap(list){
    const m = {};
    (list || []).forEach(p => m[p.qid] = p);
    return m;
  },

  subjectStats(subject, pmap){
    let done = 0, ok = 0, bad = 0, pending = 0;
    const total = subject.count != null ? subject.count : ((subject.questions || []).length);
    for(const p of Object.values(pmap || {})){
      if(p && p.subjectId === subject.id){
        done++;
        if(p.status === 'ok') ok++;
        else if(p.status === 'bad') bad++;
        else pending++;
      }
    }
    return { total, done, ok, bad, pending,
      rate: (ok + bad) ? ok / (ok + bad) : 0, progress: total ? done / total : 0 };
  },

  chapterStats(chapter, subject, pmap){
    let done = 0, ok = 0, bad = 0, pending = 0;
    const total = chapter.count != null ? chapter.count : ((chapter.qids || []).length);
    const count = p => {
      done++;
      if(p.status === 'ok') ok++;
      else if(p.status === 'bad') bad++;
      else pending++;
    };
    if(chapter.qids && chapter.qids.length){
      for(const qid of chapter.qids){
        const p = pmap[qid];
        if(p) count(p);
      }
    }else{
      for(const p of Object.values(pmap || {})){
        if(p && p.subjectId === subject.id && p.chapterId === chapter.id) count(p);
      }
    }
    return { total, done, ok, bad, pending,
      rate: (ok + bad) ? ok / (ok + bad) : 0, progress: total ? done / total : 0 };
  },

  randomQuestions(subject, n, filter){
    let pool = subject.questions;
    if(filter) pool = pool.filter(filter);
    return U.shuffle(pool).slice(0, n);
  },

  typeName(t){
    return ({ single:'单选题', multiple:'多选题', judge:'判断题', blank:'填空题',
      term:'名词解释', short:'简答题', essay:'论述题', qa:'问答题', case:'病例分析', banked:'选词填空' })[t] || '题目';
  },

  typeShort(t){
    return ({ single:'单选', multiple:'多选', judge:'判断', blank:'填空',
      term:'名词', short:'简答', essay:'论述', qa:'问答', case:'病例', banked:'选词' })[t] || '题';
  },

  totalCount(){
    if(!this.manifest) this.init();
    return this.manifest.total;
  }
};

})();
