/* ============================================================
   export.js · 题目与英语词条导出：DOCX / Markdown / PDF
   导出在浏览器本地完成，不上传题库，不依赖服务端。
   ============================================================ */
(function(){
'use strict';
const HY = window.HY = window.HY || {};
const U = HY.util, ui = HY.ui, D = HY.data;
const TYPE_ORDER = ['single','multiple','judge','blank','term','short','qa','case','essay','banked'];
const MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  md: 'text/markdown;charset=utf-8',
  pdf: 'application/pdf'
};
const FORMAT_NAME = { docx:'DOCX', md:'Markdown', pdf:'PDF' };
const te = new TextEncoder();
/* 题库中少量形近异体字/误替换字符，导出时统一还原为中文常用字 */
const TEXT_FIX = {
  '\u1200':'狭','\u1bff':'重','\u1c01':'量','\u1c00':'野','\u09ff':'孔','\u0a00':'孕'
};

/* ---------------- 文本清理 ---------------- */
function decodeEntities(s){
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&');
}
function cleanText(value){
  let s = value == null ? '' : String(value);
  s = s.replace(/\r\n?/g, '\n');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<\/li>/gi, '\n');
  s = s.replace(/<[^>]*>/g, '');
  s = decodeEntities(s);
  s = s.replace(/[\u1200\u1bff\u1c01\u1c00\u09ff\u0a00]/g, ch => TEXT_FIX[ch] || ch);
  s = s.replace(/\u00a0/g, ' ').replace(/\u200b/g, '');
  s = s.replace(/[ \t]+/g, ' ');
  s = s.replace(/\n{3,}/g, '\n\n').trim();
  return s;
}
function escXml(s){
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
function escMd(s){
  return String(s == null ? '' : s).replace(/[\\`*_{}\[\]<>]/g, '\\$&');
}
function fmtDate(d){
  d = d || new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function fileDate(d){
  d = d || new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth()+1) + p(d.getDate());
}
function safeName(s, fallback){
  return String(s || '').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 90) || fallback || '题目';
}

/* ---------------- 题目结构 ---------------- */
function optionEntries(q){
  const arr = Array.isArray(q.o) ? q.o : [];
  return arr.map((o, i) => {
    let letter = String.fromCharCode(65 + i);
    let text = '';
    if(Array.isArray(o)){
      letter = String(o[0] == null ? letter : o[0]).trim();
      text = o[1] == null ? '' : o[1];
    }else if(o && typeof o === 'object'){
      letter = String(o.letter || o.l || letter).trim();
      text = o.text == null ? (o.t == null ? '' : o.t) : o.text;
    }else{
      text = o == null ? '' : o;
    }
    return { letter: letter.replace(/[.、:：]$/, ''), text: cleanText(text) };
  });
}
function answerText(q){
  const at = cleanText(q.at);
  const letters = (Array.isArray(q.a) ? q.a : [q.a])
    .map(x => String(x == null ? '' : x).trim().toUpperCase())
    .filter(x => /^[A-Z]$/.test(x));
  if(at){
    if(letters.length && !new RegExp('^(' + letters.join('|') + ')[.、:：\\s]').test(at)){
      return letters.join('、') + '. ' + at;
    }
    return at;
  }
  return letters.length ? letters.join('、') : '未提供答案';
}
function analysisText(q){
  return cleanText(q.an) || '原题未提供解析。';
}
function questionTitle(q, n){
  return `${n}. [${D.typeName(q.t)}]（${q.i}）`;
}
function imageNote(q){
  return (q.im && q.im.length) ? '本题含图片，原图请在站点对应题目查看。' : '';
}
function scopeLabel(mode, chapter, type){
  if(mode === 'type') return '按题型：' + D.typeName(type);
  return chapter && chapter !== 'all' ? '按章节：' + chapter : '全部章节';
}

/* ---------------- 读取范围 ---------------- */
function sleep(ms){
  return new Promise(r => setTimeout(r, ms || 0));
}
async function loadAllWithProgress(meta, subjectId, onProgress){
  const queue = meta.chapters.slice();
  const total = queue.length;
  let done = 0;
  const worker = async () => {
    while(queue.length){
      const ch = queue.shift();
      if(!ch) return;
      await D.loadChapter(subjectId, ch.id);
      done++;
      if(onProgress) onProgress(done, total);
      await sleep(0);
    }
  };
  const workers = Math.min(4, Math.max(1, queue.length));
  await Promise.all(Array.from({length: workers}, worker));
}
async function collectGroups(cfg, onProgress){
  const meta = await D.loadSubjectMeta(cfg.subjectId);
  let chapter = null;
  if(cfg.mode === 'chapter' && cfg.chapterId !== 'all'){
    chapter = meta.chapters.find(c => c.id === cfg.chapterId);
    if(!chapter) throw new Error('未找到章节');
    await D.loadChapter(cfg.subjectId, chapter.id);
  }else{
    await loadAllWithProgress(meta, cfg.subjectId, (done, total) => {
      if(onProgress) onProgress('正在读取第 ' + done + '/' + total + ' 章…');
    });
  }
  const groups = [];
  for(const ch of meta.chapters){
    if(cfg.mode === 'chapter' && cfg.chapterId !== 'all' && ch.id !== cfg.chapterId) continue;
    let qs = (ch.qids || []).map(id => meta._map[id]).filter(Boolean);
    if(cfg.mode === 'type') qs = qs.filter(q => q.t === cfg.type);
    if(!qs.length) continue;
    groups.push({ chapter: ch, name: ch.name, index: meta.chapters.indexOf(ch), questions: qs });
  }
  return { meta, groups };
}

/* ---------------- 文件名 ---------------- */
function makeFileName(subjectName, cfg, ext){
  const scope = cfg.mode === 'type' ? D.typeName(cfg.type) : (cfg.chapterId === 'all' ? '全部章节' : (cfg.chapterName || '章节'));
  return '湖医刷题Pro_' + safeName(subjectName) + '_' + safeName(scope) + '_' + fileDate() + '.' + ext;
}

/* ---------------- 英语词条 ---------------- */
function englishPayload(item, meta, format){
  const text = meta.kind === 'phrases' ? cleanText(item.p) : cleanText(item.w);
  return {
    type: 'english',
    word: text,
    phonetic: meta.kind === 'phrases' ? '' : cleanText(item.p),
    meaning: cleanText(item.t),
    source: cleanText(item.s),
    cefr: cleanText(item.c),
    freq: Number(item.f) || 0,
    examName: cleanText(meta.examName || '英语'),
    kindLabel: cleanText(meta.kindLabel || (meta.kind === 'phrases' ? '短语' : '单词')),
    statusLabel: cleanText(meta.statusLabel || '未学习'),
    favorite: !!meta.favorite,
    subjectName: '英语学习 · ' + cleanText(meta.examName || '英语'),
    scopeLabel: cleanText(meta.examName || '英语') + ' · ' + cleanText(meta.kindLabel || (meta.kind === 'phrases' ? '短语' : '单词')),
    count: 1,
    at: new Date(),
    format: format || ''
  };
}
function englishFileName(payload, ext){
  return '湖医刷题Pro_英语_' + safeName(payload.examName, '英语') + '_' + safeName(payload.kindLabel, '词条') + '_' + safeName(payload.word, '词条') + '_' + fileDate() + '.' + ext;
}
function englishListFileName(payload, ext){
  return '湖医刷题Pro_英语_' + safeName(payload.examName, '英语') + '_' + safeName(payload.filterLabel + payload.kindLabel, '词表') + '_' + fileDate() + '.' + ext;
}

/* ---------------- Markdown ---------------- */
function buildMarkdown(payload){
  const lines = [];
  lines.push('# 湖医刷题 Pro · ' + payload.subjectName + ' 题目导出');
  lines.push('');
  lines.push('> 导出范围：' + payload.scopeLabel);
  lines.push('> 共 ' + payload.count + ' 题');
  lines.push('> 导出时间：' + fmtDate(payload.at));
  lines.push('> 答案与解析来自站点题库，仅供学习参考。');
  lines.push('');
  lines.push('---');
  lines.push('');
  payload.groups.forEach(g => {
    lines.push('## 第 ' + (g.index + 1) + ' 章 · ' + g.name);
    lines.push('');
    lines.push('本章共 ' + g.questions.length + ' 题');
    lines.push('');
    g.questions.forEach((q, i) => {
      lines.push('### ' + questionTitle(q, i + 1));
      lines.push('');
      lines.push(cleanText(q.s));
      const opts = optionEntries(q);
      if(opts.length){
        lines.push('');
        opts.forEach(o => lines.push('- ' + o.letter + '. ' + o.text));
      }
      lines.push('');
      lines.push('**答案：** ' + answerText(q));
      lines.push('');
      lines.push('**解析：** ' + analysisText(q));
      const note = imageNote(q);
      if(note){
        lines.push('');
        lines.push('> ' + note);
      }
      lines.push('');
    });
  });
  return lines.join('\n');
}

/* ---------------- 英语 Markdown ---------------- */
function buildEnglishMarkdown(payload){
  const lines = [];
  lines.push('# 湖医刷题 Pro · 英语学习');
  lines.push('');
  lines.push('> 词库：' + payload.scopeLabel);
  lines.push('> 导出时间：' + fmtDate(payload.at));
  lines.push('> 内容来自站点英语词库，仅供学习参考。');
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('## ' + payload.word);
  lines.push('');
  if(payload.phonetic){
    lines.push('**音标：** ' + payload.phonetic);
    lines.push('');
  }
  lines.push('**中文释义**');
  lines.push('');
  lines.push(payload.meaning || '暂无释义');
  lines.push('');
  const tags = [];
  if(payload.cefr) tags.push('CEFR ' + payload.cefr);
  if(payload.freq) tags.push('真题 ' + U.fmtNum(payload.freq) + ' 句');
  if(payload.source) tags.push('搭配 ' + payload.source);
  if(tags.length){
    lines.push('**词库标签：** ' + tags.join(' · '));
    lines.push('');
  }
  lines.push('**掌握状态：** ' + payload.statusLabel);
  lines.push('');
  lines.push('**收藏：** ' + (payload.favorite ? '是' : '否'));
  lines.push('');
  return lines.join('\n');
}

/* ---------------- 英语词表 Markdown ---------------- */
function buildEnglishListMarkdown(payload){
  const lines = [];
  lines.push('# 湖医刷题 Pro · 英语词表');
  lines.push('');
  lines.push('> 词库：' + payload.scopeLabel);
  lines.push('> 共 ' + U.fmtNum(payload.count) + ' 条');
  lines.push('> 导出时间：' + fmtDate(payload.at));
  lines.push('> 内容来自站点英语词库，仅供学习参考。');
  lines.push('');
  lines.push('---');
  payload.entries.forEach((e, i) => {
    lines.push('');
    lines.push('### ' + (i + 1) + '. ' + e.word);
    lines.push('');
    if(e.phonetic){
      lines.push('**音标：** ' + e.phonetic);
      lines.push('');
    }
    lines.push('**释义：** ' + (e.meaning || '暂无释义'));
    lines.push('');
    const tags = [];
    if(e.cefr) tags.push('CEFR ' + e.cefr);
    if(e.freq) tags.push('真题 ' + U.fmtNum(e.freq) + ' 句');
    if(e.source) tags.push('搭配 ' + e.source);
    if(tags.length) lines.push('**标签：** ' + tags.join(' · '));
    lines.push('**状态：** ' + e.statusLabel + ' · 收藏：' + (e.favorite ? '是' : '否'));
    lines.push('');
  });
  return lines.join('\n');
}

/* ---------------- DOCX ---------------- */
function runXml(text){
  const parts = String(text == null ? '' : text).split('\n');
  if(!parts.length) return '<w:t></w:t>';
  let out = '';
  parts.forEach((line, i) => {
    if(i) out += '<w:br/>';
    out += '<w:t xml:space="preserve">' + escXml(line) + '</w:t>';
  });
  return out;
}
function para(text, style, opts){
  opts = opts || {};
  const pPr = '<w:pPr>' +
    (style ? '<w:pStyle w:val="' + style + '"/>' : '') +
    (opts.pageBreak ? '<w:pageBreakBefore/>' : '') +
    (opts.keepNext ? '<w:keepNext/>' : '') +
    '<w:widowControl/>' +
    '</w:pPr>';
  return '<w:p>' + pPr + '<w:r>' + runXml(text) + '</w:r></w:p>';
}
function stylesXml(){
  const font = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体" w:cs="Times New Roman"/>';
  const headingFont = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="微软雅黑" w:cs="Arial"/>';
  const lang = '<w:lang w:val="en-US" w:eastAsia="zh-CN"/>';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr>' + font + '<w:sz w:val="22"/><w:szCs w:val="22"/>' + lang + '</w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="320" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:rPr>' + font + '<w:sz w:val="22"/><w:szCs w:val="22"/>' + lang + '</w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="120"/><w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="0F5E5A"/></w:pBdr></w:pPr><w:rPr>' + headingFont + '<w:b/><w:color w:val="0F5E5A"/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:spacing w:after="220"/></w:pPr><w:rPr>' + headingFont + '<w:b/><w:color w:val="17312E"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Meta"><w:name w:val="Meta"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr>' + font + '<w:color w:val="64807B"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Section"><w:name w:val="Section"/><w:basedOn w:val="Normal"/><w:next w:val="Meta"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="140"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="0F5E5A"/></w:pBdr></w:pPr><w:rPr>' + headingFont + '<w:b/><w:color w:val="0F5E5A"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="QHead"><w:name w:val="Question head"/><w:basedOn w:val="Normal"/><w:next w:val="Question"/><w:pPr><w:keepNext/><w:spacing w:before="220" w:after="40"/></w:pPr><w:rPr>' + headingFont + '<w:b/><w:color w:val="0F5E5A"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Question"><w:name w:val="Question body"/><w:basedOn w:val="Normal"/><w:next w:val="Option"/><w:pPr><w:keepNext/><w:spacing w:after="80" w:line="340" w:lineRule="auto"/></w:pPr><w:rPr>' + font + '<w:color w:val="17312E"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Option"><w:name w:val="Option"/><w:basedOn w:val="Normal"/><w:next w:val="Option"/><w:pPr><w:spacing w:after="40" w:line="280" w:lineRule="auto"/><w:ind w:left="420"/></w:pPr><w:rPr>' + font + '<w:color w:val="4F625E"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Answer"><w:name w:val="Answer"/><w:basedOn w:val="Normal"/><w:next w:val="Analysis"/><w:pPr><w:spacing w:before="40" w:after="50" w:line="300" w:lineRule="auto"/></w:pPr><w:rPr>' + font + '<w:b/><w:color w:val="0F5E5A"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Analysis"><w:name w:val="Analysis"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:spacing w:after="100" w:line="300" w:lineRule="auto"/><w:ind w:left="0"/></w:pPr><w:rPr>' + font + '<w:color w:val="5C6F6A"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Note"><w:name w:val="Note"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:spacing w:after="100" w:line="280" w:lineRule="auto"/></w:pPr><w:rPr>' + font + '<w:color w:val="8A9A96"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>' +
    '</w:styles>';
}
function documentXml(payload){
  const body = [];
  body.push(para('湖医刷题 Pro · 题目导出', 'Title'));
  body.push(para(payload.subjectName, 'Subtitle'));
  body.push(para('导出范围：' + payload.scopeLabel, 'Meta'));
  body.push(para('共 ' + payload.count + ' 题 · 导出时间：' + fmtDate(payload.at), 'Meta'));
  body.push(para('答案与解析来自站点题库，仅供学习参考。', 'Meta'));
  body.push(para('', 'Normal'));
  payload.groups.forEach((g, gi) => {
    body.push(para('第 ' + (g.index + 1) + ' 章 · ' + g.name, 'Section', {pageBreak: gi > 0}));
    body.push(para('本章共 ' + g.questions.length + ' 题', 'Meta'));
    g.questions.forEach((q, qi) => {
      body.push(para(questionTitle(q, qi + 1), 'QHead', {keepNext: true}));
      body.push(para(cleanText(q.s), 'Question', {keepNext: true}));
      optionEntries(q).forEach(o => body.push(para(o.letter + '. ' + o.text, 'Option')));
      body.push(para('【答案】' + answerText(q), 'Answer'));
      body.push(para('【解析】' + analysisText(q), 'Analysis'));
      const note = imageNote(q);
      if(note) body.push(para('（' + note + '）', 'Note'));
    });
  });
  body.push('<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1240" w:bottom="1440" w:left="1240" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:space="720"/><w:docGrid w:linePitch="312"/></w:sectPr>');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<w:body>' + body.join('') + '</w:body></w:document>';
}
function contentTypesXml(){
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    '</Types>';
}
function relsXml(){
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
    '</Relationships>';
}
function docRelsXml(){
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
}
function settingsXml(){
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:zoom w:percent="100"/><w:defaultTabStop w:val="420"/><w:characterSpacingControl w:val="compressPunctuation"/>' +
    '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>' +
    '</w:settings>';
}
function coreXml(payload){
  const iso = (payload.at || new Date()).toISOString();
  const title = payload.docTitle || ('湖医刷题 Pro · ' + payload.subjectName + ' 题目导出');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    '<dc:title>' + escXml(title) + '</dc:title>' +
    '<dc:creator>湖医刷题 Pro</dc:creator><cp:lastModifiedBy>湖医刷题 Pro</cp:lastModifiedBy>' +
    '<dcterms:created xsi:type="dcterms:W3CDTF">' + iso + '</dcterms:created>' +
    '<dcterms:modified xsi:type="dcterms:W3CDTF">' + iso + '</dcterms:modified>' +
    '</cp:coreProperties>';
}
function appXml(){
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
    '<Application>湖医刷题 Pro</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop>' +
    '<Company></Company><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc>' +
    '<HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0000</AppVersion></Properties>';
}

/* ---------------- ZIP（DOCX 为未压缩 OPC 包，兼容性优先） ---------------- */
let crcTable = null;
function crc32(bytes){
  if(!crcTable){
    crcTable = new Uint32Array(256);
    for(let n = 0; n < 256; n++){
      let c = n;
      for(let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for(let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function dosTime(d){
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}
function bytesOf(input){
  if(input instanceof Uint8Array) return input;
  if(typeof input === 'string') return te.encode(input);
  return new Uint8Array(input || []);
}
function zipStore(files){
  const entries = [];
  const chunks = [];
  const now = dosTime(new Date());
  let offset = 0;
  Object.keys(files).forEach(name => {
    const nameBytes = te.encode(name);
    const data = bytesOf(files[name]);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034B50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, now.time, true);
    lv.setUint16(12, now.date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    chunks.push(local, data);
    entries.push({ nameBytes, crc, size: data.length, offset });
    offset += local.length + data.length;
  });
  const centralStart = offset;
  let centralSize = 0;
  const centralChunks = [];
  entries.forEach(e => {
    const header = new Uint8Array(46 + e.nameBytes.length);
    const dv = new DataView(header.buffer);
    dv.setUint32(0, 0x02014B50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 20, true);
    dv.setUint16(8, 0, true);
    dv.setUint16(10, 0, true);
    dv.setUint16(12, now.time, true);
    dv.setUint16(14, now.date, true);
    dv.setUint32(16, e.crc, true);
    dv.setUint32(20, e.size, true);
    dv.setUint32(24, e.size, true);
    dv.setUint16(28, e.nameBytes.length, true);
    dv.setUint16(30, 0, true);
    dv.setUint16(32, 0, true);
    dv.setUint16(34, 0, true);
    dv.setUint16(36, 0, true);
    dv.setUint32(38, 0, true);
    dv.setUint32(42, e.offset, true);
    header.set(e.nameBytes, 46);
    centralChunks.push(header);
    centralSize += header.length;
  });
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054B50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, centralStart, true);
  ev.setUint16(20, 0, true);
  return concatBytes(chunks.concat(centralChunks, [eocd]));
}
function concatBytes(chunks){
  let total = 0;
  chunks.forEach(c => total += c.length);
  const out = new Uint8Array(total);
  let at = 0;
  chunks.forEach(c => { out.set(c, at); at += c.length; });
  return out;
}
function buildDocx(payload){
  function file(name, body){ return files[name] = body; }
  const files = {};
  file('[Content_Types].xml', contentTypesXml());
  file('_rels/.rels', relsXml());
  file('word/document.xml', documentXml(payload));
  file('word/styles.xml', stylesXml());
  file('word/settings.xml', settingsXml());
  file('word/_rels/document.xml.rels', docRelsXml());
  file('docProps/core.xml', coreXml(payload));
  file('docProps/app.xml', appXml());
  return zipStore(files);
}

/* ---------------- 英语 DOCX ---------------- */
function englishDocumentXml(payload){
  const body = [];
  body.push(para('湖医刷题 Pro · 英语学习', 'Title'));
  body.push(para(payload.scopeLabel, 'Subtitle'));
  body.push(para('导出时间：' + fmtDate(payload.at), 'Meta'));
  body.push(para('内容来自站点英语词库，仅供学习参考。', 'Meta'));
  body.push(para('', 'Normal'));
  body.push(para(payload.word, 'Section', {keepNext: true}));
  if(payload.phonetic) body.push(para(payload.phonetic, 'Meta'));
  body.push(para('中文释义', 'QHead', {keepNext: true}));
  body.push(para(payload.meaning || '暂无释义', 'Question'));
  const tags = [];
  if(payload.cefr) tags.push('CEFR ' + payload.cefr);
  if(payload.freq) tags.push('真题 ' + U.fmtNum(payload.freq) + ' 句');
  if(payload.source) tags.push('搭配 ' + payload.source);
  if(tags.length) body.push(para('词库标签：' + tags.join(' · '), 'Meta'));
  body.push(para('掌握状态：' + payload.statusLabel, 'Meta'));
  body.push(para('收藏：' + (payload.favorite ? '是' : '否'), 'Meta'));
  body.push('<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1240" w:bottom="1440" w:left="1240" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:space="720"/><w:docGrid w:linePitch="312"/></w:sectPr>');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<w:body>' + body.join('') + '</w:body></w:document>';
}
function buildEnglishDocx(payload){
  const files = {};
  const docPayload = Object.assign({}, payload, {docTitle: '湖医刷题 Pro · 英语学习 · ' + payload.word});
  files['[Content_Types].xml'] = contentTypesXml();
  files['_rels/.rels'] = relsXml();
  files['word/document.xml'] = englishDocumentXml(payload);
  files['word/styles.xml'] = stylesXml();
  files['word/settings.xml'] = settingsXml();
  files['word/_rels/document.xml.rels'] = docRelsXml();
  files['docProps/core.xml'] = coreXml(docPayload);
  files['docProps/app.xml'] = appXml();
  return zipStore(files);
}

/* ---------------- 英语词表 DOCX ---------------- */
function englishListDocumentXml(payload){
  const body = [];
  body.push(para('湖医刷题 Pro · 英语词表', 'Title'));
  body.push(para(payload.scopeLabel, 'Subtitle'));
  body.push(para('共 ' + U.fmtNum(payload.count) + ' 条 · 导出时间：' + fmtDate(payload.at), 'Meta'));
  body.push(para('内容来自站点英语词库，仅供学习参考。', 'Meta'));
  body.push(para('', 'Normal'));
  payload.entries.forEach((e, i) => {
    body.push(para((i + 1) + '. ' + e.word, 'QHead', {keepNext: true}));
    if(e.phonetic) body.push(para(e.phonetic, 'Meta'));
    body.push(para(e.meaning || '暂无释义', 'Question'));
    const tags = [];
    if(e.cefr) tags.push('CEFR ' + e.cefr);
    if(e.freq) tags.push('真题 ' + U.fmtNum(e.freq) + ' 句');
    if(e.source) tags.push('搭配 ' + e.source);
    if(tags.length) body.push(para('标签：' + tags.join(' · '), 'Meta'));
    body.push(para('状态：' + e.statusLabel + ' · 收藏：' + (e.favorite ? '是' : '否'), 'Meta'));
  });
  body.push('<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1240" w:bottom="1440" w:left="1240" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:space="720"/><w:docGrid w:linePitch="312"/></w:sectPr>');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<w:body>' + body.join('') + '</w:body></w:document>';
}
function buildEnglishListDocx(payload){
  const files = {};
  const docPayload = Object.assign({}, payload, {docTitle: '湖医刷题 Pro · 英语词表 · ' + payload.scopeLabel});
  files['[Content_Types].xml'] = contentTypesXml();
  files['_rels/.rels'] = relsXml();
  files['word/document.xml'] = englishListDocumentXml(payload);
  files['word/styles.xml'] = stylesXml();
  files['word/settings.xml'] = settingsXml();
  files['word/_rels/document.xml.rels'] = docRelsXml();
  files['docProps/core.xml'] = coreXml(docPayload);
  files['docProps/app.xml'] = appXml();
  return zipStore(files);
}

/* ---------------- PDF ---------------- */
const PDF_CHAR_MAP = {
  '\u00b2':'2','\u00b3':'3','\u00b9':'1','\u2070':'0','\u2071':'1','\u2072':'2','\u2073':'3','\u2074':'4','\u2075':'5','\u2076':'6','\u2077':'7','\u2078':'8','\u2079':'9',
  '\u207a':'+','\u207b':'-','\u207c':'=','\u207d':'(','\u207e':')','\u207f':'n',
  '\u2080':'0','\u2081':'1','\u2082':'2','\u2083':'3','\u2084':'4','\u2085':'5','\u2086':'6','\u2087':'7','\u2088':'8','\u2089':'9',
  '\u208a':'+','\u208b':'-','\u208c':'=','\u208d':'(','\u208e':')','\u2090':'a','\u2091':'e','\u2092':'o','\u2093':'x','\u2094':'ə','\u2095':'h','\u2096':'k','\u2097':'l','\u2098':'m','\u2099':'n','\u209a':'p','\u209b':'s','\u209c':'t',
  '\u1d43':'a','\u1d47':'b','\u1d48':'d','\u1d49':'e','\u1d4d':'g','\u1d50':'m','\u1d52':'o','\u1d56':'p','\u1d57':'t','\u1d58':'u','\u1d5b':'v','\u1d62':'i','\u1d63':'r','\u1d64':'u','\u1d65':'v','\u1d67':'y','\u1d68':'β','\u1d69':'γ','\u1d6a':'δ','\u1d9c':'c','\u1da0':'f','\u1dbb':'z','\u1d2c':'A','\u1d2e':'B','\u1d30':'D','\u1d31':'E','\u1d33':'G','\u1d34':'H','\u1d35':'I','\u1d36':'J','\u1d37':'K','\u1d38':'L','\u1d39':'M','\u1d3a':'N','\u1d3c':'O','\u1d3e':'P','\u1d3f':'R','\u1d40':'T','\u1d41':'U','\u1d42':'W','\u1d43':'a',
  '\u2212':'-','\u2217':'*','\u22c5':'·','\u2218':'°','\u223c':'~','\u21d2':'→','\u2300':'Ø','\u03d5':'φ','\u03d6':'π','\u2010':'-','\u2011':'-','\u2044':'/','\u02c6':'^','\u02dc':'~','\u02da':'°','\u02e2':'s','\u02e3':'x','\u02e4':'`',
  '\u0264':'g','\u1200':'狭','\u1bff':'重','\u1c01':'量','\u1c00':'野','\u09ff':'孔','\u0a00':'孕','\u1bff':'','\u1c01':'','\u09ff':'','\u1c00':'','\u0a00':'','\u2093':'x','\u0305':'','\u207f':'n','\u02da':'°','\u1d2c':'A','\u02e3':'x','\u1d67':'y',
  '\u2716':'×','\ufe0f':'','\ufffc':'','\u00ad':'','\u200b':'','\u200c':'','\u200d':'','\u2060':'','\ufeff':'',
  '\u2022':'·','\u25e6':'·','\u21cc':'↔','\u11ff':'侧','\u0304':'',
  '𤋺':'颊','𧿹':'拇','𬌗':'咬合'
};
function pdfSafe(s){
  return Array.from(String(s || '')).map(ch => PDF_CHAR_MAP[ch] || ch).join('');
}
let pdfAssetsPromise = null;
function loadScript(src){
  return new Promise((resolve, reject) => {
    const old = document.querySelector('script[data-hy-export-lib="' + src + '"]');
    if(old){
      if(old.dataset.loaded === '1') return resolve();
      old.addEventListener('load', () => resolve(), {once:true});
      old.addEventListener('error', () => reject(new Error('PDF 组件加载失败')), {once:true});
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.dataset.hyExportLib = src;
    s.onload = () => { s.dataset.loaded = '1'; resolve(); };
    s.onerror = () => reject(new Error('PDF 组件加载失败'));
    document.head.appendChild(s);
  });
}
function ensurePdfAssets(){
  if(pdfAssetsPromise) return pdfAssetsPromise;
  pdfAssetsPromise = (async () => {
    const ver = encodeURIComponent((D.manifest && D.manifest.version) || '');
    await loadScript('assets/js/pdf-lib.min.js?v=' + ver);
    await loadScript('assets/js/fontkit.umd.min.js?v=' + ver);
    if(!window.PDFLib || !window.fontkit) throw new Error('PDF 组件未就绪');
    const [resp, phonResp] = await Promise.all([
      fetch('assets/fonts/hy-export-font.ttf?v=' + ver, {cache:'force-cache'}),
      fetch('assets/fonts/hy-export-phon.ttf?v=' + ver, {cache:'force-cache'})
    ]);
    if(!resp.ok) throw new Error('中文字体加载失败');
    if(!phonResp.ok) throw new Error('音标字体加载失败');
    const fontBytes = new Uint8Array(await resp.arrayBuffer());
    const phonBytes = new Uint8Array(await phonResp.arrayBuffer());
    return { PDFLib: window.PDFLib, fontkit: window.fontkit, fontBytes, phonBytes };
  })();
  pdfAssetsPromise.catch(() => { pdfAssetsPromise = null; });
  return pdfAssetsPromise;
}
async function buildPdf(payload, onProgress){
  const { PDFLib, fontkit, fontBytes } = await ensurePdfAssets();
  const doc = await PDFLib.PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle('湖医刷题 Pro · ' + payload.subjectName + ' 题目导出');
  doc.setAuthor('湖医刷题 Pro');
  doc.setSubject(payload.scopeLabel);
  doc.setCreator('湖医刷题 Pro');
  doc.setProducer('湖医刷题 Pro');
  // 完整嵌入 TTF：部分手机阅读器不接受 pdf-lib 对 TrueType 的运行时子集化，
  // 关闭子集化可避免字体表损坏、文字缺失或 PDF 打不开；字体流由 PDF 压缩。
  const font = await doc.embedFont(fontBytes, {subset:false});
  const pw = 595.28, ph = 841.89, margin = 42, contentW = pw - margin * 2;
  const ink = PDFLib.rgb(0.09, 0.19, 0.17);
  const green = PDFLib.rgb(0.059, 0.369, 0.353);
  const gray = PDFLib.rgb(0.38, 0.47, 0.45);
  const muted = PDFLib.rgb(0.54, 0.61, 0.59);
  let page = null, y = 0, pageNo = 0, totalPages = 0;

  function header(){
    page.drawText(pdfSafe('湖医刷题 Pro · ' + payload.subjectName), {x: margin, y: ph - 30, size: 8.5, font, color: muted});
    page.drawText(pdfSafe('第 ' + pageNo + ' 页'), {x: pw - margin - 26, y: ph - 30, size: 8.5, font, color: muted});
    page.drawLine({start:{x:margin,y:ph-37}, end:{x:pw-margin,y:ph-37}, thickness:0.5, color:PDFLib.rgb(0.82,0.87,0.86)});
  }
  function footer(){
    page.drawText(pdfSafe('湖医刷题 Pro · 仅供学习参考'), {x: margin, y: 24, size: 8, font, color: muted});
  }
  function newPage(){
    page = doc.addPage([pw, ph]);
    pageNo++;
    y = ph - 56;
    header();
    footer();
  }
  function line(){ page.drawLine({start:{x:margin,y:y+5}, end:{x:pw-margin,y:y+5}, thickness:0.7, color:PDFLib.rgb(0.82,0.87,0.86)}); y -= 4; }
  function drawText(s, size, color, indent, lineH, after){
    indent = indent || 0; lineH = lineH || size * 1.5; after = after || 0;
    const maxW = contentW - indent;
    const text = pdfSafe(s);
    const lines = wrapText(text, size, maxW);
    for(let i = 0; i < lines.length; i++){
      if(y - lineH < 38) newPage();
      page.drawText(lines[i], {x: margin + indent, y: y - size, size, font, color});
      y -= lineH;
    }
    y -= after;
  }
  function wrapText(text, size, maxW){
    const out = [];
    const paragraphs = String(text).split('\n');
    paragraphs.forEach(par => {
      if(!par){ out.push(''); return; }
      let line = '', width = 0;
      for(const ch of Array.from(par)){
        const w = charWidth(ch, size);
        if(line && width + w > maxW){
          out.push(line);
          line = '';
          width = 0;
        }
        if(w > maxW && !line){
          out.push(ch);
          continue;
        }
        line += ch;
        width += w;
      }
      if(line) out.push(line);
    });
    return out;
  }
  const widthCache = new Map();
  function charWidth(ch, size){
    const key = size + '|' + ch;
    if(widthCache.has(key)) return widthCache.get(key);
    let w = 0;
    try{ w = font.widthOfTextAtSize(ch, size); }catch(_){}
    if(!isFinite(w) || w <= 0) w = ch.charCodeAt(0) > 255 ? size : size * 0.55;
    widthCache.set(key, w);
    return w;
  }
  function ensure(space){ if(y - space < 38) newPage(); }
  function drawQuestion(q, n){
    ensure(108);
    drawText(questionTitle(q, n), 11, green, 0, 16, 1);
    drawText(cleanText(q.s), 10.5, ink, 0, 15.5, 1);
    optionEntries(q).forEach(o => drawText(o.letter + '. ' + o.text, 10, gray, 14, 14.5));
    drawText('答案：' + answerText(q), 10.5, green, 0, 15, 1);
    drawText('解析：' + analysisText(q), 10, gray, 0, 14.5, 2);
    const note = imageNote(q);
    if(note) drawText('（' + note + '）', 8.5, muted, 0, 13);
    y -= 4;
  }

  newPage();
  page.drawText(pdfSafe('湖医刷题 Pro · 题目导出'), {x: margin, y: y - 22, size: 21, font, color: green});
  y -= 42;
  page.drawText(pdfSafe(payload.subjectName), {x: margin, y: y - 14, size: 16, font, color: ink});
  y -= 32;
  drawText('导出范围：' + payload.scopeLabel, 9.5, gray, 0, 15);
  drawText('共 ' + payload.count + ' 题 · 导出时间：' + fmtDate(payload.at), 9.5, gray, 0, 15);
  drawText('答案与解析来自站点题库，仅供学习参考。', 9.5, muted, 0, 15, 4);
  line();

  let done = 0;
  for(const g of payload.groups){
    if(done > 0) newPage();
    drawText('第 ' + (g.index + 1) + ' 章 · ' + g.name, 14.5, green, 0, 22, 2);
    drawText('本章共 ' + g.questions.length + ' 题', 9, muted, 0, 14, 4);
    let i = 0;
    for(const q of g.questions){
      drawQuestion(q, ++i);
      done++;
      if(onProgress && done % 40 === 0){
        onProgress('正在排版 PDF ' + done + '/' + payload.count + ' 题…');
        await sleep(0);
      }
    }
  }
  totalPages = pageNo;
  if(onProgress) onProgress('正在写入 PDF…');
  const bytes = await doc.save();
  return bytes;
}

/* ---------------- 英语 PDF ---------------- */
async function buildEnglishPdf(payload, onProgress){
  const { PDFLib, fontkit, fontBytes, phonBytes } = await ensurePdfAssets();
  const doc = await PDFLib.PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle('湖医刷题 Pro · 英语学习 · ' + payload.word);
  doc.setAuthor('湖医刷题 Pro');
  doc.setSubject(payload.scopeLabel);
  doc.setCreator('湖医刷题 Pro');
  doc.setProducer('湖医刷题 Pro');
  const font = await doc.embedFont(fontBytes, {subset:false});
  const phonFont = await doc.embedFont(phonBytes, {subset:false});
  const pw = 595.28, ph = 841.89, margin = 46, contentW = pw - margin * 2;
  const ink = PDFLib.rgb(0.09, 0.19, 0.17);
  const green = PDFLib.rgb(0.059, 0.369, 0.353);
  const gray = PDFLib.rgb(0.38, 0.47, 0.45);
  const muted = PDFLib.rgb(0.54, 0.61, 0.59);
  let page = null, y = 0, pageNo = 0;

  function newPage(){
    page = doc.addPage([pw, ph]);
    pageNo++;
    y = ph - 58;
    page.drawText(pdfSafe('湖医刷题 Pro · 英语学习'), {x: margin, y: ph - 30, size: 8.5, font, color: muted});
    page.drawText(pdfSafe('第 ' + pageNo + ' 页'), {x: pw - margin - 26, y: ph - 30, size: 8.5, font, color: muted});
    page.drawLine({start:{x:margin,y:ph-37}, end:{x:pw-margin,y:ph-37}, thickness:0.5, color:PDFLib.rgb(0.82,0.87,0.86)});
    page.drawText(pdfSafe('湖医刷题 Pro · 仅供学习参考'), {x: margin, y: 24, size: 8, font, color: muted});
  }
  function wrapText(text, size, maxW, useFont){
    const out = [];
    const paragraphs = String(text).split('\n');
    paragraphs.forEach(par => {
      if(!par){ out.push(''); return; }
      let line = '', width = 0;
      for(const ch of Array.from(par)){
        const w = charWidth(ch, size, useFont);
        if(line && width + w > maxW){
          out.push(line);
          line = '';
          width = 0;
        }
        if(w > maxW && !line){
          out.push(ch);
          continue;
        }
        line += ch;
        width += w;
      }
      if(line) out.push(line);
    });
    return out;
  }
  const widthCache = new Map();
  function charWidth(ch, size, useFont){
    const key = (useFont === phonFont ? 'p' : 'c') + size + '|' + ch;
    if(widthCache.has(key)) return widthCache.get(key);
    let w = 0;
    try{ w = (useFont || font).widthOfTextAtSize(ch, size); }catch(_){}
    if(!isFinite(w) || w <= 0) w = ch.charCodeAt(0) > 255 ? size : size * 0.55;
    widthCache.set(key, w);
    return w;
  }
  function drawText(s, size, color, indent, lineH, after, useFont){
    indent = indent || 0; lineH = lineH || size * 1.5; after = after || 0;
    const maxW = contentW - indent;
    const lines = wrapText(pdfSafe(s), size, maxW, useFont);
    for(let i = 0; i < lines.length; i++){
      if(y - lineH < 40) newPage();
      page.drawText(lines[i], {x: margin + indent, y: y - size, size, font: useFont || font, color});
      y -= lineH;
    }
    y -= after;
  }

  newPage();
  page.drawText(pdfSafe('湖医刷题 Pro · 英语学习'), {x: margin, y: y - 22, size: 21, font, color: green});
  y -= 42;
  page.drawText(pdfSafe(payload.scopeLabel), {x: margin, y: y - 14, size: 14, font, color: ink});
  y -= 30;
  drawText('导出时间：' + fmtDate(payload.at), 9.5, gray, 0, 15);
  drawText('内容来自站点英语词库，仅供学习参考。', 9.5, muted, 0, 15, 2);
  page.drawLine({start:{x:margin,y:y+4}, end:{x:pw-margin,y:y+4}, thickness:0.7, color:PDFLib.rgb(0.82,0.87,0.86)});
  y -= 16;

  drawText(payload.word, 27, ink, 0, 34, 5);
  if(payload.phonetic) drawText(payload.phonetic, 9.5, gray, 0, 15, 4, phonFont);
  drawText('中文释义', 10.5, green, 0, 17, 2);
  drawText(payload.meaning || '暂无释义', 10.5, ink, 0, 16, 4);
  const tags = [];
  if(payload.cefr) tags.push('CEFR ' + payload.cefr);
  if(payload.freq) tags.push('真题 ' + U.fmtNum(payload.freq) + ' 句');
  if(payload.source) tags.push('搭配 ' + payload.source);
  if(tags.length) drawText('词库标签：' + tags.join(' · '), 8.5, gray, 0, 13, 2);
  drawText('掌握状态：' + payload.statusLabel + ' · 收藏：' + (payload.favorite ? '是' : '否'), 8.5, gray, 0, 13, 2);
  if(onProgress) onProgress('正在写入 PDF…');
  return await doc.save();
}

/* ---------------- 英语词表 PDF ---------------- */
async function buildEnglishListPdf(payload, onProgress){
  const { PDFLib, fontkit, fontBytes, phonBytes } = await ensurePdfAssets();
  const doc = await PDFLib.PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle('湖医刷题 Pro · 英语词表 · ' + payload.scopeLabel);
  doc.setAuthor('湖医刷题 Pro');
  doc.setSubject(payload.scopeLabel);
  doc.setCreator('湖医刷题 Pro');
  doc.setProducer('湖医刷题 Pro');
  const font = await doc.embedFont(fontBytes, {subset:false});
  const phonFont = await doc.embedFont(phonBytes, {subset:false});
  const pw = 595.28, ph = 841.89, margin = 42, contentW = pw - margin * 2;
  const ink = PDFLib.rgb(0.09, 0.19, 0.17);
  const green = PDFLib.rgb(0.059, 0.369, 0.353);
  const gray = PDFLib.rgb(0.38, 0.47, 0.45);
  const muted = PDFLib.rgb(0.54, 0.61, 0.59);
  let page = null, y = 0, pageNo = 0;

  function newPage(){
    page = doc.addPage([pw, ph]);
    pageNo++;
    y = ph - 56;
    page.drawText(pdfSafe('湖医刷题 Pro · 英语词表'), {x: margin, y: ph - 30, size: 8.5, font, color: muted});
    page.drawText(pdfSafe('第 ' + pageNo + ' 页'), {x: pw - margin - 26, y: ph - 30, size: 8.5, font, color: muted});
    page.drawLine({start:{x:margin,y:ph-37}, end:{x:pw-margin,y:ph-37}, thickness:0.5, color:PDFLib.rgb(0.82,0.87,0.86)});
    page.drawText(pdfSafe('湖医刷题 Pro · 仅供学习参考'), {x: margin, y: 24, size: 8, font, color: muted});
  }
  function wrapText(text, size, maxW, useFont){
    const out = [];
    const paragraphs = String(text).split('\n');
    paragraphs.forEach(par => {
      if(!par){ out.push(''); return; }
      let line = '', width = 0;
      for(const ch of Array.from(par)){
        const w = charWidth(ch, size, useFont);
        if(line && width + w > maxW){
          out.push(line);
          line = '';
          width = 0;
        }
        if(w > maxW && !line){
          out.push(ch);
          continue;
        }
        line += ch;
        width += w;
      }
      if(line) out.push(line);
    });
    return out;
  }
  const widthCache = new Map();
  function charWidth(ch, size, useFont){
    const key = (useFont === phonFont ? 'p' : 'c') + size + '|' + ch;
    if(widthCache.has(key)) return widthCache.get(key);
    let w = 0;
    try{ w = (useFont || font).widthOfTextAtSize(ch, size); }catch(_){}
    if(!isFinite(w) || w <= 0) w = ch.charCodeAt(0) > 255 ? size : size * 0.55;
    widthCache.set(key, w);
    return w;
  }
  function drawText(s, size, color, indent, lineH, after, useFont){
    indent = indent || 0; lineH = lineH || size * 1.5; after = after || 0;
    const maxW = contentW - indent;
    const lines = wrapText(pdfSafe(s), size, maxW, useFont);
    for(let i = 0; i < lines.length; i++){
      if(y - lineH < 40) newPage();
      page.drawText(lines[i], {x: margin + indent, y: y - size, size, font: useFont || font, color});
      y -= lineH;
    }
    y -= after;
  }

  newPage();
  page.drawText(pdfSafe('湖医刷题 Pro · 英语词表'), {x: margin, y: y - 22, size: 21, font, color: green});
  y -= 42;
  page.drawText(pdfSafe(payload.scopeLabel), {x: margin, y: y - 14, size: 14, font, color: ink});
  y -= 30;
  drawText('共 ' + U.fmtNum(payload.count) + ' 条 · 导出时间：' + fmtDate(payload.at), 9.5, gray, 0, 15);
  drawText('内容来自站点英语词库，仅供学习参考。', 9.5, muted, 0, 15, 2);
  page.drawLine({start:{x:margin,y:y+4}, end:{x:pw-margin,y:y+4}, thickness:0.7, color:PDFLib.rgb(0.82,0.87,0.86)});
  y -= 14;

  let done = 0;
  for(const e of payload.entries){
    drawText((done + 1) + '. ' + e.word, 11.2, ink, 0, 15, 0);
    if(e.phonetic) drawText(e.phonetic, 8.2, gray, 10, 12, 0, phonFont);
    drawText(e.meaning || '暂无释义', 9.2, gray, 10, 13.5, 0);
    const tags = [];
    if(e.cefr) tags.push('CEFR ' + e.cefr);
    if(e.freq) tags.push('真题 ' + U.fmtNum(e.freq) + ' 句');
    if(e.source) tags.push('搭配 ' + e.source);
    const meta = (tags.length ? tags.join(' · ') + ' · ' : '') + e.statusLabel + ' · 收藏：' + (e.favorite ? '是' : '否');
    drawText(meta, 7.8, muted, 10, 11.5, 2);
    done++;
    if(onProgress && done % 100 === 0){
      onProgress('正在排版 PDF ' + done + '/' + payload.count + ' 条…');
      await sleep(0);
    }
  }
  if(onProgress) onProgress('正在写入 PDF…');
  return await doc.save();
}

/* ---------------- 下载 ---------------- */
function download(data, filename, mime){
  const blob = new Blob([data], {type: mime});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 30000);
}

/* ---------------- 英语词条导出 ---------------- */
async function runEnglish(payload, format){
  const started = Date.now();
  try{
    ui.loading(true, format === 'pdf' ? '正在准备 PDF 组件…' : '正在生成 ' + FORMAT_NAME[format] + '…');
    let data, ext;
    if(format === 'md'){
      data = buildEnglishMarkdown(payload);
      ext = 'md';
    }else if(format === 'docx'){
      data = buildEnglishDocx(payload);
      ext = 'docx';
    }else if(format === 'pdf'){
      data = await buildEnglishPdf(payload, text => ui.loading(true, text));
      ext = 'pdf';
    }else{
      throw new Error('未知导出格式');
    }
    download(data, englishFileName(payload, ext), MIME[format]);
    ui.loading(false);
    ui.toast('已导出' + payload.kindLabel + ' · ' + FORMAT_NAME[format] + '（' + ((Date.now() - started) / 1000).toFixed(1) + 's）', 3200);
  }catch(e){
    console.error('english export failed', e);
    ui.loading(false);
    ui.toast('导出失败：' + (e.message || '请重试'));
  }
}
async function runEnglishList(payload, format){
  const started = Date.now();
  try{
    ui.loading(true, '正在整理 ' + U.fmtNum(payload.count) + ' 条词条…');
    await sleep(0);
    let data, ext;
    if(format === 'md'){
      data = buildEnglishListMarkdown(payload);
      ext = 'md';
    }else if(format === 'docx'){
      data = buildEnglishListDocx(payload);
      ext = 'docx';
    }else if(format === 'pdf'){
      data = await buildEnglishListPdf(payload, text => ui.loading(true, text));
      ext = 'pdf';
    }else{
      throw new Error('未知导出格式');
    }
    download(data, englishListFileName(payload, ext), MIME[format]);
    ui.loading(false);
    ui.toast('已导出 ' + U.fmtNum(payload.count) + ' 条 · ' + FORMAT_NAME[format] + '（' + ((Date.now() - started) / 1000).toFixed(1) + 's）', 3600);
  }catch(e){
    console.error('english list export failed', e);
    ui.loading(false);
    ui.toast('导出失败：' + (e.message || '请重试'));
  }
}
function openEnglish(item, meta){
  if(!item){ ui.toast('当前没有可导出的内容'); return; }
  meta = meta || {};
  const payload = englishPayload(item, meta, '');
  if(!payload.word){ ui.toast('当前词条为空，无法导出'); return; }
  const m = ui.modal({
    title: '导出' + payload.kindLabel + ' · ' + payload.word,
    className: 'export-modal eng-export-modal',
    html: `<p class="export-lead">导出当前显示的${U.esc(payload.kindLabel)}，生成后直接下载。全部在手机本地完成，不会改动学习进度。</p>
      <div class="export-form">
        <div class="export-field">
          <label>导出内容</label>
          <div class="eng-export-preview">
            <b>${U.esc(payload.word)}</b>
            <span>${U.esc(payload.meaning || '暂无释义')}</span>
          </div>
        </div>
        <div class="export-field">
          <label>文件格式</label>
          <div class="seg-ctrl export-format" id="engExportFormat" role="tablist" aria-label="导出格式">
            <button type="button" data-format="docx" class="on">DOCX</button>
            <button type="button" data-format="md">Markdown</button>
            <button type="button" data-format="pdf">PDF</button>
          </div>
        </div>
        <div class="export-summary" id="engExportSummary"></div>
        <p class="export-note">DOCX 适合打印和编辑；Markdown 适合二次排版；PDF 适合直接阅读。单条词条生成很快，请保持页面打开。</p>
      </div>`,
    actions: `<button class="btn btn-ghost" data-act="cancel" type="button">取消</button><button class="btn btn-primary" data-act="export" type="button">导出 DOCX</button>`
  });

  let format = 'docx';
  const summary = m.el.querySelector('#engExportSummary');
  const btn = m.el.querySelector('[data-act="export"]');
  function update(){
    summary.innerHTML = '<b>' + U.esc(payload.word) + '</b><span>1 条 · ' + FORMAT_NAME[format] + '</span>';
    btn.textContent = '导出 ' + FORMAT_NAME[format];
  }
  m.el.querySelectorAll('#engExportFormat [data-format]').forEach(b => {
    b.onclick = () => {
      format = b.dataset.format;
      m.el.querySelectorAll('#engExportFormat [data-format]').forEach(x => x.classList.toggle('on', x === b));
      update();
    };
  });
  m.el.querySelector('[data-act="cancel"]').onclick = () => m.close();
  update();
  btn.onclick = async () => {
    m.close();
    await runEnglish(Object.assign({}, payload, {format, at:new Date()}), format);
  };
}

/* ---------------- 弹窗 ---------------- */
async function open(subjectId, presetChapter){
  if(!subjectId){ ui.toast('请先选择科目'); return; }
  let s;
  try{ s = await D.loadSubjectMeta(subjectId); }
  catch(e){ ui.toast('科目加载失败：' + e.message); return; }
  const typeIndex = (window.HY_TYPE_INDEX || {})[subjectId] || {};
  const typeTotals = typeIndex.types || {};
  const types = TYPE_ORDER.filter(t => (typeTotals[t] || 0) > 0);
  if(!types.length){ ui.toast('本科暂时没有可导出的题目'); return; }

  const chapterOptions = '<option value="all">全部章节（' + U.fmtNum(s.count) + ' 题）</option>' +
    s.chapters.map(c => '<option value="' + U.escAttr(c.id) + '">第 ' + (s.chapters.indexOf(c) + 1) + ' 章 · ' + U.esc(c.name) + '（' + U.fmtNum(c.count) + ' 题）</option>').join('');
  const typeOptions = types.map(t => '<option value="' + U.escAttr(t) + '">' + U.esc(D.typeName(t)) + '（' + U.fmtNum(typeTotals[t] || 0) + ' 题）</option>').join('');
  const defaultChapter = presetChapter && s.chapters.some(c => c.id === presetChapter) ? presetChapter : 'all';
  const m = ui.modal({
    title: '导出题目 · ' + s.name,
    className: 'export-modal',
    html: `<p class="export-lead">选择范围与格式，生成后直接下载。支持按章节或按题型导出，全部在手机本地完成。</p>
      <div class="export-form">
        <div class="export-field">
          <label>导出方式</label>
          <div class="seg-ctrl export-mode" id="exportMode" role="tablist" aria-label="导出方式">
            <button type="button" data-mode="chapter" class="on">按章节</button>
            <button type="button" data-mode="type">按题型</button>
          </div>
        </div>
        <div class="export-field" id="exportChapterField">
          <label for="exportChapter">章节</label>
          <select class="input" id="exportChapter">${chapterOptions}</select>
        </div>
        <div class="export-field" id="exportTypeField" hidden>
          <label for="exportType">题型</label>
          <select class="input" id="exportType">${typeOptions}</select>
        </div>
        <div class="export-field">
          <label>文件格式</label>
          <div class="seg-ctrl export-format" id="exportFormat" role="tablist" aria-label="导出格式">
            <button type="button" data-format="docx" class="on">DOCX</button>
            <button type="button" data-format="md">Markdown</button>
            <button type="button" data-format="pdf">PDF</button>
          </div>
        </div>
        <div class="export-summary" id="exportSummary"></div>
        <p class="export-note" id="exportNote">DOCX 适合打印和编辑；Markdown 适合二次排版；PDF 适合直接阅读。全部章节或大量题目生成时间会稍长。</p>
      </div>`,
    actions: `<button class="btn btn-ghost" data-act="cancel" type="button">取消</button><button class="btn btn-primary" data-act="export" type="button">导出</button>`
  });

  let mode = 'chapter';
  let format = 'docx';
  const chapterSelect = m.el.querySelector('#exportChapter');
  const typeSelect = m.el.querySelector('#exportType');
  const chapterField = m.el.querySelector('#exportChapterField');
  const typeField = m.el.querySelector('#exportTypeField');
  const summary = m.el.querySelector('#exportSummary');
  const note = m.el.querySelector('#exportNote');
  const btn = m.el.querySelector('[data-act="export"]');
  chapterSelect.value = defaultChapter;

  function current(){
    if(mode === 'type'){
      const t = typeSelect.value;
      return { count: typeTotals[t] || 0, label: D.typeName(t), chapterName: '' };
    }
    const cid = chapterSelect.value;
    if(cid === 'all') return { count: s.count, label: '全部章节', chapterName: '' };
    const c = s.chapters.find(x => x.id === cid);
    return { count: c ? c.count : 0, label: c ? c.name : '章节', chapterName: c ? c.name : '' };
  }
  function update(){
    const cur = current();
    chapterField.hidden = mode !== 'chapter';
    typeField.hidden = mode !== 'type';
    const formatName = FORMAT_NAME[format];
    summary.innerHTML = '<b>' + U.esc(cur.label) + '</b><span>预计 ' + U.fmtNum(cur.count) + ' 题 · ' + formatName + '</span>';
    btn.textContent = cur.count ? '导出 ' + formatName : '暂无可导出题目';
    btn.disabled = !cur.count;
    note.textContent = cur.count > 1500
      ? '题量较大，生成文件可能需要数秒；PDF 需要先加载中文字体，请保持页面打开。'
      : 'DOCX 适合打印和编辑；Markdown 适合二次排版；PDF 适合直接阅读。';
  }

  m.el.querySelectorAll('#exportMode [data-mode]').forEach(b => {
    b.onclick = () => {
      mode = b.dataset.mode;
      m.el.querySelectorAll('#exportMode [data-mode]').forEach(x => x.classList.toggle('on', x === b));
      update();
    };
  });
  m.el.querySelectorAll('#exportFormat [data-format]').forEach(b => {
    b.onclick = () => {
      format = b.dataset.format;
      m.el.querySelectorAll('#exportFormat [data-format]').forEach(x => x.classList.toggle('on', x === b));
      update();
    };
  });
  chapterSelect.onchange = update;
  typeSelect.onchange = update;
  m.el.querySelector('[data-act="cancel"]').onclick = () => m.close();
  update();

  btn.onclick = async () => {
    if(btn.disabled) return;
    const cur = current();
    const cfg = {
      subjectId, subjectName: s.name, mode, chapterId: chapterSelect.value, chapterName: cur.chapterName,
      type: mode === 'type' ? typeSelect.value : '', format,
      scopeLabel: mode === 'chapter' ? ('按章节：' + cur.label) : ('按题型：' + D.typeName(typeSelect.value)),
      expectedCount: cur.count
    };
    m.close();
    await run(cfg);
  };
}

/* ---------------- 执行导出 ---------------- */
async function run(cfg){
  const started = Date.now();
  try{
    ui.loading(true, '正在读取题目…');
    const { meta, groups } = await collectGroups(cfg, text => ui.loading(true, text));
    const count = groups.reduce((n, g) => n + g.questions.length, 0);
    if(!count){ ui.loading(false); ui.toast('所选范围没有题目'); return; }
    const payload = {
      subjectId: cfg.subjectId, subjectName: cfg.subjectName, mode: cfg.mode,
      scopeLabel: cfg.scopeLabel, groups, count, at: new Date(), format: cfg.format
    };
    ui.loading(true, cfg.format === 'pdf' ? '正在准备 PDF 组件…' : '正在生成 ' + FORMAT_NAME[cfg.format] + '…');
    let data, ext, mime;
    if(cfg.format === 'md'){
      data = buildMarkdown(payload);
      ext = 'md';
      mime = MIME.md;
    }else if(cfg.format === 'docx'){
      data = buildDocx(payload);
      ext = 'docx';
      mime = MIME.docx;
    }else if(cfg.format === 'pdf'){
      data = await buildPdf(payload, text => ui.loading(true, text));
      ext = 'pdf';
      mime = MIME.pdf;
    }else{
      throw new Error('未知导出格式');
    }
    const filename = makeFileName(cfg.subjectName, cfg, ext);
    download(data, filename, mime);
    ui.loading(false);
    ui.toast('已导出 ' + count + ' 题 · ' + FORMAT_NAME[cfg.format] + '（' + ((Date.now() - started) / 1000).toFixed(1) + 's）', 3200);
  }catch(e){
    console.error('export failed', e);
    ui.loading(false);
    ui.toast('导出失败：' + (e.message || '请重试'));
  }
}

HY.exporter = { open, openEnglish, run, runEnglishList, buildMarkdown, buildDocx, buildPdf, buildEnglishMarkdown, buildEnglishDocx, buildEnglishPdf, buildEnglishListMarkdown, buildEnglishListDocx, buildEnglishListPdf, _cleanText: cleanText, _optionEntries: optionEntries, _answerText: answerText, _englishPayload: englishPayload };
})();
