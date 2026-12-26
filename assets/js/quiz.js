/* ============================================================
   quiz.js · 答题引擎（7 种题型 / 判分 / 解析 / 答题卡）
   ============================================================ */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const U = HY.util, ui = HY.ui;
const STUDY_GROUP = '1106157333';

function cleanUnbalancedMath(text){
  let s = String(text == null ? '' : text);
  const pairs = (s.match(/\$\$/g) || []).length;
  const singles = (s.match(/\$/g) || []).length - pairs * 2;
  if(pairs % 2 === 0 && singles % 2 === 0) return s;
  s = s.replace(/\$\$/g, '').replace(/\$/g, '');
  s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)/g, '($1)/($2)');
  s = s.replace(/\\[a-zA-Z]+/g, '')
       .replace(/[{}\\]/g, '')
       .replace(/[_^]/g, '');
  return s;
}

const quiz = HY.quiz = {
  s: null,
  subject: null,
  meta: null,
  index: 0,
  answers: {},
  startedAt: 0,
  elapsed: 0,
  tick: null,
  lastEnter: 0,
  finished: false,
  _lock: false,
  _autoTimer: null,

  /* ---------- 创建会话 ---------- */
  async start(config){
    // config: {mode, subjectId, chapterId, qids, title, limit, exam}
    let subject;
    if(config.chapterId){
      subject = await HY.data.loadSubjectMeta(config.subjectId);
    }else{
      subject = await HY.data.loadSubject(config.subjectId);
    }
    let qids = config.qids;
    if(!qids){
      if(config.chapterId){
        const ch = await HY.data.loadChapter(config.subjectId, config.chapterId);
        qids = ch ? ch.qids.slice() : [];
      }else{
        // 全科顺序练习：按章节顺序展开，每个章节内部已按“选择→判断→填空→大题”排序。
        qids = subject.chapters.flatMap(ch => ch.qids);
        if(qids.length !== subject.questions.length) qids = subject.questions.map(q => q.i);
      }
    }
    qids = HY.data.resolveQids(qids);
    if(config.qids && !config.chapterId && subject._map){
      qids = qids.filter(qid => subject._map[qid]);
    }
    if(config.limit && qids.length > config.limit){
      qids = U.shuffle(qids).slice(0, config.limit);
    }
    if(config.shuffle) qids = U.shuffle(qids);
    if(!qids.length){ ui.toast('该范围没有题目'); return null; }

    const s = {
      id: U.uid(),
      mode: config.mode || 'chapter',
      subjectId: config.subjectId,
      subjectName: subject.name,
      chapterId: config.chapterId || '',
      title: config.title || subject.name,
      qids,
      index: 0,
      answers: {},
      startedAt: Date.now(),
      updatedAt: Date.now(),
      elapsedMs: 0,
      finished: false,
      config: {
        judgeMode: config.judgeMode || HY.settings.get('judgeMode'),
        autoNext: config.autoNext != null ? config.autoNext : HY.settings.get('autoNext'),
        exam: !!config.exam,
        timeLimit: config.timeLimit || 0,
        showAnalysis: config.showAnalysis !== false,
        recite: !!config.recite
      }
    };
    await HY.sessions.save(s);
    return s;
  },

  /* 找到该科目尚未完成的顺序练习会话。
     mode=subject 且没有指定章节/题单时，视为“整科顺序练习”；背题模式单独匹配。
     重新进入顺序练习应打开这条会话，而不是新建 index=0 的会话。 */
  async findSequential(subjectId, recite){
    if(!subjectId) return null;
    const wantRecite = !!recite;
    const all = await HY.sessions.all();
    return all.filter(s => {
      if(s.finished || s.mode !== 'subject' || s.chapterId) return false;
      if(s.subjectId !== subjectId || !Array.isArray(s.qids) || !s.qids.length) return false;
      const cfg = s.config || {};
      if(cfg.exam) return false;
      return !!cfg.recite === wantRecite;
    }).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0] || null;
  },

  /* ---------- 打开会话 ---------- */
  async open(sessionId){
    const s = await HY.sessions.get(sessionId);
    if(!s){ ui.toast('练习记录不存在'); U.go('practice'); return false; }
    // 旧版会话可能没有 config 字段，恢复时补齐默认值并回写，避免计时器读取 timeLimit 报错
    s.config = Object.assign({
      judgeMode: HY.settings.get('judgeMode'),
      autoNext: HY.settings.get('autoNext'),
      exam: false,
      timeLimit: 0,
      showAnalysis: true,
      recite: false
    }, s.config || {});
    s.qids = HY.data.resolveQids(s.qids || []);
    if(!s.qids.length){
      ui.toast('这份练习的题目已合并，请重新选择章节练习');
      U.go('practice');
      return false;
    }
    // 旧会话迁移与首页继续卡渲染可能并发：点击时 repairOrphans 尚未补 subjectId。
    // 从题号前缀兜底推断科目，避免打开旧会话时报“未知科目: undefined”。
    if(!s.subjectId || !HY.data.subjectMeta(s.subjectId)){
      const inferred = HY.data.subjectOfQid(s.qids[0]);
      if(inferred){
        s.subjectId = inferred;
        const meta = HY.data.subjectMeta(inferred);
        if(meta && !s.subjectName) s.subjectName = meta.name;
        await HY.sessions.save(s);
      }
    }
    if(!s.subjectId){
      ui.toast('练习记录缺少科目信息，请重新选择章节练习');
      U.go('practice');
      return false;
    }
    // 旧格式会话可能保留了 subjectId 但缺少 subjectName；补齐后再渲染，避免标题下科目名为空。
    const metaNow = HY.data.subjectMeta(s.subjectId);
    if(metaNow && (!s.subjectName || s.subjectName === 'undefined')){
      s.subjectName = metaNow.name;
      await HY.sessions.save(s);
    }
    const answerAlias = window.HY_QID_ALIAS || {};
    const normalizedAnswers = {};
    Object.keys(s.answers || {}).forEach(key => {
      const nk = answerAlias[key] || key;
      if(!(nk in normalizedAnswers)) normalizedAnswers[nk] = s.answers[key];
    });
    s.answers = normalizedAnswers;
    await HY.sessions.save(s);
    this.s = s;
    this._lock = false;
    this.answers = s.answers || {};
    this.index = Math.min(s.index || 0, Math.max(0, s.qids.length - 1));
    this.elapsed = s.elapsedMs || 0;
    this.startedAt = s.startedAt;
    this.finished = s.finished;
    this.reviewMode = !!s.finished;
    if(s.chapterId){
      try{
        this.subject = await HY.data.loadSubjectMeta(s.subjectId);
        await HY.data.loadChapter(s.subjectId, s.chapterId);
      }catch(e){
        this.subject = await HY.data.loadSubject(s.subjectId);
      }
      // 旧版会话的 chapterId 可能指向拆分前的伪章节；缺题时回退整科
      if((s.qids || []).some(qid => !(this.subject._map || {})[qid])){
        this.subject = await HY.data.loadSubject(s.subjectId);
      }
    }else{
      this.subject = await HY.data.loadSubject(s.subjectId);
    }
    // 过滤本轮去重后已不存在且没有别名的题号，避免答题卡出现空题
    const known = s.qids.filter(qid => (this.subject._map || {})[qid]);
    if(known.length !== s.qids.length){
      s.qids = known;
      this.index = Math.min(this.index, Math.max(0, known.length - 1));
      s.index = this.index;
      await HY.sessions.save(s);
    }
    // 旧会话的题号合并或跨章后，chapterId 可能仍指向旧章节，导致练习页标题显示错章。
    const actualChapters = Array.from(new Set(s.qids.map(qid => {
      const q = (this.subject._map || {})[qid];
      return q && q.ch;
    }).filter(Boolean)));
    if(s.chapterId && actualChapters.length && (actualChapters.length !== 1 || actualChapters[0] !== s.chapterId)){
      s.chapterId = actualChapters.length === 1 ? actualChapters[0] : '';
      // 旧会话跨章或章节合并后，标题也要同步；否则顶部仍显示旧章节名。
      if(s.mode === 'chapter'){
        if(s.chapterId){
          const chapterMeta = (this.subject.chapters || []).find(c => c.id === s.chapterId);
          s.title = (chapterMeta ? chapterMeta.name : s.chapterId) + ' · ' + s.subjectName;
        }else{
          s.title = s.subjectName;
        }
      }
      await HY.sessions.save(s);
    }
    if(!s.qids.length){
      ui.toast('这份练习的题目已合并，请重新选择章节练习');
      U.go('practice');
      return false;
    }
    this.meta = HY.data.subjectMeta(s.subjectId);
    this.renderShell();
    if(this.finished) this.renderFinish();
    else this.renderQuestion();
    this.startTick();
    return true;
  },

  /* ---------- 布局 ---------- */
  renderShell(){
    const s = this.s;
    const headTitle = String(s.title || '练习').split('·')[0].trim() || '练习';
    const root = document.getElementById('view');
    document.body.classList.add('practice-mode');

    root.innerHTML = `<div class="practice-page">
      <div class="practice-top">
        <button class="p-back" id="pBack" aria-label="退出练习">✕</button>
        <div class="p-title"><h2>${U.esc(headTitle)}</h2><p>${U.esc(s.subjectName)}${s.chapterId ? ' · ' + U.esc(this.chapterName()) : ''}</p></div>
        <span class="p-progress" id="pProgress">${this.index + 1} / ${s.qids.length}</span>
        <span class="p-timer" id="pTimer">00:00</span>
        <button class="p-fs-btn" id="pFullscreen" data-fullscreen-toggle aria-label="进入全屏" title="进入全屏" aria-pressed="false">
          <svg viewBox="0 0 24 24" class="ic-fs-enter" aria-hidden="true"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
          <svg viewBox="0 0 24 24" class="ic-fs-exit" aria-hidden="true"><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        </button>
        <button class="p-font-btn" id="pFont" aria-label="调整阅读字号" title="调整阅读字号"><span class="font-glyph">Aa</span></button>
        <button class="p-sheet-btn" id="pSheet">答题卡</button>
      </div>
      <div class="practice-body" id="pBody"><div class="practice-body-inner" id="pInner"></div></div>
      <div class="practice-actions" id="pActions"></div>
    </div>`;

    document.getElementById('pBack').onclick = () => this.exit();
    if(HY.fullscreen) HY.fullscreen.sync();
    const pFont = document.getElementById('pFont');
    if(pFont) pFont.onclick = () => HY.openFontSheet();
    document.getElementById('pSheet').onclick = () => this.openSheet();
    document.getElementById('pBody').addEventListener('scroll', () => {}, { passive:true });
    this.bindGestures();
  },

  chapterName(){
    if(!this.s || !this.s.chapterId) return '';
    const ch = this.subject && this.subject.chapters.find(c => c.id === this.s.chapterId);
    return ch ? ch.name : '';
  },

  startTick(){
    clearInterval(this.tick);
    const limit = ((this.s.config && this.s.config.timeLimit) || 0) * 60000;
    const update = () => {
      if(document.hidden) return;
      const ms = this.elapsed + (Date.now() - this.lastEnter);
      const el = document.getElementById('pTimer');
      if(el){
        if(limit){
          const left = Math.max(0, limit - (Date.now() - (this.s.startedAt || Date.now())));
          el.textContent = '剩 ' + U.fmtClock(left);
          el.style.display = HY.settings.get('showTimer') ? '' : 'none';
          if(left <= 0 && !this._timeout){ this._timeout = true; this.finish(); }
        }else{
          el.textContent = U.fmtClock(ms);
          el.style.display = HY.settings.get('showTimer') ? '' : 'none';
        }
      }
    };
    this.lastEnter = Date.now();
    update();
    this.tick = setInterval(update, 1000);
    document.addEventListener('visibilitychange', this._vis = () => {
      if(document.hidden){
        this.elapsed += Date.now() - this.lastEnter;
      }else{
        this.lastEnter = Date.now();
      }
    });
  },

  stopTick(){
    clearInterval(this.tick);
    if(this._vis) document.removeEventListener('visibilitychange', this._vis);
  },

  /* ---------- 当前题 ---------- */
  q(){ return this.subject._map[this.s.qids[this.index]]; },
  ans(qid){ return this.answers[qid] || (this.answers[qid] = { sel:[], text:'', submitted:false, correct:null, duration:0 }); },

  /* ---------- 渲染题目 ---------- */
  renderQuestion(){
    if(this.finished) return this.renderFinish();
    const q = this.q();
    if(!q) return this.renderFinish();
    const a = this.ans(q.i);
    const recite = !!(this.s.config && this.s.config.recite);
    const showA = recite ? Object.assign({}, a, {submitted:true, correct:null, sel:[]}) : a;
    const inner = document.getElementById('pInner');
    const pp = document.getElementById('pProgress');
    if(pp) pp.textContent = this.reviewMode ? '已交卷' : `${this.index + 1} / ${this.s.qids.length}`;
    const timerEl = document.getElementById('pTimer'); if(timerEl) timerEl.style.display = this.reviewMode ? 'none' : '';
    const sheetBtn = document.getElementById('pSheet'); if(sheetBtn) sheetBtn.style.display = '';
    const canRecite = !this.reviewMode && !(this.s.config && this.s.config.exam);

    inner.innerHTML = `<div class="q-col">
      <div class="q-meta">
        <span class="tag tag-primary">${HY.data.typeName(q.t)}</span>
        ${q.is && q.is.indexOf('图片答案') >= 0 ? '<span class="tag tag-warning">答案见图片</span>' : ''}
        ${q.as === 'manual' ? '<span class="tag tag-success">精编解析</span>' : (q.as === 'original' ? '<span class="tag tag-blue">原库解析</span>' : '')}
        ${recite ? '<span class="tag tag-success">背诵模式</span>' : ''}
        ${canRecite ? `<button class="q-mode ${recite ? 'on' : ''}" id="btnRecite" type="button" aria-pressed="${recite}" title="${recite ? '退出背题模式，恢复作答' : '切换到背题模式，直接查看答案与解析'}">${recite ? '退出背题' : '背题模式'}</button>` : ''}
      </div>
      <div class="q-stem">${this.formatStem(q.s)}</div>
      ${this.renderImages(q)}
      ${["single","multiple","judge","case","blank","banked","short","term","essay","qa"].includes(q.t) ? `<div id="answerArea">${this.renderAnswerArea(q, showA)}</div>` : ''}
      ${(recite || a.submitted || this.reviewMode) ? (this.s.config.exam && !this.reviewMode ? '<div class="analysis"><div class="analysis-head"><b><span class="dot warn"></span>已记录</b></div><div class="analysis-body"><p class="muted small">考试模式下不显示答案解析，交卷后可在成绩页回看。</p></div></div>' : this.renderAnalysis(q, showA)) : ''}
    </div><div class="a-col" id="analysisCol"></div>`;
    inner.classList.remove('has-analysis');

    this.renderActions(q, a);
    this.bindImageZoom();
    const modeBtn = document.getElementById('btnRecite');
    if(modeBtn) modeBtn.onclick = () => this.toggleRecite();
    if(!recite) this.bindAnswerEvents(q, a);
    this.bindAnalysisTools(q);
    this.lastEnter = Date.now();
    // 滚动到顶部
    const body = document.getElementById('pBody');
    if(body) body.scrollTop = 0;
    // 已答或背题模式：宽屏/横屏时把解析放到右侧，避免长页面反复滚动
    if(recite || a.submitted || this.reviewMode) this.afterSubmitUI(q, a);
    const skipBtn = document.getElementById('btnSkipImg');
    if(skipBtn) skipBtn.onclick = () => this.skipMissing();
    const foldBtn = document.getElementById('btnFoldAnalysis');
    if(foldBtn){
      foldBtn.onclick = () => {
        const body = document.querySelector('#pInner .analysis-body');
        if(!body) return;
        const folded = body.classList.toggle('folded');
        foldBtn.textContent = folded ? '展开解析' : '收起解析';
      };
    }
    if(HY.math) HY.math.renderIn(document.getElementById('pInner') || document.getElementById('view'));
  },

  formatStem(s){
    // 公式交给 KaTeX 渲染，这里只做转义与换行；未闭合的公式标记降级为可读文本
    return U.esc(cleanUnbalancedMath(s)).replace(/\n/g, '<br>');
  },

  allImagesMissing(q){
    return !!(q && q.im && q.im.length && q.im.every(u => U.imgMissing(u)));
  },

  skipMissing(){
    if(this.index < this.s.qids.length - 1) this.go(this.index + 1);
    else ui.toast('已是最后一题，可直接交卷');
  },

  renderImages(q){
    if(!q.im || !q.im.length){
      // 题干保留了来源里的【图片】占位，但原始题包没有任何图片映射；给出明确缺图提示，避免考生以为图片只是没刷出来。
      if(/【图片】|\[图片\]/.test(String(q.s || ''))) return `<div class="q-images"><span class="img-note">该题原图缺失，题干中的图片内容无法显示</span></div>`;
      return '';
    }
    return `<div class="q-images">${q.im.map((u, i) =>
      `<img src="${U.escAttr(U.imgSrc(u))}" alt="题目图片 ${i+1}" loading="lazy" decoding="async" data-zoom="${U.escAttr(U.imgSrc(u))}" onerror="this.onerror=null;this.style.display='none'">`
    ).join('')}<span class="img-note">点击图片可放大查看</span></div>`;
  },

  renderAnswerArea(q, a){
    if(!a || typeof a !== 'object') a = { sel:[], text:'', submitted:false, correct:null, duration:0 };
    // 旧版会话可能只记录 selected；统一成 sel 数组，避免旧记录打开后白屏
    if(!Array.isArray(a.sel)) a.sel = a.sel ? [a.sel] : (a.selected ? [a.selected] : []);
    const t = q.t;
    const disabled = a.submitted || this.reviewMode;
    if(t === 'single' || (t === 'case' && q.o.length && (q.a||[]).length)){
      return `<div class="options" data-type="single">${q.o.map(o => {
        const sel = a.sel.indexOf(o[0]) >= 0;
        let cls = 'option';
        if(a.submitted || this.reviewMode){
          if(q.a.indexOf(o[0]) >= 0) cls += ' correct';
          else if(sel) cls += ' wrong';
          cls += ' disabled';
        }else if(sel) cls += ' selected';
        return `<button class="${cls}" data-opt="${o[0]}">
          <span class="opt-key">${o[0]}</span>
          <span class="opt-text">${U.esc(o[1])}</span>
          ${a.submitted && q.a.indexOf(o[0]) >= 0 ? '<span class="opt-mark">✓</span>' : ''}
          ${a.submitted && sel && q.a.indexOf(o[0]) < 0 ? '<span class="opt-mark bad">✕</span>' : ''}
        </button>`;
      }).join('')}</div>`;
    }
    if(t === 'multiple'){
      return `<div class="options" data-type="multiple">${q.o.map(o => {
        const sel = a.sel.indexOf(o[0]) >= 0;
        let cls = 'option';
        if(a.submitted || this.reviewMode){
          if(q.a.indexOf(o[0]) >= 0) cls += ' correct';
          else if(sel) cls += ' wrong';
          cls += ' disabled';
        }else if(sel) cls += ' selected';
        return `<button class="${cls}" data-opt="${o[0]}">
          <span class="opt-key">${o[0]}</span>
          <span class="opt-text">${U.esc(o[1])}</span>
          ${a.submitted && q.a.indexOf(o[0]) >= 0 ? '<span class="opt-mark">✓</span>' : ''}
          ${a.submitted && sel && q.a.indexOf(o[0]) < 0 ? '<span class="opt-mark bad">✕</span>' : ''}
        </button>`;
      }).join('')}</div>
      ${a.submitted ? '' : `<div class="row" style="margin-top:12px"><span class="small muted">已选 ${a.sel.length} 项</span></div>`}`;
    }
    if(t === 'judge' || (q.o.length === 2 && /^(正确|错误|对|错|是|否)$/.test(q.o[0][1] + q.o[1][1]))){
      const opts = q.o.length >= 2 ? q.o : [['A','正确'],['B','错误']];
      return `<div class="judge-row">${opts.slice(0,2).map((o) => {
        const sel = a.sel.indexOf(o[0]) >= 0;
        let cls = 'judge-btn';
        if(a.submitted || this.reviewMode){
          if(q.a.indexOf(o[0]) >= 0) cls += ' correct';
          else if(sel) cls += ' wrong';
        }else if(sel) cls += ' selected';
        const mark = /^(正确|对|是)$/.test(String(o[1] || '').trim()) ? '✓' : '✕';
        return `<button class="${cls}" data-opt="${o[0]}">${mark} ${U.esc(o[1])}</button>`;
      }).join('')}</div>`;
    }
    if(t === 'blank'){
      const parts = splitBlankParts(q);
      const count = Math.max(1, Math.min(12, parts.length));
      const vals = (a.text || '').split('\u0001');
      return `<div class="blank-inputs" data-count="${count}">
        ${Array.from({length:count}).map((_,i)=>`<div class="blank-row"><span>第 ${i+1} 空</span>
          <input class="input blank-input" data-blank="${i}" value="${U.escAttr(vals[i]||'')}" ${disabled?'disabled':''} placeholder="请输入答案" autocomplete="off"></div>`).join('')}
      </div>`;
    }
    if(t === 'banked'){
      return this.renderBanked(q, a);
    }
    // 主观题
    return `<div class="subjective-box">
      ${a.submitted ? '' : `<p class="hint">主观题不自动判分。可先在心里作答，或写下要点，再对照参考答案理解。</p>
      <textarea class="textarea" id="subjInput" placeholder="可写下你的答案要点（选填，仅保存在本地）">${U.esc(a.text || '')}</textarea>`}
    </div>`;
  },

  renderBanked(q, a){
    const used = (a.text || '').split(',').filter(Boolean);
    const blanks = q.a.length || 10;
    const disabled = a.submitted;
    return `<div class="banked-wrap">
      <div class="banked-pool">${q.o.map(o => `<button class="banked-word ${used.indexOf(o[0])>=0?'used':''}" data-word="${o[0]}">${o[0]}. ${U.esc(o[1])}</button>`).join('')}</div>
      <div class="banked-blanks">
        ${Array.from({length:blanks}).map((_,i)=>{
          const k = used[i] || '';
          const word = k ? (q.o.find(o=>o[0]===k)||[])[1] : '';
          let cls = 'banked-slot' + (k?' filled':'');
          if(a.submitted){
            cls = 'banked-slot ' + (k === q.a[i] ? 'correct' : 'wrong');
          }
          return `<div class="banked-line"><span style="width:44px;color:var(--text-3)">第 ${i+1} 空</span>
            <button class="${cls}" data-slot="${i}">${k ? k + '. ' + U.esc(word) : '点击选词'}</button>
            ${a.submitted && k !== q.a[i] ? `<span class="small" style="color:var(--danger)">正确：${q.a[i]}</span>` : ''}
          </div>`;
        }).join('')}
      </div>
    </div>`;
  },

  /* ---------- 事件 ---------- */
  bindAnswerEvents(q, a){
    if(a.submitted || this.reviewMode) return;
    const area = document.getElementById('answerArea');
    if(!area) return;
    const opts = area.querySelectorAll('[data-opt]');
    opts.forEach(el => {
      el.onclick = () => {
        const key = el.dataset.opt;
        if(q.t === 'multiple'){
          const i = a.sel.indexOf(key);
          if(i >= 0) a.sel.splice(i,1); else a.sel.push(key);
          this.saveDraft();
          this.renderQuestion();
        } else {
          a.sel = [key];
          if(isImmediate(q)){
            this.submit();
          } else {
            this.saveDraft();
            this.renderQuestion();
          }
        }
      };
    });
    // 填空输入
    area.querySelectorAll('.blank-input').forEach(inp => {
      inp.oninput = () => {
        const arr = [];
        area.querySelectorAll('.blank-input').forEach(x => arr.push(x.value));
        a.text = arr.join('\u0001');
        this.scheduleDraftSave();
      };
    });
    // 主观
    const subj = area.querySelector('#subjInput');
    if(subj) subj.oninput = () => { a.text = subj.value; this.scheduleDraftSave(); };
    // 选词
    let picked = null;
    area.querySelectorAll('[data-word]').forEach(el => {
      el.onclick = () => {
        if(a.submitted) return;
        picked = el.dataset.word;
        area.querySelectorAll('[data-word]').forEach(x => x.classList.remove('selected'));
        el.classList.add('selected');
        ui.toast('已选 ' + picked + '，点击空位填入');
      };
    });
    area.querySelectorAll('[data-slot]').forEach(el => {
      el.onclick = () => {
        if(a.submitted) return;
        const idx = +el.dataset.slot;
        if(!picked) return;
        const arr = (a.text || '').split(',');
        // 若该词已用于其他空，先移除
        for(let i=0;i<arr.length;i++) if(arr[i] === picked) arr[i] = '';
        arr[idx] = picked;
        a.text = arr.join(',');
        picked = null;
        this.saveDraft();
        this.renderQuestion();
      };
    });
  },

  bindGestures(){
    const body = document.getElementById('pBody');
    if(!body) return;
    let sx = 0, sy = 0, tracking = false;
    body.addEventListener('touchstart', e => {
      if(e.touches.length !== 1) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; tracking = true;
    }, { passive:true });
    body.addEventListener('touchend', e => {
      if(!tracking) return;
      tracking = false;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if(Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.5){
        if(dx < 0) this.go(this.index + 1);
        else this.go(this.index - 1);
      }
    }, { passive:true });
  },

  /* ---------- 提交 ---------- */
  async submit(){
    const q = this.q();
    if(!q) return;
    const a = this.ans(q.i);
    if(a.submitted) return;

    if(q.t === 'multiple' && !a.sel.length){ ui.toast('请先选择答案'); return; }
    if(q.t === 'single' && !a.sel.length){ ui.toast('请先选择答案'); return; }
    if(q.t === 'judge' && !a.sel.length){ ui.toast('请先选择答案'); return; }
    if(q.t === 'banked'){
      const arr = (a.text || '').split(',');
      if(arr.filter(Boolean).length < (q.a.length || 10)){ ui.toast('还有空位未填'); return; }
    }
    if(q.t === 'blank'){
      const vals = (a.text || '').split('\u0001');
      if(!vals.some(v => v.trim())){ ui.toast('请先填写答案'); return; }
    }
    // 病例题没有选项、或选项未形成有效答案时按主观自测处理，不能误判为“回答错误”
    if(q.t === 'case' && (!q.o.length || !(q.a||[]).length)){
      a.submitted = true;
      a.correct = null;
      a.duration = (a.duration || 0) + (Date.now() - this.lastEnter);
      try{ await this.saveAnswer(q, a, null); }catch(err){ console.error('saveAnswer failed', err); }
      this.renderQuestion();
      return;
    }

    if(this._lock === q.i) return;
    this._lock = q.i;
    setTimeout(()=>{ if(this._lock === q.i) this._lock = false; }, 300);
    if(HY.settings.get('sound')) warmAudio();
    a.submitted = true;
    let correct = false;
    if(q.t === 'single' || (q.t === 'case' && q.o.length && (q.a||[]).length) || q.t === 'judge'){
      correct = a.sel.length === 1 && q.a.indexOf(a.sel[0]) >= 0;
    } else if(q.t === 'multiple'){
      const sorted = a.sel.slice().sort();
      const target = q.a.slice().sort();
      correct = sorted.length === target.length && sorted.every((x,i)=>x === target[i]);
    } else if(q.t === 'blank'){
      const target = splitBlankParts(q)
        .map(part => String(part).split(/[;；]/).map(x => norm(x)).filter(Boolean))
        .filter(group => group.length);
      const vals = (a.text || '').split('\u0001').map(x=>norm(x));
      const n = Math.max(target.length, vals.length);
      let ok = 0;
      for(let i=0;i<n;i++) if(target[i] && vals[i] && target[i].some(x => x === vals[i])) ok++;
      correct = ok === Math.max(1, target.length);
      a._blankOk = ok; a._blankTotal = Math.max(1, target.length);
    } else if(q.t === 'banked'){
      const arr = (a.text || '').split(',');
      correct = (q.a || []).every((k,i) => arr[i] === k);
    } else {
      // 主观题：提交不判分，等自评；仍记录作答与停留时长
      a.correct = null;
      a.duration = (a.duration || 0) + (Date.now() - this.lastEnter);
      try{ await this.saveAnswer(q, a, null); }catch(err){ console.error('saveAnswer failed', err); }
      this.renderQuestion();
      return;
    }
    a.correct = correct;
    const dur = Date.now() - this.lastEnter;
    a.duration = (a.duration || 0) + dur;
    try{ await this.saveAnswer(q, a, correct); }catch(err){ console.error('saveAnswer failed', err); }
    this.renderQuestion();
    if(HY.settings.get('sound')) beep(correct);
    if(correct && this.s.config.autoNext && this.index < this.s.qids.length - 1){
      this.clearAutoNext();
      this._autoTimer = setTimeout(()=>{
        this._autoTimer = null;
        if(!this.finished && !this.reviewMode && this.index < this.s.qids.length - 1) this.go(this.index + 1);
      }, 900);
    }
  },

  async saveAnswer(q, a, correct){
    this.answers[q.i] = a;
    this.s.answers = this.answers;
    this.s.index = this.index;
    await HY.sessions.save(this.s);
    await HY.progress.record(q, this.s.subjectId, q.ch, { correct, answer:a.sel, duration:a.duration || 0 });
    if(correct === false){
      await HY.wrongbook.add(q, this.s.subjectId, q.ch);
    }else if(correct === true){
      await HY.wrongbook.markCorrect(q.i);
    }
  },

  /* ---------- 提交后 UI ---------- */
  afterSubmitUI(q, a){
    // 让解析出现在右侧（横屏）或下方
    const landscape = window.matchMedia('(max-width:1000px) and (max-height:560px) and (orientation: landscape)').matches;
    const wide = window.innerWidth >= 1100;
    const col = document.getElementById('analysisCol');
    const ana = document.querySelector('#pInner .q-col > .analysis');
    if((landscape || wide) && col && ana){
      col.appendChild(ana);
      const body = document.getElementById('pInner');
      if(body) body.classList.add('has-analysis');
    }
    // 底部按钮变为下一题
    this.renderActions(q, a);
  },

  formatAnalysis(text){
    return U.esc(cleanUnbalancedMath(text))
      .replace(/\n/g, '<br>')
      .replace(/【(答案|考点|解析|说明|分析|知识点|拓展)】/g, '<span class="an-tag">【$1】</span>');
  },

  renderKnowledgeLinks(q){
    const kl = q && q.kl;
    if(!kl || !Array.isArray(kl.links) || !kl.links.length) return '';
    const links = kl.links.map(l => {
      const point = U.esc(cleanUnbalancedMath(l.point || '相邻知识点'));
      const bridge = U.esc(cleanUnbalancedMath(l.bridge || ''));
      const hook = U.esc(cleanUnbalancedMath(l.hook || ''));
      const rel = U.esc(l.rel || '关联');
      return `<div class="kl-link">
        <span class="kl-rel" data-rel="${rel}">${rel}</span>
        <div class="kl-link-main">
          <b class="kl-point">${point}</b>
          ${bridge ? `<p class="kl-bridge">${bridge}</p>` : ''}
          ${hook ? `<span class="kl-hook">${hook}</span>` : ''}
        </div>
      </div>`;
    }).join('');
    const core = U.esc(cleanUnbalancedMath(kl.core || ''));
    const chain = U.esc(cleanUnbalancedMath(kl.chain || ''));
    const trap = U.esc(cleanUnbalancedMath(kl.trap || ''));
    return `<details class="kl-card">
      <summary>
        <span class="kl-badge">知识串联</span>
        <span class="kl-summary">${core || '把本题放回知识链'}</span>
        <span class="kl-count">${kl.links.length} 个连接</span>
      </summary>
      <div class="kl-body">
        ${core ? `<div class="kl-core"><span class="kl-label">核心结论</span><b>${core}</b></div>` : ''}
        <div class="kl-links">${links}</div>
        ${chain ? `<div class="kl-chain"><span class="kl-label">链条</span>${chain}</div>` : ''}
        ${trap ? `<div class="kl-trap"><span class="kl-label">易错边界</span>${trap}</div>` : ''}
      </div>
    </details>`;
  },

  renderDisputeNotice(q){
    const ql = window.HY_QUALITY_INDEX;
    const d = ql && ql.disputes && ql.disputes[String(q.i || '')];
    if(!d) return '';
    return `<div class="quality-dispute"><span class="qd-badge">口径争议</span><p>${U.esc(d.reason || '不同教材或指南口径存在差异，本站保留原答案。')}</p></div>`;
  },

  renderAnalysisBrief(q){
    const kl = q && q.kl;
    const core = kl && kl.core ? cleanUnbalancedMath(kl.core).trim() : '';
    if(!core || core.length < 12) return '';
    if(/以下哪项|下列哪项|正确的是|错误的是|本题考查|本题问/.test(core)) return '';
    const stem = cleanUnbalancedMath(q.s || '').replace(/[\s，。；：、,.;:!?！？（）()]/g, '');
    const brief = core.replace(/[\s，。；：、,.;:!?！？（）()]/g, '');
    if(stem.length >= 8 && (brief.startsWith(stem.slice(0, Math.min(18, stem.length))) || stem.startsWith(brief.slice(0, Math.min(18, brief.length))))) return '';
    return `<div class="an-brief"><span class="an-brief-label">一句话结论</span><p>${U.esc(core)}</p></div>`;
  },

  renderAnalysis(q, a){
    const correct = a.correct === true;
    const recite = !!(this.s.config && this.s.config.recite);
    const unanswered = !a.submitted;
    const headDot = recite ? '' : ((unanswered || a.correct === null) ? 'warn' : (correct ? '' : 'bad'));
    const headText = recite ? '答案与解析' : (unanswered ? '参考答案与解析' : (a.correct === null ? '已记录 · 参考答案与解析' : (correct ? '回答正确' : '回答错误')));
    const yourRaw = a.sel && a.sel.length ? a.sel.join('') : '';
    const your = q.t==='judge' ? (a.sel && a.sel.length ? (((q.o||[]).find(o=>o[0]===a.sel[0])||[])[1] || '') : '') : yourRaw;
    const right = (q.a || []).join('');
    const subjective = ['blank','banked','short','term','essay','qa'].includes(q.t) || (q.t==='case' && (!q.o || !q.o.length || !(q.a || []).length));
    const subjectiveAnswer = q.t==='blank' ? blankAnswerDisplay(q) : q.at;
    return `<div class="analysis">
      <div class="analysis-head"><b><span class="dot ${headDot}"></span>${headText}</b>
        <span class="small muted">${a.duration ? '用时 ' + U.fmtTime(a.duration) : ''}</span>
        <button class="analysis-fold" id="btnFoldAnalysis" type="button">收起解析</button></div>
      <div class="analysis-body">
        ${(q.t==='single'||q.t==='multiple'||q.t==='judge'||q.t==='case') ? `
          <div class="ans-line"><span class="lbl">正确答案</span><span class="val">${U.esc(q.t==='judge' ? (q.at || '正确') : (right || q.at || '见图片'))}</span></div>
          ${your ? `<div class="ans-line"><span class="lbl">你的答案</span><span class="val ${correct?'':'bad'}">${U.esc(your)}</span></div>` : ''}
        ` : ''}
        ${subjective && subjectiveAnswer ? `<div class="ans-line"><span class="lbl">参考答案</span><span class="val">${U.esc(subjectiveAnswer).replace(/\n/g,'<br>')}</span></div>` : ''}
        ${q.t==='blank' && a._blankTotal ? `<p class="small">填空正确 ${a._blankOk||0} / ${a._blankTotal}</p>` : ''}
        ${this.renderDisputeNotice(q)}
        ${this.renderAnalysisBrief(q)}
        <div style="margin-top:6px" class="analysis-text">${this.formatAnalysis((q.t==='blank' ? String(q.an||'').replace(/\|/g,'；') : (q.an||'')).replace(/^【答案】[\s\S]*?【解析】/, '【解析】').replace(/^【答案】[^。]*。/, '【解析】').replace(/^答案：[^。]*。/, '').replace(/^(【解析】)?\s*正确(项|选项)?(为|是)[：:]?[A-E]+。?/, ''))}</div>
        ${this.renderKnowledgeLinks(q)}
      </div>
      <div class="analysis-tools">
        <button class="btn btn-ghost" id="btnCopyQ" type="button">复制题目</button>
        <button class="btn btn-ghost" id="btnReportQ" type="button" aria-label="扫码纠错">纠错</button>
      </div>
      <div class="kp-tags">
        <span class="tag tag-primary">${HY.data.typeName(q.t)}</span>
        <span class="tag">${U.esc(this.s.subjectName)}</span>
        ${this.chapterName() ? `<span class="tag">${U.esc(this.chapterName())}</span>` : ''}
        <span class="tag tag-qid">${U.esc(q.i)}</span>
        
      </div>
      <div class="analysis-group-footer"><span>学习交流群</span><b>${STUDY_GROUP}</b></div>
    </div>`;
  },

  async toggleRecite(){
    if(!this.s || this.reviewMode) return;
    if(this.s.config && this.s.config.exam){ ui.toast('考试模式不支持背题模式'); return; }
    this.s.config = this.s.config || {};
    this.s.config.recite = !this.s.config.recite;
    this.s.answers = this.answers;
    this.s.index = this.index;
    await HY.sessions.save(this.s);
    this.renderQuestion();
    ui.toast(this.s.config.recite ? '已进入背题模式：答案与解析直接显示' : '已退出背题模式：恢复作答');
  },

  renderActions(q, a){
    const bar = document.getElementById('pActions');
    if(!bar) return;
    if(this.s.config && this.s.config.recite){
      const isFav = this._favCache && this._favCache[q.i];
      const marked = this._markCache && this._markCache[q.i];
      bar.innerHTML = `<div class="pa-left">
          <button class="icon-act ${isFav?'on':''}" id="btnFav" title="收藏" aria-label="收藏">${isFav?'★':'☆'}</button>
          <button class="icon-act ${marked?'on':''}" id="btnMark" title="标记" aria-label="标记">⚑</button>
        </div>
        <div class="pa-mid"><button class="btn btn-ghost" id="btnPrev" ${this.index===0?'disabled':''}>上一题</button><button class="btn btn-primary" id="btnNext">${this.index===this.s.qids.length-1?'完成背诵':'下一题'}</button></div>
        <div class="pa-right"><button class="icon-act" id="btnSheet2" title="答题卡" aria-label="答题卡">▦</button></div>`;
      const prev=document.getElementById('btnPrev'); if(prev) prev.onclick=()=>this.go(this.index-1);
      const next=document.getElementById('btnNext'); if(next) next.onclick=()=>{ if(this.index===this.s.qids.length-1){ this.finish(); } else this.go(this.index+1); };
      const sheet2=document.getElementById('btnSheet2'); if(sheet2) sheet2.onclick=()=>this.openSheet();
      const fav=document.getElementById('btnFav'); if(fav) fav.onclick=async()=>{
        const on=await HY.fav.toggle(q.i,this.s.subjectId,this.s.subjectName,q);
        this._favCache=this._favCache||{}; this._favCache[q.i]=on;
        ui.toast(on?'已加入收藏':'已取消收藏'); this.renderActions(q,a);
      };
      const mark=document.getElementById('btnMark'); if(mark) mark.onclick=async()=>{
        const cur=await HY.marks.get(q.i);
        const type=await HY.marks.toggle(q.i,cur?cur.type:'flag');
        this._markCache=this._markCache||{}; this._markCache[q.i]=type;
        ui.toast(type?'已标记为重点':'已取消标记'); this.renderActions(q,a);
      };
      return;
    }
    if(this.reviewMode){
      bar.innerHTML = `<div class="pa-left"><button class="icon-act" id="btnFav" title="收藏" aria-label="收藏">☆</button><button class="icon-act" id="btnMark" title="标记" aria-label="标记">⚑</button></div>
        <div class="pa-mid"><button class="btn btn-ghost" id="btnPrev" ${this.index===0?'disabled':''}>上一题</button><button class="btn btn-primary" id="btnNext">${this.index===this.s.qids.length-1?'返回成绩':'下一题'}</button></div>
        <div class="pa-right"><button class="icon-act" id="btnSheet2" title="答题卡" aria-label="答题卡">▦</button></div>`;
      const prev=document.getElementById('btnPrev'); if(prev) prev.onclick=()=>this.go(this.index-1);
      const next=document.getElementById('btnNext'); if(next) next.onclick=()=>{ if(this.index===this.s.qids.length-1){ this.finished=true; this.renderFinish(); } else this.go(this.index+1); };
      const sheet2=document.getElementById('btnSheet2'); if(sheet2) sheet2.onclick=()=>this.openSheet();
      return;
    }
    const isFav = this._favCache && this._favCache[q.i];
    const marked = this._markCache && this._markCache[q.i];
    const submitted = a.submitted;
    bar.innerHTML = `
      <div class="pa-left">
        <button class="icon-act ${isFav?'on':''}" id="btnFav" title="收藏" aria-label="收藏">${isFav?'★':'☆'}</button>
        <button class="icon-act ${marked?'on':''}" id="btnMark" title="标记" aria-label="标记">⚑</button>
        
      </div>
      <div class="pa-mid">
        <button class="btn btn-ghost" id="btnPrev" ${this.index===0?'disabled':''}>上一题</button>
        ${submitted ? `<button class="btn btn-primary" id="btnNext">${this.index===this.s.qids.length-1?'完成练习':'下一题'}</button>`
          : `<button class="btn btn-primary" id="btnSubmit2">${['essay','qa','term','short','case'].includes(q.t) ? '提交并查看参考答案' : '提交答案'}</button>`}
      </div>
      <div class="pa-right">
        <button class="icon-act" id="btnSheet2" title="答题卡" aria-label="答题卡">▦</button>
      </div>`;
    // 异步补充 fav/mark 状态
    Promise.all([HY.fav.has(q.i), HY.marks.get(q.i)]).then(([f,m])=>{
      this._favCache = this._favCache || {}; this._markCache = this._markCache || {};
      this._favCache[q.i] = f; this._markCache[q.i] = m ? m.type : null;
      const fb = document.getElementById('btnFav'); if(fb){ fb.classList.toggle('on', f); fb.textContent = f?'★':'☆'; }
      const mb = document.getElementById('btnMark'); if(mb){ mb.classList.toggle('on', !!m); }
    });
    const prev = document.getElementById('btnPrev'); if(prev) prev.onclick = () => this.go(this.index-1);
    const next = document.getElementById('btnNext'); if(next) next.onclick = async () => {
      if(this.index === this.s.qids.length - 1){
        if(await confirmFinish(this)) this.finish();
      }
      else this.go(this.index + 1);
    };
    const sub2 = document.getElementById('btnSubmit2'); if(sub2) sub2.onclick = () => this.submit();
    const sheet2 = document.getElementById('btnSheet2'); if(sheet2) sheet2.onclick = () => this.openSheet();
    const fav = document.getElementById('btnFav'); if(fav) fav.onclick = async () => {
      const on = await HY.fav.toggle(q.i, this.s.subjectId, this.s.subjectName, q);
      this._favCache[q.i] = on;
      ui.toast(on ? '已加入收藏' : '已取消收藏');
      this.renderActions(q, a);
    };
    const mark = document.getElementById('btnMark'); if(mark) mark.onclick = async () => {
      const cur = await HY.marks.get(q.i);
      const type = await HY.marks.toggle(q.i, cur ? cur.type : 'flag');
      this._markCache[q.i] = type;
      ui.toast(type ? '已标记为重点' : '已取消标记');
      this.renderActions(q, a);
    };
    const copy = document.getElementById('btnCopyQ'); if(copy) copy.onclick = () => this.copyQ(q);
    const report = document.getElementById('btnReportQ'); if(report) report.onclick = () => this.showFeedbackQR(q);
    // 图片放大
    this.bindImageZoom();
  },

  bindImageZoom(){
    document.querySelectorAll('#pInner [data-zoom]').forEach(img => {
      if(img.dataset.zoomBound) return;
      img.dataset.zoomBound = '1';
      img.onclick = () => ui.zoom(img.dataset.zoom, img.getBoundingClientRect().width);
    });
  },

  bindAnalysisTools(q){
    const copy = document.getElementById('btnCopyQ');
    if(copy) copy.onclick = () => this.copyQ(q);
    const report = document.getElementById('btnReportQ');
    if(report) report.onclick = () => this.showFeedbackQR(q);
  },

  showFeedbackQR(q){
    const subject = (this.s && this.s.subjectName) || (this.subject && this.subject.name) || '本科目';
    const m = ui.modal({
      title: '扫码纠错',
      html: `<div class="report-qr">
        <img src="assets/images/feedback-qr.png" alt="湖医刷题 Pro 纠错小程序二维码">
        <b>微信扫码进入纠错小程序</b>
        <p>当前题号 <code>${U.esc(q.i)}</code> · ${U.esc(subject)}</p>
        <p class="muted small">请把题号、题干和你的修改建议一起提交，方便定位。</p>
      </div>`,
      actions: `<button class="btn btn-ghost" data-act="copyid">复制题号</button>
        <button class="btn btn-primary" data-act="close">关闭</button>`
    });
    m.el.querySelector('[data-act="close"]').onclick = () => m.close();
    m.el.querySelector('[data-act="copyid"]').onclick = () => {
      const text = q.i;
      if(navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(text).then(() => ui.toast('题号已复制')).catch(() => ui.toast('复制失败'));
      }else{
        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
        try{ document.execCommand('copy'); ui.toast('题号已复制'); }catch(e){ ui.toast('复制失败'); }
        ta.remove();
      }
    };
    const img = m.el.querySelector('.report-qr img');
    if(img) img.onclick = () => ui.zoom('assets/images/feedback-qr.png', img.getBoundingClientRect().width);
  },

  /* ---------- 导航 ---------- */
  clearAutoNext(){
    if(this._autoTimer){
      clearTimeout(this._autoTimer);
      this._autoTimer = null;
    }
  },

  go(idx){
    if(idx < 0 || idx >= this.s.qids.length) return;
    this.clearAutoNext();
    this.saveElapsed();
    this.index = idx;
    this.s.index = idx;
    this.answers = this.s.answers || this.answers;
    HY.sessions.save(this.s);
    this.renderQuestion();
  },

  saveElapsed(){
    if(!this.s) return;
    const dt = Date.now() - this.lastEnter;
    if(dt > 0 && dt < 3600000){
      this.elapsed += dt;
      this.s.elapsedMs = this.elapsed;
      this.lastEnter = Date.now();
    }
  },

  /* 未提交草稿落库：刷新/关闭页面后仍能恢复当前题与已选内容 */
  saveDraft(){
    if(!this.s) return;
    this.s.answers = this.answers;
    this.s.index = this.index;
    HY.sessions.save(this.s).catch(err => console.warn('draft save', err));
  },
  scheduleDraftSave(){
    clearTimeout(this._draftTimer);
    this._draftTimer = setTimeout(()=>this.saveDraft(), 250);
  },

  async finish(){
    this.clearAutoNext();
    this.reviewMode = true;
    this.saveElapsed();
    this.s.elapsedMs = this.elapsed;
    this.s.finished = true;
    this.finished = true;
    await HY.sessions.save(this.s);
    this.renderFinish();
  },

  renderReciteFinish(){
    this.reviewMode = true;
    const pp = document.getElementById('pProgress'); if(pp) pp.textContent = '已背诵';
    const timer = document.getElementById('pTimer'); if(timer) timer.style.display = 'none';
    const sheetBtn = document.getElementById('pSheet'); if(sheetBtn) sheetBtn.style.display = 'none';
    const s = this.s;
    const root = document.getElementById('pInner');
    root.innerHTML = `<div style="grid-column:1/-1;width:100%;max-width:640px;margin:0 auto;padding-top:18px">
      <div class="card card-pad" style="text-align:center">
        <div style="display:flex;justify-content:center;margin-bottom:10px">${ui.ring(1, 96, {stroke:7})}</div>
        <h2 style="font-size:var(--card-title-lg);margin-bottom:6px">本轮背诵完成</h2>
        <p class="muted" style="font-size:var(--card-meta)">${U.esc(s.title)} · 共 ${s.qids.length} 题 · 用时 ${U.fmtTime(this.elapsed || 0)}</p>
        <div class="row" style="justify-content:center;margin-top:18px;flex-wrap:wrap">
          <button class="btn btn-primary" id="btnAgain">再背一次</button>
          <button class="btn btn-ghost" id="btnBackSub">返回科目</button>
          <button class="btn btn-ghost" id="btnBackLib">返回题库</button>
        </div>
      </div>
    </div>`;
    const bar = document.getElementById('pActions'); if(bar) bar.innerHTML = '';
    document.getElementById('btnAgain').onclick = () => HY.app.startPractice({ mode:'subject', subjectId:s.subjectId, recite:true, title:'背诵模式 · ' + s.subjectName });
    document.getElementById('btnBackSub').onclick = () => U.go('subject/' + s.subjectId);
    document.getElementById('btnBackLib').onclick = () => U.go('library');
  },

  renderFinish(){
    const s0 = this.s;
    if(s0 && s0.config && s0.config.recite) return this.renderReciteFinish();
    this.reviewMode = true;
    const pp = document.getElementById('pProgress'); if(pp) pp.textContent = '已交卷';
    const timer = document.getElementById('pTimer'); if(timer) timer.style.display = 'none';
    const sheetBtn = document.getElementById('pSheet'); if(sheetBtn) sheetBtn.style.display = 'none';
    const s = this.s;
    const answers = s.answers || {};
    const ids = s.qids;
    let ok = 0, bad = 0, pending = 0, undone = 0;
    ids.forEach(id => {
      const a = answers[id];
      if(!a || !a.submitted) { undone++; return; }
      if(a.correct === true) ok++;
      else if(a.correct === false) bad++;
      else pending++;
    });
    const done = ok + bad + pending;
    const rate = (ok + bad) ? ok / (ok + bad) : 0;
    const wrongIds = ids.filter(id => answers[id] && answers[id].correct === false);
    const root = document.getElementById('pInner');
    root.innerHTML = `<div style="grid-column:1/-1;width:100%;max-width:640px;margin:0 auto;padding-top:18px">
      <div class="card card-pad" style="text-align:center">
        <div style="display:flex;justify-content:center;margin-bottom:10px">${ui.ring(rate, 96, {stroke:7})}</div>
        <h2 style="font-size:var(--card-title-lg);margin-bottom:6px">${(!ok && !bad && pending) ? '已记录，待自评' : rate>=0.8?'答得不错':rate>=0.6?'还有提升空间':'需要重点复习'}</h2>
        <p class="muted" style="font-size:var(--card-meta)">${U.esc(s.title)} · 用时 ${U.fmtTime(this.elapsed || 0)}</p>
        <div class="stat-cards stat-cards-4" style="margin-top:18px;margin-bottom:0">
          <div class="stat-card" style="border:0;background:var(--surface-2)"><div class="k">已答${pending ? '（含待自评）' : ''}</div><div class="v">${done}</div></div>
          <div class="stat-card" style="border:0;background:var(--surface-2)"><div class="k">正确</div><div class="v" style="color:var(--success)">${ok}</div></div>
          <div class="stat-card" style="border:0;background:var(--surface-2)"><div class="k">错误</div><div class="v" style="color:var(--danger)">${bad}</div></div>
          <div class="stat-card" style="border:0;background:var(--surface-2)"><div class="k">未答</div><div class="v" style="color:var(--text-3)">${undone}</div></div>
        </div>
        <div class="row" style="justify-content:center;margin-top:18px;flex-wrap:wrap">
          ${wrongIds.length?`<button class="btn btn-primary" id="btnDoWrong">重做错题（${wrongIds.length}）</button>`:''}
          <button class="btn btn-ghost" id="btnAgain">再练一次</button>
          <button class="btn btn-ghost" id="btnBackLib">返回题库</button>
        </div>
      </div>
      <div class="card card-pad" style="margin-top:14px">
        <div class="between"><h3 style="font-size:var(--card-title)">答题明细</h3><span class="small muted">点击题号可回看</span></div>
        <div class="sheet-grid" style="padding:12px 0 0;grid-template-columns:repeat(auto-fill,minmax(40px,1fr))">
          ${ids.map((id,i)=>{
            const a=answers[id];
            const cls = !a||!a.submitted?'':(a.correct===true?'ok':a.correct===false?'bad':'pending');
            return `<button class="sheet-num ${cls}" data-goto="${i}">${i+1}</button>`;
          }).join('')}
        </div>
      </div>
    </div>`;
    document.getElementById('pActions').innerHTML = '';

    const again = document.getElementById('btnAgain');
    if(again) again.onclick = () => this.restart();
    const back = document.getElementById('btnBackLib');
    if(back) back.onclick = () => this.exit(true);
    const dw = document.getElementById('btnDoWrong');
    if(dw) dw.onclick = () => this.redoSubset(wrongIds, '错题重做');
    root.querySelectorAll('[data-goto]').forEach(el => {
      el.onclick = () => { this.finished = false; this.renderQuestion(); this.go(+el.dataset.goto); };
    });
  },

  async redoSubset(ids, title){
    if(!ids || !ids.length) return;
    const s = await this.start({
      mode: this.s.mode, subjectId: this.s.subjectId, chapterId: this.s.chapterId,
      qids: ids, title: title + ' · ' + this.s.subjectName, limit: 0
    });
    if(s) U.go('practice/' + s.id);
  },

  async restart(){
    const old = this.s;
    const s = await this.start({
      mode: old.mode, subjectId: old.subjectId, chapterId: old.chapterId,
      qids: old.qids, title: old.title, limit: 0
    });
    if(s) U.go('practice/' + s.id);
  },

  async exit(silent){
    this.clearAutoNext();
    this.saveElapsed();
    if(this.s){ this.s.elapsedMs = this.elapsed; await HY.sessions.save(this.s); }
    this.stopTick();
    document.body.classList.remove('practice-mode');
    this.s = null;
    if(silent) U.go('library');
    else U.go('home');
  },

  /* ---------- 答题卡 ---------- */
  openSheet(){
    this.clearAutoNext();
    const ids = this.s.qids, n = ids.length;
    const answers = this.answers || {};
    const marked = this._markCache || {};
    const recite = !!(this.s.config && this.s.config.recite);
    const start = 0, end = n;
    let nums = '';
    let answered = 0, ok = 0, bad = 0, pending = 0, mk = 0;
    for(let i = start; i < end; i++){
      const id = ids[i], a = answers[id];
      let cls = 'sheet-num';
      if(a && a.submitted){
        answered++;
        if(a.correct === true){ cls += ' ok'; ok++; }
        else if(a.correct === false){ cls += ' bad'; bad++; }
        else { cls += ' pending'; pending++; }
      }
      if(marked[id]){ cls += ' marked'; mk++; }
      if(i === this.index) cls += ' cur';
      nums += `<button class="${cls}" data-jump="${i}">${i+1}</button>`;
    }
    const title = recite ? '背题目录' : '答题卡';
    const pendingSummary = pending ? `<span class="pending">待自评 ${pending}</span>` : '';
    const summary = recite
      ? `<span>共 <b>${n}</b> 题</span><span>标记 ${mk}</span>`
      : `<span>已答 <b>${answered}</b><i>/${n}</i></span><span class="ok">正确 ${ok}</span><span class="bad">错误 ${bad}</span>${pendingSummary}<span>标记 ${mk}</span>`;
    const legend = recite
      ? `<span><i style="background:var(--primary);"></i>当前题</span><span><i style="background:var(--warning);"></i>标记</span>`
      : `<span><i style="background:var(--success);"></i>正确</span><span><i style="background:var(--danger);"></i>错误</span>${pending ? '<span><i style="background:var(--blue);"></i>待自评</span>' : ''}<span><i style="background:var(--warning);"></i>标记</span><span><i style="background:var(--surface-3);"></i>未答</span>`;
    ui.openSheet(`<div class="sheet-head"><h3>${title}</h3><button class="icon-btn" onclick="HY.ui.closeSheet()" aria-label="关闭">✕</button></div>
      <div class="sheet-sum">${summary}</div>
      <div class="sheet-legend">${legend}</div>
      <div class="sheet-jump"><span class="small muted">跳至</span><input class="input" id="sheetJump" type="number" min="1" max="${n}" placeholder="1–${n}"><button class="btn btn-ghost btn-sm" id="sheetJumpBtn">跳转</button><span class="small muted" style="margin-left:auto">共 ${n} 题</span></div>
      <div class="sheet-grid">${nums}</div>
      <div class="sheet-foot"><button class="btn btn-ghost" style="flex:1" onclick="HY.ui.closeSheet()">${recite?'继续背题':'继续答题'}</button>
      <button class="btn btn-primary" style="flex:1" id="sheetFinish">${recite?'完成背诵':(this.index===ids.length-1?'完成练习':'交卷')}</button></div>`);
    document.querySelectorAll('[data-jump]').forEach(el => {
      el.onclick = () => { ui.closeSheet(); this.finished = false; this.go(+el.dataset.jump); };
    });
    const jump = document.getElementById('sheetJump');
    const jumpBtn = document.getElementById('sheetJumpBtn');
    const doJump = () => {
      const v = parseInt(jump.value, 10);
      if(!v || v < 1 || v > n){ ui.toast('请输入 1–' + n + ' 的题号'); return; }
      ui.closeSheet(); this.finished = false; this.go(v - 1);
    };
    if(jumpBtn) jumpBtn.onclick = doJump;
    if(jump) jump.onkeydown = e => { if(e.key === 'Enter') doJump(); };
    setTimeout(() => { const cur = document.querySelector('.sheet-num.cur'); if(cur) cur.scrollIntoView({ block:'center' }); }, 80);
    const fin = document.getElementById('sheetFinish');
    if(fin) fin.onclick = async () => {
      ui.closeSheet();
      if(recite){ this.finish(); return; }
      if(await confirmFinish(this)) this.finish();
    };
  },

  copyQ(q){
    const text = q.s + '\n' + q.o.map(o => o[0] + '. ' + o[1]).join('\n') + '\n答案：' + (q.a||[]).join('') + '\n解析：' + (q.an||'');
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(()=>ui.toast('已复制')).catch(()=>ui.toast('复制失败'));
    }else{
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try{ document.execCommand('copy'); ui.toast('已复制'); }catch(e){}
      ta.remove();
    }
  },

  /* ---------- 键盘 ---------- */
  onKey(e){
    if(!this.s || this.finished) return;
    // 答题卡抽屉打开时，键盘事件只允许 Esc 关闭，避免方向键/Enter 操作到遮罩后的题目
    if(document.getElementById('sheetDrawer')){
      if(e.key === 'Escape'){ e.preventDefault(); ui.closeSheet(); }
      return;
    }
    if(e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
    const q = this.q(); if(!q) return;
    const k = e.key.toUpperCase();
    // 背题模式只浏览，不把键盘按键当成作答，避免污染错题与统计
    if(this.s.config && this.s.config.recite){
      if(e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'Enter'){ e.preventDefault(); this.go(this.index+1); }
      else if(e.key === 'ArrowUp' || e.key === 'ArrowLeft'){ e.preventDefault(); this.go(this.index-1); }
      else if(k === 'M'){ document.getElementById('btnMark') && document.getElementById('btnMark').click(); }
      else if(e.key === 'Escape'){ if(document.getElementById('sheetDrawer')){ e.preventDefault(); ui.closeSheet(); } else this.exit(); }
      return;
    }
    if(['A','B','C','D','E','F'].includes(k)){
      const opt = q.o.find(o => o[0] === k);
      if(opt){ e.preventDefault(); this.pickByKey(k); }
    }else if(e.key === 'Enter'){
      e.preventDefault();
      const a = this.ans(q.i);
      if(!a.submitted) this.submit(); else this.go(this.index+1);
    }else if(e.key === 'ArrowDown' || e.key === 'ArrowRight'){
      e.preventDefault(); this.go(this.index+1);
    }else if(e.key === 'ArrowUp' || e.key === 'ArrowLeft'){
      e.preventDefault(); this.go(this.index-1);
    }else if(k === 'M'){ document.getElementById('btnMark') && document.getElementById('btnMark').click(); }
    else if(e.key === 'Escape'){ if(document.getElementById('sheetDrawer')){ e.preventDefault(); ui.closeSheet(); } else this.exit(); }
  },

  pickByKey(key){
    if(this.s.config && this.s.config.recite) return;
    const q = this.q(); const a = this.ans(q.i);
    if(a.submitted) return;
    if(q.t === 'multiple'){
      const i = a.sel.indexOf(key);
      if(i>=0) a.sel.splice(i,1); else a.sel.push(key);
      this.renderQuestion();
    } else {
      a.sel = [key];
      if(isImmediate(q)){
        this.submit();
      } else {
        this.saveDraft();
        this.renderQuestion();
      }
    }
  }
};

