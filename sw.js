/* 湖医刷题 Pro · Service Worker
   壳资源预缓存；题目数据与图片按需缓存，二次打开可离线。
   v1.5.21：导航网络优先，静态资源精确匹配缓存，避免旧 HTML/旧 JS 被永久命中。 */
const CORE = 'hy-core-v1.6.208';
const RUNTIME = 'hy-runtime-v1.6.208';
const CORE_FILES = [
  './',
  './index.html',
  './manifest.json',
  './assets/css/app.css',
  './assets/css/liquid-glass.css',
  './assets/css/study.css',
  './assets/css/exam.css',
  './assets/css/onepager.css',
  './assets/css/knowledge.css',
  './assets/css/english.css',
  './data/manifest.js',
  './data/subject_tags.js',
  './data/study_engines.js',
  './data/english/index.js',
  './data/english/phrases-kaoyan.json.gz',
  './data/english/phrases-cet6.json.gz',
  './data/english/phrases-cet4.json.gz',
  './data/english/words-kaoyan.json.gz',
  './data/english/words-cet6.json.gz',
  './data/english/words-cet4.json.gz',
  './data/type_index.js',
  './data/mnemonics/index.js',
  './data/qid_alias.js',
  './data/image_map.js',
  './data/exams.json.gz',
  './assets/images/feedback-qr.png',
  './assets/js/pako.min.js',
  './assets/js/db.js',
  './assets/js/data.js',
  './assets/js/ui.js',
  './assets/js/quiz.js',
  './assets/js/views.js',
  './assets/js/study.js',
  './assets/js/handbook.js',
  './assets/js/onepager.js',
  './assets/js/knowledge.js',
  './assets/js/exams.js',
  './assets/js/english.js',
  './assets/js/export.js',
  // PDF 导出组件与嵌入字体按需加载：首次导出时由 runtime cache 缓存，
  // 不进入安装预缓存，避免首装额外下载约 2.7MB。
  './assets/js/math.js',
  './assets/js/app.js',
  './assets/fonts/LICENSE-WQY.txt',
  './assets/fonts/LICENSE-DejaVu.txt',
  './data/handbooks/manifest.js',
  './data/onepagers/index.js',
  './data/knowledge/index.js',
  './data/quality/index.js',
  './assets/katex/katex.min.css',
  './assets/katex/katex.min.js',
  './assets/katex/mhchem.min.js',
  './assets/katex/fonts/KaTeX_AMS-Regular.woff2',
  './assets/katex/fonts/KaTeX_Caligraphic-Bold.woff2',
  './assets/katex/fonts/KaTeX_Caligraphic-Regular.woff2',
  './assets/katex/fonts/KaTeX_Fraktur-Bold.woff2',
  './assets/katex/fonts/KaTeX_Fraktur-Regular.woff2',
  './assets/katex/fonts/KaTeX_Main-Bold.woff2',
  './assets/katex/fonts/KaTeX_Main-BoldItalic.woff2',
  './assets/katex/fonts/KaTeX_Main-Italic.woff2',
  './assets/katex/fonts/KaTeX_Main-Regular.woff2',
  './assets/katex/fonts/KaTeX_Math-BoldItalic.woff2',
  './assets/katex/fonts/KaTeX_Math-Italic.woff2',
  './assets/katex/fonts/KaTeX_SansSerif-Bold.woff2',
  './assets/katex/fonts/KaTeX_SansSerif-Italic.woff2',
  './assets/katex/fonts/KaTeX_SansSerif-Regular.woff2',
  './assets/katex/fonts/KaTeX_Script-Regular.woff2',
  './assets/katex/fonts/KaTeX_Size1-Regular.woff2',
  './assets/katex/fonts/KaTeX_Size2-Regular.woff2',
  './assets/katex/fonts/KaTeX_Size3-Regular.woff2',
  './assets/katex/fonts/KaTeX_Size4-Regular.woff2',
  './assets/katex/fonts/KaTeX_Typewriter-Regular.woff2',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/main-entry-qr.png',
  './assets/icons/share-cover.jpg',
  './assets/images/missing.svg',
  './assets/images/momo-avatar.png'
];

const CORE_PATHS = new Set(CORE_FILES.map(u => new URL(u, self.location.href).pathname));

self.addEventListener('install', event => {
  // 预缓存必须带当前版本查询串：裸路径会被 CDN/旧缓存污染，ignoreSearch 又会让旧 JS/CSS 命中新请求。
  const ver = CORE.replace('hy-core-', '');
  const busted = url => {
    if(url === './' || url === './index.html') return url;
    return url + (url.includes('?') ? '&' : '?') + 'v=' + encodeURIComponent(ver);
  };
  event.waitUntil(
    caches.open(CORE).then(cache =>
      Promise.allSettled(CORE_FILES.map(url =>
        cache.add(new Request(busted(url), { cache: 'reload' })).catch(() => null)
      ))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k.startsWith('hy-') && k !== CORE && k !== RUNTIME)
          .map(k => caches.delete(k))
    )).then(() => self.clients.claim()).then(() =>
      self.clients.matchAll({ type: 'window' }).then(clients => {
        clients.forEach(client => client.postMessage({ type: 'HY_SW_ACTIVATED', version: CORE }));
      })
    )
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 导航请求必须网络优先：微信/小程序 WebView 很容易缓存入口 HTML。
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-store' }).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(RUNTIME).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match('./index.html').then(hit => hit || Response.error()))
    );
    return;
  }

  // 核心壳资源只在版本号与当前 SW 一致时忽略查询串。旧 SW 若忽略版本参数，
  // 会把上一版 JS/manifest 返回给新 HTML，造成混合版本；版本不一致时必须走网络。
  // 题库数据与图片仍精确匹配，避免旧题目/旧图片被错误复用。
  const coreVersion = CORE.replace('hy-core-v', '');
  const reqVersion = url.searchParams.get('v');
  const isCore = CORE_PATHS.has(url.pathname) && (!reqVersion || reqVersion === coreVersion);
  event.respondWith(
    caches.match(req, { ignoreSearch: isCore }).then(hit => {
      if (hit) {
        fetch(req).then(res => {
          if (res && res.ok) caches.open(RUNTIME).then(c => c.put(req, res.clone())).catch(() => {});
        }).catch(() => {});
        return hit;
      }
      return fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(RUNTIME).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => Response.error());
    })
  );
});
