/* ============================================================
   math.js · KaTeX 公式渲染（题干 / 选项 / 解析 / 列表）
   ============================================================ */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const M = HY.math = {};

const SKIP = /^(SCRIPT|STYLE|TEXTAREA|INPUT|CODE|PRE|OPTION)$/;

const CMD = ['Rightarrow','rightarrow','rightleftharpoons','leftrightarrow','therefore','times','Delta','ln','lg','cdot','sim','ce','left','right','frac','sqrt','mathrm','text','theta','circ','pm','approx','propto','begin','end','array'].sort((a,b)=>b.length-a.length);

function normalize(expr){
  let e = String(expr || '').trim();
  // OCR 拆开的箭头命令先合并
  e = e.replace(/\\right\s+arrow/g, '\\rightarrow')
       .replace(/\\right\s+leftharpoons/g, '\\rightleftharpoons')
       .replace(/\\left\s+rightarrow/g, '\\leftrightarrow')
       .replace(/\\left\s+right\s*arrow/g, '\\leftrightarrow')
       .replace(/\\left\s+leftharpoons/g, '\\rightleftharpoons');
  // 控制词后紧跟字母时补空格：\timesC -> \times C
  e = e.replace(/\\([A-Za-z]+)/g, (m, name)=>{
    if(CMD.indexOf(name) >= 0) return m;
    for(const c of CMD){
      if(name.indexOf(c) === 0) return '\\' + c + ' ' + name.slice(c.length);
    }
    return m;
  });
  // 数组换行后直接跟数字：三反斜杠 -> 双反斜杠 + 空格
  e = e.replace(/\u005c\u005c\u005c(?=\d)/g, '\u005c\u005c ');
  return e;
}

function render(el, expr, display){
  const src = normalize(expr);
  if(!src) return;
  try{
    window.katex.render(src, el, {
      displayMode: !!display,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: 'html'
    });
  }catch(e){
    el.textContent = src;
  }
}

function split(text){
  const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  const parts = [];
  let last = 0, m;
  while((m = re.exec(text))){
    if(m.index > last) parts.push({ t: text.slice(last, m.index) });
    parts.push({ math: true, expr: (m[1] || m[2]), display: !!m[1] });
    last = re.lastIndex;
  }
  if(last < text.length) parts.push({ t: text.slice(last) });
  return parts.some(p=>p.math) ? parts : null;
}

M.renderIn = function(root){
  if(!root || !window.katex) return;

  // 兼容旧版 .formula 包裹
  root.querySelectorAll('.formula').forEach(el=>{
    const raw = (el.textContent || '').trim();
    if(!raw || raw.indexOf('$') < 0) return;
    if(/^\$\$[\s\S]*\$\$$/.test(raw)) render(el, raw.slice(2, -2), false);
    else if(/^\$[\s\S]*\$$/.test(raw)) render(el, raw.slice(1, -1), false);
  });

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node){
      const p = node.parentElement;
      if(!p) return NodeFilter.FILTER_REJECT;
      if(SKIP.test(p.tagName)) return NodeFilter.FILTER_REJECT;
      if(p.closest('.katex')) return NodeFilter.FILTER_REJECT;
      if(p.closest('[contenteditable="true"]')) return NodeFilter.FILTER_REJECT;
      return (node.nodeValue && node.nodeValue.indexOf('$') >= 0)
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });

  const nodes = [];
  while(walker.nextNode()) nodes.push(walker.currentNode);

  nodes.forEach(node=>{
    const parts = split(node.nodeValue || '');
    if(!parts) return;
    const onlyMath = parts.every(p=>!p.t || !p.t.trim());
    const frag = document.createDocumentFragment();
    parts.forEach(p=>{
      if(p.math){
        // 题干中的 $$pK_a$$ 仍随句内文字行内排版；独立公式、长公式和 array
        // 才切成块级，避免“已知 HAc 的”被拆成多行，也避免矩阵横向溢出。
        const inHandbook = !!(node.parentElement && node.parentElement.closest('.hb-mnemonic,.hb-point-list'));
        const longLimit = inHandbook ? 60 : 80;
        const block = !!p.display && (onlyMath || /\\begin\{array\}/.test(p.expr) || p.expr.length > longLimit);
        const span = document.createElement('span');
        span.className = block ? 'math-display' : 'math-inline';
        render(span, p.expr, block);
        frag.appendChild(span);
      }else{
        frag.appendChild(document.createTextNode(p.t));
      }
    });
    if(node.parentNode) node.parentNode.replaceChild(frag, node);
  });
};

const TARGETS = ['view', 'pInner', 'modalRoot'];
let observeTimer = null;

M.observe = function(){
  if(!window.MutationObserver) return;
  const obs = new MutationObserver(muts=>{
    let dirty = false;
    for(const m of muts){ if(m.addedNodes && m.addedNodes.length){ dirty = true; break; } }
    if(!dirty) return;
    clearTimeout(observeTimer);
    observeTimer = setTimeout(()=>{
      TARGETS.forEach(id=>{
        const el = document.getElementById(id);
        if(el) M.renderIn(el);
      });
    }, 40);
  });
  TARGETS.forEach(id=>{
    const el = document.getElementById(id);
    if(el) obs.observe(el, { childList:true, subtree:true });
  });
};

})();

if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ()=>window.HY.math.observe());
else window.HY.math.observe();