function isImmediate(q){
  const sessionMode = HY.quiz && HY.quiz.s && HY.quiz.s.config && HY.quiz.s.config.judgeMode;
  return (sessionMode || HY.settings.get('judgeMode')) === 'immediate' && (q.t === 'single' || q.t === 'judge');
}
function splitBlankParts(q){
  const raw = String(q.at || '').trim();
  const marks = (String(q.s || '').match(/（\s*）|\(\s*\)|＿|___+/g) || []).length;
  // 以 | 分空且数量正好等于题干空格数时，保留单个空内部的 ; 作为同义备选，
  // 避免把“抑制;降低;减弱”这类同义答案误拆成多个空。
  let parts = raw.split('|').map(x => x.trim()).filter(Boolean);
  if(!(marks > 1 && parts.length === marks)){
    parts = raw.split(/[|；;]/).map(x => x.trim()).filter(Boolean);
    if(parts.length <= 1 && /[，,、]/.test(raw) && marks > 1)
      parts = raw.split(/[，,、]/).map(x => x.trim()).filter(Boolean);
  }
  // 部分导入题的 at 把多个空连写在一起，但解析里保留了“第1空/①”结构。
  // 仅在题干空格数与解析分段数完全一致时采用，避免猜错答案。
  if(marks > 1 && parts.length < marks){
    const parsed = parseBlankPartsFromAnalysis(q, marks);
    if(parsed) parts = parsed;
  }
  return parts.length ? parts : [raw];
}
function blankAnswerDisplay(q){
  const raw = String(q.at || '').trim();
  if(!raw) return '';
  const marks = (String(q.s || '').match(/（\s*）|\(\s*\)|＿|___+/g) || []).length;
  const parts = splitBlankParts(q);
  if(marks > 1 && parts.length === marks){
    return parts.map((x, i) => `第 ${i + 1} 空：${x}`).join('；');
  }
  return raw.replace(/\|/g, '；');
}
function parseBlankPartsFromAnalysis(q, marks){
  const an = String(q.an || '').replace(/\s+/g, ' ').trim();
  if(!an) return null;
  const clean = (s) => {
    s = s.replace(/^[：:、，,\s]+/, '');
    let depth = 0;
    for(let i=0;i<s.length;i++){
      const ch = s[i];
      if(ch === '（' || ch === '(') depth++;
      else if(ch === '）' || ch === ')') depth = Math.max(0, depth - 1);
      if(depth === 0 && (ch === '。' || ch === '；' || ch === ';')){
        s = s.slice(0, i);
        break;
      }
    }
    return s.trim().replace(/[，,；;。、\s]+$/, '');
  };
  const markerRe = /第\s*[一二三四五六七八九十\d]+\s*空\s*(?:填|为|是|应填|：|:)?\s*/g;
  const markers = [...an.matchAll(markerRe)];
  if(markers.length === marks){
    const out = [];
    for(let i=0;i<marks;i++){
      const start = markers[i].index + markers[i][0].length;
      const end = i + 1 < marks ? markers[i + 1].index : an.length;
      const seg = clean(an.slice(start, end));
      if(!seg) return null;
      out.push(seg);
    }
    return out;
  }
  const circled = '①②③④⑤⑥⑦⑧⑨⑩';
  const pos = [];
  for(let i=0;i<marks;i++){
    const idx = an.indexOf(circled[i]);
    if(idx < 0) break;
    pos.push(idx);
  }
  if(pos.length === marks){
    const out = [];
    for(let i=0;i<marks;i++){
      const start = pos[i] + 1;
      const end = i + 1 < marks ? pos[i + 1] : an.length;
      const seg = clean(an.slice(start, end));
      if(!seg) return null;
      out.push(seg);
    }
    return out;
  }
  const seq = an.match(/(?:依次为|按顺序为|按顺序依次为|分别为)[：:]?\s*([^。]+)/);
  if(seq){
    const arr = seq[1].trim().replace(/[。；]$/, '').split(/[、，]/).map(x => x.trim()).filter(Boolean);
    if(arr.length === marks) return arr;
  }
  return null;
}
function norm(s){
  return String(s || '').toLowerCase()
    .replace(/\s+/g,'').replace(/[，。；：、,.;:]/g,'')
    .replace(/[（）()【】\[\]]/g,'')
    .replace(/μ/g,'u').replace(/℃/g,'°c');
}
let audioCtx = null;
function audioContext(){
  const AC = window.AudioContext || window.webkitAudioContext;
  if(!AC) return null;
  if(!audioCtx) audioCtx = new AC();
  if(audioCtx.state === 'suspended') audioCtx.resume().catch(()=>{});
  return audioCtx;
}
function warmAudio(){
  audioContext();
}
function tone(ctx, t, freq, endFreq, peak, dur){
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, t);
  if(endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
  o.connect(g); g.connect(ctx.destination);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.start(t); o.stop(t + dur + 0.02);
}
function beep(ok){
  try{
    const ctx = audioContext();
    if(!ctx) return;
    const t = ctx.currentTime + 0.01;
    if(ok){
      // 轻柔的双音铃：A5 + E6，留出自然衰减
      tone(ctx, t, 880, 0, 0.022, 0.34);
      tone(ctx, t + 0.01, 1318.5, 0, 0.010, 0.36);
    }else{
      // 低而短的柔和下坠音，不用刺耳的高频
      tone(ctx, t, 196, 146, 0.016, 0.22);
    }
  }catch(e){}
}
async function confirmFinish(quiz){
  if(quiz.finished) return true;
  const answers = quiz.answers || {};
  const undone = quiz.s.qids.filter(id => !answers[id] || !answers[id].submitted).length;
  return await ui.confirm('完成练习', undone ? `还有 ${undone} 题未作答，确定完成吗？` : '确定完成本次练习吗？', '完成');
}


})();
