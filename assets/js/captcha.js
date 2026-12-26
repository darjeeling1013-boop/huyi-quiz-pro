(function(){
  'use strict';

  const gate = document.getElementById('humanGate');
  const canvas = document.getElementById('gateCanvas');
  if(!gate || !canvas) return;

  const ctx = canvas.getContext('2d');
  if(!ctx){
    const stage = canvas.parentElement;
    if(stage) stage.innerHTML = '<p style="padding:18px;color:#F4FAF7;font-size:13px;line-height:1.6">当前浏览器不支持图形校验，请更换浏览器后重试。</p>';
    return;
  }

  const card = document.getElementById('gateCard');
  const promptEl = document.getElementById('gatePrompt');
  const dotsEl = document.getElementById('gateDots');
  const feedbackEl = document.getElementById('gateFeedback');
  const resetBtn = document.getElementById('gateReset');

  const version = (window.HY_MANIFEST && window.HY_MANIFEST.version) || '0.0.0';
  const patchNo = parseInt(String(version).split('.')[2] || '0', 10) || 0;
  const reducedMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const SYMBOLS = {
    moon:    { label:'月亮', color:'#F3D7A1' },
    leaf:    { label:'叶子', color:'#B7DDBF' },
    drop:    { label:'水滴', color:'#A9D5DB' },
    star:    { label:'星星', color:'#F4C978' },
    heart:   { label:'爱心', color:'#F0A398' },
    sun:     { label:'太阳', color:'#9FD9C8' },
    diamond: { label:'菱形', color:'#C5DCC8' },
    paw:     { label:'猫爪', color:'#E9C3AE' }
  };

  // 每个版本按补丁号轮换一组题；换一题只在本组附近游走，不锁死。
  const CHALLENGES = [
    { targets:['moon','leaf','drop'] },
    { targets:['star','heart','sun'] },
    { targets:['leaf','drop','star'] },
    { targets:['moon','star','heart'] },
    { targets:['sun','leaf','diamond'] },
    { targets:['paw','moon','drop'] },
    { targets:['diamond','star','sun'] },
    { targets:['heart','leaf','moon'] },
    { targets:['drop','paw','star'] },
    { targets:['sun','diamond','heart'] }
  ];

  let challenge = null;
  let tiles = [];
  let step = 0;
  let selected = [];
  let hoverGlyph = '';
  let wrongUntil = 0;
  let wrongLock = false;
  let success = false;
  let successAt = 0;
  let finishing = false;
  let attempt = 0;
  let lastW = 0;
  let lastH = 0;

  function shuffle(list){
    const a = list.slice();
    for(let i=a.length-1;i>0;i--){
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function buildChallenge(index){
    const def = CHALLENGES[((index % CHALLENGES.length) + CHALLENGES.length) % CHALLENGES.length];
    const targets = def.targets.slice();
    const decoys = Object.keys(SYMBOLS).filter(k => targets.indexOf(k) < 0);
    const picked = shuffle(decoys).slice(0, 6 - targets.length);
    challenge = { targets, glyphs: shuffle(targets.concat(picked)) };
    step = 0;
    selected = [];
    hoverGlyph = '';
    wrongUntil = 0;
    wrongLock = false;
    success = false;
    successAt = 0;
    finishing = false;
    card.classList.remove('is-success');
    setFeedback('答错会重置，可一直重试', '');
    renderPrompt();
    renderDots();
  }

  function renderPrompt(){
    if(!challenge) return;
    promptEl.innerHTML = challenge.targets.map(key => {
      const s = SYMBOLS[key];
      return '<span class="gate-token"><i style="--c:' + s.color + '"></i>' + s.label + '</span>';
    }).join('<span class="gate-arrow">→</span>');
    canvas.setAttribute('aria-label', '真人校验：按顺序点击 ' + challenge.targets.map(k => SYMBOLS[k].label).join('、'));
  }

  function renderDots(){
    if(!challenge) return;
    dotsEl.innerHTML = challenge.targets.map(() => '<span></span>').join('');
  }

  function paintDots(){
    if(!challenge) return;
    const nodes = dotsEl.querySelectorAll('span');
    for(let i=0;i<nodes.length;i++){
      nodes[i].className = i < step ? 'done' : (i === step && !success ? 'active' : '');
    }
  }

  function setFeedback(text, type){
    feedbackEl.textContent = text;
    feedbackEl.className = 'gate-feedback' + (type ? ' is-' + type : '');
  }

  function roundRect(c, x, y, w, h, r){
    const rr = Math.min(r, w/2, h/2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }

  function drawSymbol(c, key, cx, cy, size, color){
    const s = size / 66;
    c.save();
    c.translate(cx, cy);
    c.scale(s, s);
    c.fillStyle = color;
    c.strokeStyle = color;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.lineWidth = 3.2;

    if(key === 'moon'){
      c.beginPath();
      c.arc(0, 0, 24, 0, Math.PI * 2);
      c.arc(10, -3, 19, 0, Math.PI * 2);
      c.fill('evenodd');
    }else if(key === 'leaf'){
      c.beginPath();
      c.moveTo(-24, -10);
      c.bezierCurveTo(-12, -29, 18, -29, 25, -5);
      c.bezierCurveTo(28, 16, 7, 28, -13, 19);
      c.bezierCurveTo(-24, 14, -29, 2, -24, -10);
      c.fill();
      c.beginPath();
      c.moveTo(-20, 18);
      c.lineTo(-6, 1);
      c.stroke();
    }else if(key === 'drop'){
      c.beginPath();
      c.moveTo(0, -28);
      c.bezierCurveTo(-5, -17, -22, 0, -22, 10);
      c.bezierCurveTo(-22, 23, -12, 29, 0, 29);
      c.bezierCurveTo(12, 29, 22, 23, 22, 10);
      c.bezierCurveTo(22, 0, 5, -17, 0, -28);
      c.fill();
    }else if(key === 'star'){
      c.beginPath();
      for(let i=0;i<10;i++){
        const angle = -Math.PI/2 + i * Math.PI/5;
        const r = i % 2 === 0 ? 27 : 11;
        const x = Math.cos(angle) * r, y = Math.sin(angle) * r;
        if(i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.closePath();
      c.fill();
    }else if(key === 'heart'){
      c.beginPath();
      c.moveTo(0, 24);
      c.bezierCurveTo(-6, 16, -28, 3, -28, -11);
      c.bezierCurveTo(-28, -25, -11, -28, 0, -15);
      c.bezierCurveTo(11, -28, 28, -25, 28, -11);
      c.bezierCurveTo(28, 3, 6, 16, 0, 24);
      c.fill();
    }else if(key === 'sun'){
      c.beginPath();
      c.arc(0, 0, 13, 0, Math.PI * 2);
      c.fill();
      for(let i=0;i<8;i++){
        const a = i * Math.PI / 4;
        c.beginPath();
        c.moveTo(Math.cos(a) * 21, Math.sin(a) * 21);
        c.lineTo(Math.cos(a) * 29, Math.sin(a) * 29);
        c.stroke();
      }
    }else if(key === 'diamond'){
      c.beginPath();
      c.moveTo(0, -28);
      c.lineTo(24, 0);
      c.lineTo(0, 28);
      c.lineTo(-24, 0);
      c.closePath();
      c.fill();
    }else if(key === 'paw'){
      c.beginPath();
      c.ellipse(0, 9, 17, 15, 0, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.ellipse(-17, -10, 8, 11, -.35, 0, Math.PI * 2);
      c.ellipse(-5, -20, 7, 10, -.1, 0, Math.PI * 2);
      c.ellipse(9, -19, 7, 10, .15, 0, Math.PI * 2);
      c.ellipse(19, -7, 7, 10, .4, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  function layoutTiles(){
    const w = lastW, h = lastH;
    if(!w || !h || !challenge) return;
    const pad = Math.max(8, Math.min(14, w * .035));
    const gap = Math.max(7, Math.min(11, w * .026));
    const cellW = (w - pad * 2 - gap * 2) / 3;
    const cellH = (h - pad * 2 - gap) / 2;
    const size = Math.min(cellW, cellH);
    tiles = challenge.glyphs.map((glyph, i) => {
      const col = i % 3, row = Math.floor(i / 3);
     // 横向和纵向都留一点呼吸空间，三列两行在手机上也能点准。
      const x = pad + col * (cellW + gap) + (cellW - size) / 2;
      const y = pad + row * (cellH + gap) + (cellH - size) / 2;
      return { glyph, x, y, w:size, h:size, cx:x + size/2, cy:y + size/2, size:size * .45 };
    });
  }

  function draw(){
    if(!ctx || !lastW || !lastH) return;
    const w = lastW, h = lastH;
    ctx.clearRect(0, 0, w, h);

    // 内侧的极淡网格，增加纸面/仪表面板的质感。
    ctx.save();
    ctx.strokeStyle = 'rgba(247,242,231,.045)';
    ctx.lineWidth = 1;
    const gs = Math.max(34, w / 8);
    for(let x=gs;x<w;x+=gs){ ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke(); }
    for(let y=gs;y<h;y+=gs){ ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke(); }
    ctx.restore();

    if(!challenge || !tiles.length) return;
    for(const tile of tiles){
      const isSelected = selected.indexOf(tile.glyph) >= 0;
      const isHover = hoverGlyph === tile.glyph;
      ctx.save();
      roundRect(ctx, tile.x, tile.y, tile.w, tile.h, Math.max(8, tile.w * .14));
      ctx.fillStyle = isSelected ? 'rgba(242,184,157,.16)' : (isHover ? 'rgba(247,242,231,.12)' : 'rgba(247,242,231,.065)');
      ctx.fill();
      ctx.strokeStyle = isSelected ? 'rgba(242,184,157,.92)' : (isHover ? 'rgba(247,242,231,.48)' : 'rgba(247,242,231,.16)');
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.stroke();
      drawSymbol(ctx, tile.glyph, tile.cx, tile.cy, tile.size, isSelected ? '#FFF7E8' : SYMBOLS[tile.glyph].color);
      if(isSelected){
        ctx.beginPath();
        ctx.arc(tile.x + tile.w - 10, tile.y + 10, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#9FD9C8';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(tile.x + tile.w - 13, tile.y + 10);
        ctx.lineTo(tile.x + tile.w - 11, tile.y + 12.5);
        ctx.lineTo(tile.x + tile.w - 7.5, tile.y + 7.5);
        ctx.strokeStyle = '#073E37';
        ctx.lineWidth = 1.7;
        ctx.stroke();
      }
      ctx.restore();
    }

    if(wrongUntil && performance.now() < wrongUntil){
      ctx.save();
      ctx.fillStyle = 'rgba(220,102,86,.18)';
      roundRect(ctx, 1, 1, w - 2, h - 2, 13);
      ctx.fill();
      ctx.restore();
    }

    if(success){
      const elapsed = (performance.now() - successAt) / 760;
      if(elapsed < 1){
        const cx = w/2, cy = h/2;
        const p = Math.min(1, elapsed);
        ctx.save();
        ctx.globalAlpha = (1 - p) * .55;
        ctx.strokeStyle = '#9FD9C8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 18 + p * Math.max(w,h) * .75, 0, Math.PI * 2);
        ctx.stroke();
        // 轻量的杏色纸屑，让“通过”的瞬间有庆祝感但不喧闹。
        for(let i=0;i<18;i++){
          const a = i * Math.PI * 2 / 18 + .5;
          const dist = 22 + p * (90 + (i % 5) * 18);
          const x = cx + Math.cos(a) * dist, y = cy + Math.sin(a) * dist;
          ctx.globalAlpha = (1 - p) * (.25 + (i % 3) * .16);
          ctx.fillStyle = i % 1 ? '#9FD9C8' : '#F4FAF7';
          ctx.beginPath();
          ctx.arc(x, y, 1.4 + (i % 3), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        requestAnimationFrame(draw);
      }
    }
  }

  function resize(){
    const rect = canvas.getBoundingClientRect();
    const w = Math.round(rect.width), h = Math.round(rect.height);
    if(!w || !h) return;
    if(w === lastW && h === lastH && tiles.length) return;
    lastW = w; lastH = h;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layoutTiles();
    draw();
    installDebug();
  }

  function tileAt(px, py){
    for(const tile of tiles){
      if(px >= tile.x - 4 && px <= tile.x + tile.w + 4 && py >= tile.y - 4 && py <= tile.y + tile.h + 4) return tile;
    }
    return null;
  }

  function flashWrong(){
    if(wrongLock || success) return;
    wrongLock = true;
    wrongUntil = performance.now() + 430;
    step = 0;
    selected = [];
    paintDots();
    setFeedback('顺序不对，已重置 · 再试一次', 'warn');
    card.classList.add('is-shaking');
    setTimeout(() => {
      card.classList.remove('is-shaking');
      wrongLock = false;
      wrongUntil = 0;
      draw();
    }, 440);
    draw();
  }

  function choose(tile){
    if(!tile || !challenge || success || wrongLock) return;
    const expected = challenge.targets[step];
    if(tile.glyph !== expected){
      flashWrong();
      return;
    }
    if(selected.indexOf(tile.glyph) < 0) selected.push(tile.glyph);
    step += 1;
    paintDots();
    draw();
    if(typeof navigator.vibrate === 'function') navigator.vibrate(10);

    if(step >= challenge.targets.length){
      success = true;
      successAt = performance.now();
      card.classList.add('is-success');
      setFeedback('验证通过 · 正在进入', 'ok');
      renderDots();
      paintDots();
      draw();
      setTimeout(finish, reducedMotion ? 180 : 620);
    }else{
      setFeedback('顺序正确，继续', 'ok');
    }
  }

  function finish(){
    if(finishing) return;
    finishing = true;
    gate.classList.add('is-out');
    document.body.classList.remove('hy-gate-open');
    setTimeout(() => {
      gate.setAttribute('aria-hidden', 'true');
      gate.remove();
      const main = document.getElementById('view') || document.querySelector('main');
      if(main){
        main.setAttribute('tabindex', '-1');
        try{ main.focus({ preventScroll:true }); }catch(e){}
      }
    }, reducedMotion ? 220 : 800);
  }

  function pointerPos(e){
    const r = canvas.getBoundingClientRect();
    return { x:e.clientX - r.left, y:e.clientY - r.top };
  }

  canvas.addEventListener('pointerdown', e => {
    e.preventDefault();
    if(success || wrongLock) return;
    const p = pointerPos(e);
    const tile = tileAt(p.x, p.y);
    if(tile) choose(tile);
  });
  canvas.addEventListener('pointermove', e => {
    if(success || wrongLock) return;
    const p = pointerPos(e);
    const tile = tileAt(p.x, p.y);
    const glyph = tile ? tile.glyph : '';
    if(glyph !== hoverGlyph){
      hoverGlyph = glyph;
      canvas.style.cursor = tile ? 'pointer' : 'default';
      draw();
    }
  });
  canvas.addEventListener('pointerleave', () => {
    hoverGlyph = '';
    canvas.style.cursor = 'default';
    draw();
  });
  canvas.addEventListener('keydown', e => {
    if(e.key === 'Enter' || e.key === ' ') e.preventDefault();
  });

  resetBtn.addEventListener('click', () => {
    if(success || finishing) return;
    attempt += 1;
    buildChallenge((patchNo + attempt) % CHALLENGES.length);
    hoverGlyph = '';
    resize();
    setFeedback('换了一道，慢慢来', '');
    try{ canvas.focus({ preventScroll:true }); }catch(e){}
  });

  document.addEventListener('keydown', e => {
    if(!gate.isConnected || success) return;
    if(e.key !== 'Tab') return;
    const focusables = Array.from(gate.querySelectorAll('button, canvas, [tabindex="0"]')).filter(x => !x.disabled && x.offsetParent !== null);
    if(!focusables.length) return;
    const first = focusables[0], last = focusables[focusables.length - 1];
    if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
  });

  function installDebug(){
    if(!(location.hostname === '127.0.0.1' || location.hostname === 'localhost' || location.hostname === '0.0.0.0')) return;
    window.__HY_GATE_DEBUG__ = {
      get targets(){ return challenge ? challenge.targets.slice() : []; },
      get glyphs(){ return challenge ? challenge.glyphs.slice() : []; },
      get step(){ return step; },
      get tiles(){ return tiles.map(t => ({ glyph:t.glyph, cx:t.cx, cy:t.cy, x:t.x, y:t.y, w:t.w, h:t.h })); },
      choose: function(glyph){ const t = tiles.find(x => x.glyph === glyph); if(t) choose(t); return !!(t && !success && !wrongLock); },
      center: function(glyph){ const t = tiles.find(x => x.glyph === glyph); return t ? { x:t.cx, y:t.cy } : null; }
    };
  }

  // 先布置画面，再让页面进入“被遮罩”状态；避免内容闪一下再被挡住。
  document.body.classList.add('hy-gate-open');
  buildChallenge(patchNo % CHALLENGES.length);
  lastW = 0; lastH = 0;
  resize();
  if(window.ResizeObserver){
    try{ new ResizeObserver(() => resize()).observe(canvas); }catch(e){}
  }
  window.addEventListener('resize', () => setTimeout(resize, 40));
  card.addEventListener('animationend', function(ev){
    if(ev.animationName === 'gateCardIn') card.classList.add('gate-ready');
  });
  setTimeout(() => { try{ card.focus({ preventScroll:true }); }catch(e){} }, 30);
})();
