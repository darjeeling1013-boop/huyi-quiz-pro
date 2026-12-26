/* ============================================================
   湖医刷题 Pro · 云同步（GitHub Gist，自定义补丁）
   - 用户填一个 GitHub Token（只存在本机浏览器里），网页通过 api.github.com
     读写一个私密 Gist 文件（huyi-quiz-sync.json）作为中转。
   - 与局域网同步共用同一套合并规则：每台设备记录上次同步后的基线，
     只上传新增/修改/删除，按记录时间戳取较新（LWW），删除用墓碑同步。
   - 设置（字号/主题）不参与云同步。
   ============================================================ */
(function(){
  if(typeof window === 'undefined') return;
  var TOKEN_KEY = 'hy_cloud_token';
  var GIST_KEY = 'hy_cloud_gist';
  var STATUS_KEY = 'hy_cloud_status';
  var META_KEY = 'cloudState';
  var FILE_NAME = 'huyi-quiz-sync.json';
  var API = 'https://api.github.com';
  var STORES = ['progress','wrong','fav','notes','marks','sessions','exams','daily'];
  var KEYFIELD = { progress:'qid', wrong:'qid', fav:'qid', notes:'qid', marks:'qid', sessions:'id', exams:'id', daily:'date' };
  var POLL_MS = 8000;

  function token(){ try{ return (localStorage.getItem(TOKEN_KEY) || '').trim(); }catch(e){ return ''; } }
  function gistId(){ try{ return localStorage.getItem(GIST_KEY) || ''; }catch(e){ return ''; } }
  function setGistId(id){ try{ if(id) localStorage.setItem(GIST_KEY, id); else localStorage.removeItem(GIST_KEY); }catch(e){} }
  function setStatus(text, isErr){
    try{ localStorage.setItem(STATUS_KEY, JSON.stringify({ text: text, err: !!isErr, at: Date.now() })); }catch(e){}
    try{ window.dispatchEvent(new CustomEvent('hy-cloud-status')); }catch(e){}
  }
  function savedStatus(){
    try{ var s = JSON.parse(localStorage.getItem(STATUS_KEY) || 'null'); return s || null; }catch(e){ return null; }
  }
  function statusText(){
    if(!token()) return '未启用：填入 GitHub Token 后保存即可开启云同步。';
    var s = savedStatus();
    if(!s) return '已启用 · 等待首次同步…';
    if(s.err) return '同步遇到问题：' + s.text;
    return '已启用 · ' + s.text;
  }
  function clock(){
    var d = new Date();
    function p(n){ return (n < 10 ? '0' : '') + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  /* ---------------- 同步基线（独立于局域网同步的元数据） ---------------- */
  var metaDbPromise = null;
  function openMeta(){
    if(metaDbPromise) return metaDbPromise;
    metaDbPromise = new Promise(function(resolve, reject){
      var req = indexedDB.open('hy_sync_meta', 1);
      req.onupgradeneeded = function(){ var db = req.result; if(!db.objectStoreNames.contains('meta')) db.createObjectStore('meta'); };
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error); };
    });
    return metaDbPromise;
  }
  function loadMeta(){
    return openMeta().then(function(db){
      return new Promise(function(resolve){
        try{
          var tx = db.transaction('meta', 'readonly');
          var r = tx.objectStore('meta').get(META_KEY);
          r.onsuccess = function(){ resolve(r.result || null); };
          r.onerror = function(){ resolve(null); };
        }catch(e){ resolve(null); }
      });
    }).catch(function(){ return null; });
  }
  function saveMeta(meta){
    return openMeta().then(function(db){
      return new Promise(function(resolve){
        try{
          var tx = db.transaction('meta', 'readwrite');
          tx.objectStore('meta').put(meta, META_KEY);
          tx.oncomplete = function(){ resolve(); };
          tx.onerror = function(){ resolve(); };
        }catch(e){ resolve(); }
      });
    }).catch(function(){});
  }

  /* ---------------- 工具 ---------------- */
  function stable(v){
    if(v === null || typeof v !== 'object') return JSON.stringify(v);
    if(Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    var keys = Object.keys(v).sort();
    return '{' + keys.map(function(k){ return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
  }
  function toMap(data){
    var out = {};
    STORES.forEach(function(st){
      var m = out[st] = {};
      var arr = (data && data[st]) || [];
      for(var i = 0; i < arr.length; i++){
        var rec = arr[i];
        if(rec && rec[KEYFIELD[st]] != null) m[String(rec[KEYFIELD[st]])] = rec;
      }
    });
    return out;
  }
  function recTime(st, rec){
    if(!rec) return 0;
    var t = 0;
    if(st === 'progress') t = rec.lastAt;
    else if(st === 'wrong') t = rec.lastWrongAt || rec.firstWrongAt;
    else if(st === 'fav') t = rec.addedAt;
    else if(st === 'notes') t = rec.updatedAt || rec.createdAt;
    else if(st === 'marks') t = rec.updatedAt || rec.addedAt;
    else if(st === 'sessions') t = rec.updatedAt || rec.startedAt;
    else if(st === 'exams') t = rec.updatedAt || rec.submittedAt || rec.finishedAt || rec.startedAt;
    else if(st === 'daily') t = rec.date ? Date.parse(rec.date) : 0;
    return Number(t) || 0;
  }
  function buildOps(base, local){
    var ops = [];
    var now = Date.now();
    STORES.forEach(function(st){
      var baseM = base[st] || {};
      var localM = local[st] || {};
      Object.keys(localM).forEach(function(key){
        var rec = localM[key];
        var b = baseM[key];
        if(!b || stable(b.rec) !== stable(rec)){
          var ts = now;
          var rt = recTime(st, rec);
          if(!b && rt > 0) ts = rt;
          else if(rt > ts) ts = rt;
          ops.push({ store: st, key: key, ts: ts, del: false, rec: rec });
        }
      });
      Object.keys(baseM).forEach(function(key){
        if(!Object.prototype.hasOwnProperty.call(localM, key)){
          ops.push({ store: st, key: key, ts: now, del: true });
        }
      });
    });
    return ops;
  }

  /* ---------------- 压缩/编码：让 Gist 文件保持很小 ---------------- */
  function encodeState(obj){
    var json = JSON.stringify(obj);
    if(window.pako && pako.deflate){
      try{
        var bytes = pako.deflate(json);
        var bin = '';
        var chunk = 0x8000;
        for(var i = 0; i < bytes.length; i += chunk){
          bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return JSON.stringify({ enc: 'deflate+b64', v: 1, data: btoa(bin) });
      }catch(e){}
    }
    return JSON.stringify({ enc: 'json', v: 1, data: obj });
  }
  function decodeState(text){
    var wrap = JSON.parse(String(text || '{}'));
    if(wrap && wrap.enc === 'deflate+b64'){
      var bin = atob(wrap.data);
      var bytes = new Uint8Array(bin.length);
      for(var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return JSON.parse(pako.inflate(bytes, { toText: true }));
    }
    if(wrap && wrap.enc === 'json') return wrap.data || {};
    return wrap || {};
  }

  /* ---------------- GitHub API ---------------- */
  function ghFetch(path, opts){
    opts = opts || {};
    var h = { 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + token() };
    if(opts.body) h['Content-Type'] = 'application/json';
    return fetch(API + path, { method: opts.method || 'GET', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: 'no-store' })
      .then(function(res){
        if(res.status === 401) throw new Error('令牌无效或已过期（401）');
        if(res.status === 403) throw new Error('GitHub 拒绝访问（403，可能是令牌权限不足或频率限制）');
        if(res.status === 404) throw new Error('未找到云端存档（404）');
        if(!res.ok) throw new Error('GitHub 返回 ' + res.status);
        return res.json();
      });
  }
  function findOrCreateGist(){
    var id = gistId();
    if(id){
      return ghFetch('/gists/' + encodeURIComponent(id)).then(function(g){ return g; })
        .catch(function(err){
          if(String(err.message).indexOf('404') >= 0 || String(err.message).indexOf('未找到') >= 0){
            setGistId('');
            return findOrCreateGist();
          }
          throw err;
        });
    }
    return ghFetch('/gists?per_page=100').then(function(list){
      if(Array.isArray(list)){
        for(var i = 0; i < list.length; i++){
          var g = list[i];
          if(g && g.files && g.files[FILE_NAME]){ setGistId(g.id); return g; }
        }
      }
      var initial = { app:'huYiQuizCloud', schema:1, rev:0, updatedAt:0, entries:{} };
      return ghFetch('/gists', { method:'POST', body: { description:'HuYi Quiz Pro 学习进度同步（自动生成，请勿删除）', public:false, files: { 'huyi-quiz-sync.json': { content: encodeState(initial) } } } })
        .then(function(g){ setGistId(g.id); return g; });
    });
  }
  function readRemoteState(gist){
    var f = gist && gist.files && gist.files[FILE_NAME];
    if(!f) return Promise.resolve({ rev: 0, entries: {} });
    var getText;
    if(f.truncated && f.raw_url){
      getText = fetch(f.raw_url, { cache: 'no-store' }).then(function(r){
        if(r.headers.get('content-encoding')) return r.text();
        // raw.githubusercontent.com 可能返回 gzip 内容，交给浏览器自动解码
        return r.text();
      });
    } else {
      getText = Promise.resolve(f.content || '{}');
    }
    return getText.then(function(txt){
      var st = decodeState(txt);
      var entries = {};
      if(st && st.entries){
        if(Array.isArray(st.entries)){
          st.entries.forEach(function(e){ if(e && e.store && e.key != null) entries[e.store + '|' + e.key] = e; });
        } else {
          Object.keys(st.entries).forEach(function(k){ var e = st.entries[k]; if(e && e.store && e.key != null) entries[e.store + '|' + e.key] = e; });
        }
      }
      return { rev: Number(st && st.rev) || 0, entries: entries };
    });
  }

  /* ---------------- 主同步流程 ---------------- */
  var syncing = false;
  function syncOnce(opts){
    opts = opts || {};
    if(syncing) return Promise.resolve();
    if(!token()) return Promise.resolve();
    if(!window.HY || !HY.db) return Promise.resolve();
    syncing = true;
    var localChanged = false;
    var hadLocalChanges = false;
    var manual = !!opts.manual;
    return findOrCreateGist()
      .then(function(gist){
        return readRemoteState(gist).then(function(remote){
          return HY.db.exportAll().then(function(backup){
            var local = toMap(backup.data);
            return loadMeta().then(function(meta){
              if(!meta || !meta.stores) meta = { rev: 0, stores: {} };
              STORES.forEach(function(st){ if(!meta.stores[st]) meta.stores[st] = {}; });
              var ops = buildOps(meta.stores, local);
              hadLocalChanges = ops.length > 0;

              // 远端合并
              var merged = {};
              Object.keys(remote.entries).forEach(function(k){
                var e = remote.entries[k];
                merged[k] = { store: e.store, key: String(e.key), ts: Number(e.ts) || 0, del: !!e.del, rec: e.del ? null : e.rec };
              });
              var accepted = false;
              ops.forEach(function(op){
                var k = op.store + '|' + op.key;
                var cur = merged[k];
                if(cur && Number(cur.ts) > Number(op.ts)) return;
                if(cur && Number(cur.ts) === Number(op.ts) && cur.del === op.del && (op.del || stable(cur.rec) === stable(op.rec))) return;
                merged[k] = { store: op.store, key: String(op.key), ts: Number(op.ts), del: !!op.del, rec: op.del ? null : op.rec };
                accepted = true;
              });

              // 合并结果应用到本地，并生成新基线
              var nextBase = {};
              STORES.forEach(function(st){ nextBase[st] = {}; });
              var work = Promise.resolve();
              Object.keys(merged).forEach(function(k){
                var e = merged[k];
                var st = e.store;
                if(STORES.indexOf(st) < 0) return;
                var key = String(e.key);
                if(e.del){
                  if(local[st] && Object.prototype.hasOwnProperty.call(local[st], key)){
                    delete local[st][key];
                    localChanged = true;
                    work = work.then(function(){ return HY.db.del(st, key).catch(function(){}); });
                  }
                  return;
                }
                if(e.rec == null) return;
                nextBase[st][key] = { ts: Number(e.ts) || 0, rec: e.rec };
                if(!local[st][key] || stable(local[st][key]) !== stable(e.rec)){
                  local[st][key] = e.rec;
                  localChanged = true;
                  work = work.then(function(){ return HY.db.put(st, e.rec).catch(function(){}); });
                }
              });

              // 本地有、但远端和基线都没有的记录（通常是首次开启云同步）也要保留进基线
              STORES.forEach(function(st){
                Object.keys(local[st] || {}).forEach(function(key){
                  if(!nextBase[st][key]) nextBase[st][key] = { ts: recTime(st, local[st][key]) || Date.now(), rec: local[st][key] };
                });
              });

              return work.then(function(){
                var newRev = remote.rev;
                var needWrite = accepted || ops.length > 0 || (remote.rev === 0 && Object.keys(merged).length > 0);
                var writeStep = Promise.resolve();
                if(needWrite){
                  newRev = Math.max(Number(remote.rev) || 0, 0) + 1;
                  var outEntries = {};
                  Object.keys(merged).forEach(function(k){
                    var e = merged[k];
                    outEntries[k] = { store: e.store, key: e.key, ts: e.ts, del: e.del, rec: e.rec };
                  });
                  var state = { app: 'huYiQuizCloud', schema: 1, rev: newRev, updatedAt: Date.now(), entries: outEntries };
                  writeStep = ghFetch('/gists/' + encodeURIComponent(gist.id), { method: 'PATCH', body: { files: { 'huyi-quiz-sync.json': { content: encodeState(state) } } } })
                    .then(function(){ /* ok */ });
                }
                return writeStep.then(function(){
                  return saveMeta({ rev: newRev, stores: nextBase }).then(function(){
                    if(localChanged){
                      if(!document.body.classList.contains('practice-mode')){
                        try{ window.dispatchEvent(new Event('hashchange')); }catch(e){}
                      }
                      setStatus('已同步另一台设备的进度 · ' + clock(), false);
                    } else if(hadLocalChanges || accepted){
                      setStatus('进度已同步 · ' + clock(), false);
                    } else if(manual){
                      setStatus('已是最新 · ' + clock(), false);
                    } else if(!savedStatus()){
                      setStatus('已连接云端 · ' + clock(), false);
                    }
                    return true;
                  });
                });
              });
            });
          });
        });
      })
      .catch(function(err){
        setStatus(err && err.message ? err.message : '同步失败', true);
      })
      .then(function(){ syncing = false; });
  }

  /* ---------------- 对外接口 ---------------- */
  function setToken(v){
    v = String(v || '').trim();
    try{
      if(v) localStorage.setItem(TOKEN_KEY, v);
      else localStorage.removeItem(TOKEN_KEY);
    }catch(e){}
    if(!v){ setStatus('未启用', false); return Promise.resolve(false); }
    // 换令牌时重新在云端查找/创建存档
    setGistId('');
    setStatus('正在验证令牌并连接云端…', false);
    return ghFetch('/user').then(function(u){
      setStatus('已连接账号 ' + (u.login || '') + '，正在同步…', false);
      return syncOnce({ manual: true }).then(function(){ return true; });
    }).catch(function(err){
      setStatus('令牌验证失败：' + (err && err.message || '未知错误'), true);
      return false;
    });
  }
  function disable(){
    try{ localStorage.removeItem(TOKEN_KEY); }catch(e){}
    setGistId('');
    setStatus('未启用', false);
  }

  setTimeout(function(){ syncOnce(); }, 2500);
  setInterval(function(){
    if(!document.hidden && token()) syncOnce();
  }, POLL_MS);
  document.addEventListener('visibilitychange', function(){ if(!document.hidden && token()) syncOnce(); });
  window.addEventListener('online', function(){ if(token()) syncOnce(); });

  window.HY = window.HY || {};
  HY.cloud = {
    token: token,
    enabled: function(){ return !!token(); },
    status: statusText,
    setToken: setToken,
    disable: disable,
    syncNow: function(){ return syncOnce({ manual: true }); }
  };
})();
