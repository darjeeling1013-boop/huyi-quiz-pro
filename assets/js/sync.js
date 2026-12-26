/* ============================================================
   湖医刷题 Pro · 局域网自动同步（自定义补丁）
   PC 本地服务（server.ps1）提供 /__sync 接口，手机与电脑都连同一台电脑：
     - 每次做完整理出“相对上次同步的改动”（新增/修改/删除），发给服务端合并
     - 服务端按记录时间戳取较新的一条（LWW），并返回另一台设备的改动
     - 设置（字号/主题）不参与同步，各设备保持自己的界面偏好
   ============================================================ */
(function(){
  if(!/^https?:$/.test(location.protocol)) return;
  if(!window.HY || !HY.db) return;

  var API = '__sync';
  var STORES = ['progress','wrong','fav','notes','marks','sessions','exams','daily'];
  var KEYFIELD = { progress:'qid', wrong:'qid', fav:'qid', notes:'qid', marks:'qid', sessions:'id', exams:'id', daily:'date' };
  var META_DB = 'hy_sync_meta', META_STORE = 'meta', META_KEY = 'state';
  var POLL_MS = 4000;

  /* ---------------- 同步元数据（上次同步后的基线） ---------------- */
  var metaDbPromise = null;
  function openMeta(){
    if(metaDbPromise) return metaDbPromise;
    metaDbPromise = new Promise(function(resolve, reject){
      var req = indexedDB.open(META_DB, 1);
      req.onupgradeneeded = function(){ var db = req.result; if(!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE); };
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error); };
    });
    return metaDbPromise;
  }
  function loadMeta(){
    return openMeta().then(function(db){
      return new Promise(function(resolve){
        try{
          var tx = db.transaction(META_STORE, 'readonly');
          var r = tx.objectStore(META_STORE).get(META_KEY);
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
          var tx = db.transaction(META_STORE, 'readwrite');
          tx.objectStore(META_STORE).put(meta, META_KEY);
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

  /* ---------------- 应用服务端返回 ---------------- */
  function applyServerResponse(data, base, local){
    var localChanged = false;
    var nextBase = {};
    STORES.forEach(function(st){ nextBase[st] = {}; });

    function applyOne(st, key, del, rec, ts){
      if(STORES.indexOf(st) < 0) return;
      key = String(key);
      if(del){
        delete nextBase[st][key];
        if(local[st] && Object.prototype.hasOwnProperty.call(local[st], key)){
          delete local[st][key];
          localChanged = true;
          return HY.db.del(st, key);
        }
        return null;
      }
      if(rec == null) return null;
      nextBase[st][key] = { ts: Number(ts) || 0, rec: rec };
      if(!local[st][key] || stable(local[st][key]) !== stable(rec)){
        local[st][key] = rec;
        localChanged = true;
        return HY.db.put(st, rec);
      }
      return null;
    }

    function chain(task){
      return task ? task.catch(function(){}) : Promise.resolve();
    }

    var work = Promise.resolve();
    if(data.full){
      // 用服务端完整快照替换本地各表（不动设置）
      var incoming = {};
      STORES.forEach(function(st){ incoming[st] = {}; });
      (data.entries || []).forEach(function(e){
        if(!e || STORES.indexOf(e.store) < 0 || e.del) return;
        incoming[e.store][String(e.key)] = e.rec;
      });
      STORES.forEach(function(st){
        var keys = Object.keys(local[st] || {});
        keys.forEach(function(key){
          if(!Object.prototype.hasOwnProperty.call(incoming[st], key)){
            delete local[st][key];
            localChanged = true;
            work = work.then(function(){ return HY.db.del(st, key).catch(function(){}); });
          }
        });
      });
      (data.entries || []).forEach(function(e){
        if(!e || STORES.indexOf(e.store) < 0) return;
        work = work.then(function(){ return applyOne(e.store, e.key, !!e.del, e.rec, e.ts); });
      });
    } else {
      STORES.forEach(function(st){
        Object.keys(base[st] || {}).forEach(function(key){ nextBase[st][key] = base[st][key]; });
      });
      (data.ops || []).forEach(function(op){
        work = work.then(function(){ return applyOne(op.store, op.key, !!op.del, op.rec, op.ts); });
      });
    }

    return work.then(function(){
      return saveMeta({ rev: Number(data.rev) || 0, stores: nextBase }).then(function(){
        return { localChanged: localChanged };
      });
    });
  }

  /* ---------------- 状态提示 ---------------- */
  var badge = null, badgeTimer = null;
  function showStatus(text, isError){
    try{
      if(!badge){
        badge = document.createElement('div');
        badge.id = 'hySyncBadge';
        badge.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:300;' +
          'padding:5px 12px;border-radius:999px;font-size:12px;line-height:1.5;pointer-events:none;' +
          'background:rgba(15,94,90,.92);color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.18);' +
          'opacity:0;transition:opacity .25s;white-space:nowrap;max-width:90vw;overflow:hidden;text-overflow:ellipsis;';
        document.body.appendChild(badge);
      }
      badge.textContent = text;
      badge.style.background = isError ? 'rgba(120,60,40,.92)' : 'rgba(15,94,90,.92)';
      badge.style.opacity = '1';
      if(badgeTimer) clearTimeout(badgeTimer);
      badgeTimer = setTimeout(function(){ if(badge) badge.style.opacity = '0'; }, isError ? 6000 : 2200);
    }catch(e){}
  }
  function clock(){
    var d = new Date();
    function p(n){ return (n < 10 ? '0' : '') + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  /* ---------------- 同步主流程 ---------------- */
  var syncing = false;
  var firstRun = true;
  var lastErrorNotified = false;
  var lanDisabled = false;
  function syncOnce(){
    if(syncing) return;
    if(lanDisabled) return;
    /* 已开启云同步时由 cloud.js 负责，避免两套同步同时跑 */
    if(window.HY && HY.cloud && HY.cloud.enabled && HY.cloud.enabled()) return;
    syncing = true;
    var hadLocalChanges = false;
    HY.db.exportAll().then(function(backup){
      var local = toMap(backup.data);
      return loadMeta().then(function(meta){
        if(!meta || typeof meta.rev !== 'number') meta = { rev: 0, stores: {} };
        if(!meta.stores) meta.stores = {};
        STORES.forEach(function(st){ if(!meta.stores[st]) meta.stores[st] = {}; });
        var ops = buildOps(meta.stores, local);
        hadLocalChanges = ops.length > 0;
        return fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ baseRev: meta.rev, ops: ops })
        }).then(function(r){
          var ct = r.headers.get('content-type') || '';
          if(r.status === 404 || r.status === 405 || ct.indexOf('json') < 0){
            // 当前站点没有局域网同步服务（如部署在公网静态托管上）：静默停用
            lanDisabled = true;
            throw new Error('no-lan-sync');
          }
          if(!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        }).then(function(data){
          if(!data || typeof data.rev !== 'number') throw new Error('bad sync response');
          return applyServerResponse(data, meta.stores, local).then(function(res){
            if(res.localChanged){
              if(!document.body.classList.contains('practice-mode')){
                try{ window.dispatchEvent(new Event('hashchange')); }catch(e){}
              }
              showStatus('已同步另一台设备的进度 · ' + clock());
            }else if(hadLocalChanges || (data.ops && data.ops.length)){
              showStatus('进度已同步 · ' + clock());
            }else if(firstRun){
              showStatus('同步已连接 · ' + clock());
            }
            lastErrorNotified = false;
          });
        });
      });
    }).catch(function(err){
      if(err && err.message === 'no-lan-sync'){
        syncing = false;
        firstRun = false;
        return;
      }
      if(!lastErrorNotified){
        lastErrorNotified = true;
        showStatus('同步服务未连接，本机数据照常保存', true);
      }
    }).then(function(){
      syncing = false;
      firstRun = false;
    });
  }

  setTimeout(syncOnce, 1500);
  setInterval(function(){ if(!document.hidden) syncOnce(); }, POLL_MS);
  document.addEventListener('visibilitychange', function(){ if(!document.hidden) syncOnce(); });
  window.addEventListener('online', syncOnce);
  window.HY = window.HY || {};
  HY.sync = { now: syncOnce };
})();
