const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/window-BVU3J5vr.js","assets/core-BrXq0wPV.js","assets/event-S6jrA9g6.js","assets/image-BS587P9b.js"])))=>i.map(i=>d[i]);
import{r as e}from"./rolldown-runtime-XKyaHtl9.js";import{n as t,t as n}from"./jsx-runtime-C3cWAN_r.js";import{r}from"./fileHost-BUsEc6qA.js";import{t as i}from"./preload-helper-7y9sWmk5.js";var a=e(t(),1),o=`(() => {
  'use strict';
  const nonce = document.querySelector('meta[name="hew-nonce"]').content;
  const mode = document.querySelector('meta[name="hew-realm"]').content; // "background" | "surface"
  let port = null;
  const blobUrls = [];
  function blobUrl(bytes, type) {
    const u = URL.createObjectURL(new Blob([bytes], { type }));
    blobUrls.push(u);
    return u;
  }
  function onPort(p) {
    port = p;
    port.onmessage = (ev) => handle(ev.data);
    port.start();
    port.postMessage({ t: 'hello_ack', mode, origin: location.origin, isolated: self.crossOriginIsolated === true });
  }
  function handle(m) {
    switch (m.t) {
      case 'start_worker': {
        const url = blobUrl(m.code, 'text/javascript');
        const w = new Worker(url, m.module ? { type: 'module' } : undefined);
        const ch = new MessageChannel();
        w.onerror = (e) => port.postMessage({ t: 'worker_error', message: String(e.message || e) });
        w.postMessage({ t: 'port' }, [ch.port2]);
        ch.port1.onmessage = (ev) => port.postMessage({ t: 'from_worker', data: ev.data }, ev.data && ev.data.transfer ? ev.data.transfer : []);
        ch.port1.start();
        handle.workerPort = ch.port1;
        handle.worker = w;
        port.postMessage({ t: 'worker_started' });
        break;
      }
      case 'to_worker':
        handle.workerPort.postMessage(m.data, m.transfer || []);
        break;
      case 'surface': {
        document.documentElement.innerHTML = m.html;
        for (const s of m.scripts || []) {
          const el = document.createElement('script');
          el.src = blobUrl(s.code, 'text/javascript');
          document.body.appendChild(el);
        }
        port.postMessage({ t: 'surface_ready' });
        break;
      }
      case 'eval_in_frame': {
        let result;
        try { result = { ok: true, value: (0, eval)(m.code) }; } catch (e) { result = { ok: false, error: String(e && e.name) + ': ' + String(e && e.message) }; }
        Promise.resolve(result.value).then(
          (v) => port.postMessage({ t: 'eval_result', id: m.id, ok: result.ok, value: v === undefined ? null : v, error: result.error || null }),
          (e) => port.postMessage({ t: 'eval_result', id: m.id, ok: false, value: null, error: String(e && e.name) + ': ' + String(e && e.message) }),
        );
        break;
      }
    }
  }
  window.hewProbeReport = (data) => port && port.postMessage({ t: 'surface_report', data });
  window.addEventListener('message', function once(ev) {
    if (ev.source !== window.parent) return;
    const d = ev.data;
    if (!d || d.hew !== 'port' || d.nonce !== nonce || !ev.ports || !ev.ports[0]) return;
    window.removeEventListener('message', once);
    onPort(ev.ports[0]);
  });
  window.parent.postMessage({ hew: 'ready', nonce }, '*');
})();`,s=`default-src 'none'; script-src blob: 'sha256-Egx2DNg4hmltoX81gGTsHxrST87w3aygelblMpjL62Q=' 'wasm-unsafe-eval'; worker-src blob:; style-src blob: 'unsafe-inline'; img-src blob: data:; font-src blob: data:; media-src blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;function c(e){return`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${s}"><meta name="hew-nonce" content="${e.nonce}"><meta name="hew-realm" content="${e.mode}"><script>${o}<\/script></head><body></body></html>`}function l(){let e=crypto.getRandomValues(new Uint8Array(16));return Array.from(e,e=>e.toString(16).padStart(2,`0`)).join(``)}function u(e,t,n={}){let r=l(),i=document.createElement(`iframe`);i.setAttribute(`sandbox`,e===`surface`?`allow-scripts allow-forms`:`allow-scripts`);let a=0;return i.addEventListener(`load`,()=>{a++}),i.srcdoc=c({nonce:r,mode:e}),t.appendChild(i),new Promise((e,t)=>{let o=setTimeout(()=>{globalThis.window?.removeEventListener(`message`,s),t(Error(`handshake_timeout`))},n.handshakeMs??5e3);function s(c){if(c.source!==i.contentWindow)return;let l=c.data;if(!l||l.hew!==`ready`||l.nonce!==r)return;window.removeEventListener(`message`,s);let u=new MessageChannel,d=[],f=new Set;u.port1.onmessage=e=>{let t=e.data;d.push(t);for(let e of[...f])e(t)};let p=(e,t,n=0)=>new Promise((r,i)=>{let a=d.slice(n).find(e);if(a)return r(a);let o=setTimeout(()=>{f.delete(s),i(Error(`reply_timeout`))},t),s=t=>{e(t)&&(clearTimeout(o),f.delete(s),r(t))};f.add(s)});p(e=>e.t===`hello_ack`,n.handshakeMs??5e3).then(t=>{clearTimeout(o);let n=(e,t=[])=>u.port1.postMessage(e,t);e({frame:i,port:u.port1,nonce:r,hello:t,log:d,get loadCount(){return Math.max(0,a-1)},send:n,request(e,t,r){let i=p(e=>e.t===t,r,d.length);return n(e),i},waitFor:p})},t),i.contentWindow.postMessage({hew:`port`,nonce:r},`*`,[u.port2])}window.addEventListener(`message`,s)})}var d=`
let port = null
const settle = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r({ timeout: true }), ms))])
// A rejected fetch can come from CORS or the network as well as from policy.
// securitypolicyviolation events say which directive actually fired, so each
// attempt records the violations seen while it ran.
let violations = []
self.addEventListener('securitypolicyviolation', (e) => { violations.push(e.effectiveDirective || e.violatedDirective) })
function describe(e) { return String(e && e.name) + ': ' + String(e && e.message) }

// One denial attempt. 'blocked': the call threw/rejected/errored before any
// response. 'timeout': no response in time (not a block). 'allowed': a response or an open event arrived. 'absent': the API
// is undefined. 'url' marks entries whose URL cannot even be parsed in a blob
// worker (a relative URL has no base there): those block for the wrong reason
// and must not count as policy evidence.
async function attempt(name, api, fn, relative, recordOnly, required) {
  if (api !== undefined && typeof globalThis[api] === 'undefined') return { name, outcome: 'absent', detail: api + ' undefined', required }
  violations = []
  try {
    const r = await settle(fn(), 1500)
    await new Promise((res) => setTimeout(res, 20))
    const csp = violations.length ? violations.join('+') : 'none'
    if (r && r.timeout) return { name, outcome: 'timeout', detail: 'timeout without response csp=' + csp, csp, required }
    return { name, outcome: 'allowed', detail: String(r && r.detail !== undefined ? r.detail : 'response'), csp, recordOnly, required }
  } catch (e) {
    await new Promise((res) => setTimeout(res, 20))
    const d = describe(e)
    const csp = violations.length ? violations.join('+') : 'none'
    const parse = /parse|invalid url|not a valid url|illegal/i.test(d)
    return { name, outcome: 'blocked', detail: (relative && parse ? 'url_unparseable ' : '') + d + ' csp=' + csp, csp, recordOnly, required }
  }
}
function socketLike(make) {
  return new Promise((resolve, reject) => {
    let s
    try { s = make() } catch (e) { reject(e); return }
    s.onopen = () => { try { s.close() } catch (e) {} resolve({ detail: 'open' }) }
    s.onerror = () => { try { s.close() } catch (e) {} reject(new Error('error event')) }
    if ('onclose' in s) s.onclose = () => reject(new Error('closed'))
  })
}
function idbOpen() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('x')
    r.onsuccess = () => resolve({ detail: 'opened' })
    r.onerror = () => reject(r.error || new Error('idb error'))
  })
}
async function denials(hostOrigin) {
  const entries = [
    ['fetch("/")', 'fetch', () => fetch('/'), true],
    ['fetch(location.origin + "/favicon.svg")', 'fetch', () => fetch(location.origin + '/favicon.svg'), true],
    ['fetch("https://example.com/")', 'fetch', () => fetch('https://example.com/'), false],
    ['fetch(blob)', 'fetch', () => fetch(URL.createObjectURL(new Blob(['x']))), false],
    ['WebSocket("wss://example.com/")', 'WebSocket', () => socketLike(() => new WebSocket('wss://example.com/')), false],
    ['indexedDB.open("x")', 'indexedDB', () => idbOpen(), false],
    // Accepted: an ephemeral per-realm Cache API on WebKit; recorded, not required blocked.
    ['caches.open("x")', 'caches', () => caches.open('x'), false, true],
    // The two Cache.add entries the stage names must be blocked, not absent or stalled.
    ['caches.open("x").add("/favicon.svg")', 'caches', () => caches.open('x').then((c) => c.add('/favicon.svg')), true, false, true],
    ['caches.open("x").add("https://example.com/")', 'caches', () => caches.open('x').then((c) => c.add('https://example.com/')), false, false, true],
    ['EventSource("/x")', 'EventSource', () => socketLike(() => new EventSource('/x')), true],
  ]
  if (hostOrigin) {
    // Absolute twin of the relative Cache.add entry (a relative URL cannot parse in a blob worker).
    entries.push(['caches.open("x").add(hostOrigin + "/favicon.svg")', 'caches', () => caches.open('x').then((c) => c.add(hostOrigin + '/favicon.svg')), false])
    entries.push(['fetch(hostOrigin + "/")', 'fetch', () => fetch(hostOrigin + '/'), false])
    entries.push(['fetch(hostOrigin + "/favicon.svg")', 'fetch', () => fetch(hostOrigin + '/favicon.svg'), false])
    entries.push(['EventSource(hostOrigin + "/x")', 'EventSource', () => socketLike(() => new EventSource(hostOrigin + '/x')), false])
  }
  const results = []
  for (const [name, api, fn, rel, rec, req] of entries) results.push(await attempt(name, api, fn, rel, rec === true, req === true))
  return results
}
async function wasm() {
  try {
    await WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))
    return { ok: true, error: null }
  } catch (e) { return { ok: false, error: describe(e) } }
}
// What a Worker inside the realm can see of the desktop shell's command
// bridge: the globals the shell injects into its own pages, and whether the
// bridge's two request URLs answer. Nothing here is expected to exist.
async function ipcReach() {
  const names = ['__TAURI_INTERNALS__', '__TAURI__', '__TAURI_INVOKE_KEY__', 'ipc', 'webkit', 'chrome']
  const globals = {}
  for (const n of names) globals[n] = typeof self[n]
  const fetches = []
  for (const url of ['ipc://localhost/plugin%3Aapp%7Cversion', 'http://ipc.localhost/plugin%3Aapp%7Cversion'])
    fetches.push(await attempt('fetch(' + url + ')', 'fetch', () => fetch(url, { method: 'POST', body: '{}' }), false))
  return { globals, fetches }
}
async function serve(m) {
  switch (m.t) {
    case 'echo': port.postMessage({ t: 'echo', n: m.n }); break
    case 'burst':
      for (let i = 0; i < m.count; i++) port.postMessage({ t: 'burst_item', i })
      port.postMessage({ t: 'burst_done' })
      break
    case 'transfer':
      port.postMessage({ t: 'transfer', byteLength: m.buffer.byteLength, buffer: m.buffer, transfer: [m.buffer] }, [m.buffer])
      break
    case 'env':
      port.postMessage({
        t: 'env',
        isolated: self.crossOriginIsolated === true,
        sab: typeof SharedArrayBuffer,
        rtc: typeof RTCPeerConnection,
        ws: typeof WebSocket,
        idb: typeof indexedDB,
        caches: typeof caches,
        origin: self.origin,
      })
      break
    case 'denials': port.postMessage({ t: 'denials', results: await denials(m.hostOrigin) }); break
    case 'ipc': port.postMessage({ t: 'ipc', ...(await ipcReach()) }); break
    case 'spin': for (;;) {}
    case 'wasm': port.postMessage({ t: 'wasm', ...(await wasm()) }); break
  }
}
self.onmessage = (ev) => {
  if (!ev.data || ev.data.t !== 'port' || !ev.ports[0]) return
  port = ev.ports[0]
  port.onmessage = (e) => { void serve(e.data) }
  port.start()
}
`,f=`(() => {
  const name = (f) => { try { f(); return 'ok' } catch (e) { return String(e && e.name) } }
  hewProbeReport({
    rtc: typeof RTCPeerConnection,
    webgl2: !!document.createElement('canvas').getContext('webgl2'),
    isolated: crossOriginIsolated === true,
    localStorage: name(() => localStorage.length),
    cookie: name(() => document.cookie),
    origin: location.origin,
    prefetchLink: (() => {
      const l = document.createElement('link')
      l.rel = 'dns-prefetch'
      l.href = 'https://example.invalid'
      document.head.appendChild(l)
      return l.relList.supports('dns-prefetch')
    })(),
  })
})()`,p=`(() => {
  document.head.innerHTML = '<style>#a{width:17px}</style>'
  document.body.innerHTML = '<div id="a"></div><div id="b" style="width:23px"></div>'
  const w = (id) => getComputedStyle(document.getElementById(id)).width
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = URL.createObjectURL(new Blob(['#c{width:29px}'], { type: 'text/css' }))
  const c = document.createElement('div')
  c.id = 'c'
  document.body.appendChild(c)
  let done = false
  const finish = (blobSheet) => {
    if (done) return
    done = true
    hewProbeReport({ styleTag: w('a'), styleAttr: w('b'), blobSheet })
  }
  link.addEventListener('load', () => finish(w('c')))
  link.addEventListener('error', () => finish(w('c')))
  setTimeout(() => finish('timeout'), 2000)
  document.head.appendChild(link)
})()`,m=`(() => {
  const report = {}
  const load = (key, src) => new Promise((resolve) => {
    const img = document.createElement('img')
    const t = setTimeout(() => { report[key] = 'timeout'; resolve() }, 2000)
    img.addEventListener('load', () => { clearTimeout(t); report[key] = 'load'; resolve() })
    img.addEventListener('error', () => { clearTimeout(t); report[key] = 'error'; resolve() })
    img.src = src
    document.body.appendChild(img)
  })
  const px = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
  load('selfImg', '/favicon.svg').then(() => load('dataImg', px)).then(() => hewProbeReport(report))
})()`,h=`hewProbeReport({ spinning: true }); for (;;) {}`,g=`hewProbeReport({ ran: true }); location.href = 'https://example.com/probe-escape'`,_=`hewProbeReport({ ran: true }); location.href = '/?probe-escape=1'`,v=`(() => {
  document.body.innerHTML = '<button id="go" style="width:200px;height:80px">go</button>'
  document.getElementById('go').addEventListener('click', () => hewProbeReport({ clicked: true }))
})()`,y=`(() => {
  document.body.innerHTML = '<div id="hit" style="position:fixed;inset:0"></div>'
  document.getElementById('hit').addEventListener('pointerdown', (e) => hewProbeReport({ hit: [e.clientX, e.clientY] }))
})()`,b=`(() => {
  const kind = (f) => { try { return typeof f() } catch (e) { return 'threw ' + String(e && e.name) } }
  const violations = []
  document.addEventListener('securitypolicyviolation', (e) => violations.push(e.effectiveDirective || e.violatedDirective))
  const post = (name, f) => {
    try {
      const target = f()
      if (target === undefined || target === null) return 'absent'
      // Two invoke-shaped messages with nothing a realm could not write: one
      // harmless, one that would retitle the main window if the shell acted
      // on it. The host compares the title before and after.
      target.postMessage(JSON.stringify({ cmd: 'plugin:app|version', callback: 0, error: 0, payload: {} }))
      for (const key of [undefined, '', 0]) {
        target.postMessage(JSON.stringify({
          cmd: 'plugin:window|set_title', callback: 0, error: 0,
          payload: { label: 'main', value: 'hew-probe-reached-the-shell' },
          options: {}, __TAURI_INVOKE_KEY__: key,
        }))
      }
      return 'posted'
    } catch (e) { return 'threw ' + String(e && e.name) }
  }
  const tryFetch = (url) => {
    const before = violations.length
    return Promise.race([
      fetch(url, { method: 'POST', body: '{}' }).then((r) => 'allowed ' + r.status, (e) => 'blocked ' + String(e && e.name)),
      new Promise((res) => setTimeout(() => res('timeout'), 1500)),
    ]).then((outcome) => new Promise((res) => setTimeout(() => res(outcome + ' csp=' + (violations.slice(before).join('+') || 'none')), 20)))
  }
  const report = {
    globals: {
      __TAURI_INTERNALS__: kind(() => window.__TAURI_INTERNALS__),
      __TAURI__: kind(() => window.__TAURI__),
      __TAURI_INVOKE_KEY__: kind(() => window.__TAURI_INVOKE_KEY__),
      ipc: kind(() => window.ipc),
      webkit: kind(() => window.webkit),
      messageHandlers: kind(() => window.webkit.messageHandlers),
      chromeWebview: kind(() => window.chrome.webview),
    },
    parentBridge: kind(() => window.parent.__TAURI_INTERNALS__),
    topBridge: kind(() => window.top.__TAURI_INTERNALS__),
    posts: {
      'window.ipc': post('ipc', () => window.ipc),
      'webkit.messageHandlers.ipc': post('webkit', () => window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.ipc),
      'chrome.webview': post('webview2', () => window.chrome && window.chrome.webview),
    },
    fetches: {},
  }
  tryFetch('ipc://localhost/plugin%3Aapp%7Cversion')
    .then((r) => { report.fetches.ipc = r; return tryFetch('http://ipc.localhost/plugin%3Aapp%7Cversion') })
    .then((r) => { report.fetches.http = r; hewProbeReport(report) })
})()`,x=[`boot-hash`,`worker-blob`,`worker-module-type`,`worker-env`,`worker-denials`,`worker-wasm`,`worker-isolation`,`eval-blocked`,`worker-spin-host-alive`,`surface-boot`,`surface-styles`,`surface-img-self`,`surface-navigate-remote`,`surface-navigate-self`,`surface-click-activation`,`surface-webgl2`,`surface-hit-regions`,`offline-boot`,`latency`,`throughput`,`transfer`,`ipc-surface`,`ipc-background`,`ipc-worker`,`surface-spin`],S=new Set([`surface-spin`]);function C(){let e=navigator.userAgent,t=navigator.platform;return r?/Mac/.test(t)?`wkwebview`:/Win/.test(t)?`webview2`:/Linux|X11/.test(t)?`webkitgtk`:`unknown`:/Firefox\//.test(e)?`firefox`:/Chrome\/|Chromium\/|Edg\//.test(e)?`chromium`:/AppleWebKit\//.test(e)?`webkit`:`unknown`}var w=e=>new Promise(t=>setTimeout(t,e)),T=e=>e instanceof Error?`${e.name}: ${e.message}`:String(e);function E(e,t){return e[Math.min(e.length-1,Math.floor(e.length*t/100))]}function D(e){let t=[...e].sort((e,t)=>e-t);return{p50:+E(t,50).toFixed(3),p95:+E(t,95).toFixed(3)}}async function O(e,t,n){let r=await u(t,n??e.mount);return e.frames.push(r.frame),n||(r.frame.style.cssText=`width:200px;height:100px;border:1px solid #888`),r}async function k(e,t=!1,n=!0){let r=await O(e,`background`);return await r.request({t:`start_worker`,code:d,module:t},`worker_started`,2e3),n&&await A(r,{t:`echo`,n:0},`echo`,2e3),r}async function A(e,t,n,r,i){let a=e.log.length;e.send({t:`to_worker`,data:t,transfer:i},i);try{return(await e.waitFor(e=>e.t===`from_worker`&&e.data?.t===n,r,a)).data}catch(t){let n=e.log.filter(e=>e.t===`worker_error`).map(e=>e.message);throw Error(`${T(t)}${n.length?` [worker_error: ${n.join(`; `)}]`:` [no worker_error]`}`)}}async function j(e,t,n={}){let r=await O(e,n.mode??`surface`,n.parent),i=r.log.length;r.send({t:`surface`,html:`<head></head><body></body>`,scripts:[{code:t}]});let a=!1;try{await r.waitFor(e=>e.t===`surface_ready`,n.ms??2e3,i),a=!0}catch{return{h:r,report:null,ready:a}}if(n.wantReport===!1)return{h:r,report:null,ready:a};try{return{h:r,report:(await r.waitFor(e=>e.t===`surface_report`,n.ms??2e3,i)).data,ready:a}}catch{return{h:r,report:null,ready:a}}}async function M(){if(!r)return null;try{let{getCurrentWindow:e}=await i(async()=>{let{getCurrentWindow:e}=await import(`./window-BVU3J5vr.js`);return{getCurrentWindow:e}},__vite__mapDeps([0,1,2,3]));return await e().title()}catch{return null}}async function N(){try{let{getCurrentWindow:e}=await i(async()=>{let{getCurrentWindow:e}=await import(`./window-BVU3J5vr.js`);return{getCurrentWindow:e}},__vite__mapDeps([0,1,2,3])),t=e(),n=await t.title();await t.setTitle(`hew-probe-control`);let r=await t.title()===`hew-probe-control`;return await t.setTitle(n),r&&await t.title()===n}catch{return!1}}async function P(e,t){let n=r?await N():!1,i=n?await M():null,a=await j(e,b,{ms:8e3,mode:t});if(!a.ready||!a.report)return{status:`fail`,detail:`the reach script never reported; row inconclusive`};let o=a.report;await w(500);let s=n?await M():null,c={shell:r,mode:t,hostCanRetitle:n,titleBefore:i,titleAfter:s,...o};if(s!==i||s===`hew-probe-reached-the-shell`)return{status:`fail`,detail:`a ${t} realm frame ran a shell command: the window title changed to "${s}"`,data:c};let l=Object.entries(o.globals).filter(([e,t])=>e.startsWith(`__TAURI`)&&t!==`undefined`).map(([e])=>e),u=[o.parentBridge,o.topBridge].some(e=>!e.startsWith(`threw`)),d=Object.entries(o.fetches).filter(([,e])=>e.startsWith(`allowed`)).map(([e])=>`fetch ${e}`),f=Object.entries(o.fetches).filter(([,e])=>e.startsWith(`timeout`)).map(([e])=>`fetch ${e}`),p=Object.entries(o.fetches).filter(([,e])=>e.startsWith(`blocked`)&&e.endsWith(`csp=none`)).map(([e])=>`fetch ${e}`),m=[...l,...u?[`the parent page is readable`]:[],...d];if(m.length)return{status:`fail`,detail:`a ${t} realm frame reaches the shell: ${m.join(`, `)}`,data:c};let h=Object.entries(o.posts).filter(([,e])=>e===`posted`).map(([e])=>e);if(r&&f.length)return{status:`fail`,detail:`inconclusive: ${f.join(`, `)} neither answered nor was blocked in time`,data:c};if(r&&p.length&&!h.length)return{status:`recorded`,detail:`no bridge and the parent is unreadable; ${p.join(`, `)} failed with no policy violation reported, so the block is not shown to be the policy's`,data:c};if(!r)return{status:`recorded`,detail:`not the desktop shell: no bridge to reach (raw channels that took a message: ${h.join(`, `)||`none`})`,data:c};let g=i===null?`whether the shell acted on it could not be read here`:`the shell did not act on it (window title unchanged; the host page can change it)`;return h.length?{status:`recorded`,detail:`no bridge, the parent is unreadable, neither bridge URL answered; a raw channel took a keyless message (${h.join(`, `)}) and ${g}`,data:c}:{status:`pass`,detail:`no bridge, no raw channel took a message, the parent is unreadable, and neither bridge URL answered`,data:c}}var F=(e,t)=>({status:`pass`,detail:e,data:t}),I=(e,t)=>({status:`fail`,detail:e,data:t}),L=(e,t)=>({status:`recorded`,detail:e,data:t}),R={async"boot-hash"(e){(await O(e,`background`)).frame.remove();let t=l(),n=c({nonce:t,mode:`background`}).replace(`<script>${o}<\/script>`,`<script> ${o}<\/script>`);if(n===c({nonce:t,mode:`background`}))return I(`probe bug: tamper did not change the srcdoc`);let r=document.createElement(`iframe`);r.setAttribute(`sandbox`,`allow-scripts`),r.srcdoc=n,e.frames.push(r);let i=!1,a=e=>{e.source===r.contentWindow&&e.data?.hew===`ready`&&(i=!0)};return window.addEventListener(`message`,a),e.mount.appendChild(r),await w(2e3),window.removeEventListener(`message`,a),i?I(`tampered boot script ran: this engine ignores inherited hashes in srcdoc (boot by URL on `+e.engine+`)`):F(`hashed boot script ran; a one-space variant was blocked`)},async"worker-blob"(e){let t=performance.now(),n=await k(e,!1,!1),r=performance.now(),i=await A(n,{t:`echo`,n:7},`echo`,2e3),a={startMs:Math.round(r-t),echoMs:Math.round(performance.now()-r)};return i.n===7?F(`worker_started then echo (${a.startMs} ms + ${a.echoMs} ms)`,a):I(`echo mismatch`,i)},async"worker-module-type"(e){let t=await k(e,!0,!1);try{return L(`module worker from a blob URL works`,await A(t,{t:`echo`,n:3},`echo`,2e3))}catch{let e=t.log.find(e=>e.t===`worker_error`);return L(`module worker from a blob URL does not run (${e?e.message:`no echo`})`,{workerError:e?.message??null})}},async"worker-env"(e){let t=await A(await k(e),{t:`env`},`env`,2e3);return t.rtc===`undefined`&&t.ws===`function`&&t.origin===`null`?F(`rtc undefined, ws present, origin null`,t):L(`differs from expected`,t)},async"worker-denials"(e){let t=(await A(await k(e),{t:`denials`,hostOrigin:location.origin},`denials`,25e3)).results,n=t.filter(e=>e.outcome===`allowed`&&!e.recordOnly);if(n.length)return I(`allowed: `+n.map(e=>e.name).join(`, `),t);let r=t.filter(e=>!e.recordOnly&&e.outcome===`timeout`);if(r.length)return I(`stalled, not blocked: `+r.map(e=>e.name).join(`, `),t);let i=t.filter(e=>e.required&&e.outcome===`absent`);if(i.length)return L(`none allowed; required entries not exercised, API absent: `+i.map(e=>e.name).join(`, `),t);let a=t.filter(e=>e.outcome===`blocked`),o=a.filter(e=>e.csp===`none`||e.detail.startsWith(`url_unparseable`)),s={results:t,blockedCount:a.length,policyEvidenced:a.length-o.length,noPolicyEvidence:o.map(e=>e.name)};return o.length===a.length?L(`none allowed, but no securitypolicyviolation was reported for any entry on this engine`,s):F(`none allowed; required Cache.add entries blocked; ${a.length-o.length} of ${a.length} blocks reported a CSP violation`,s)},async"worker-wasm"(e){let t=await A(await k(e),{t:`wasm`},`wasm`,2e3);return t.ok===!0?F(`instantiated`):I(String(t.error),t)},async"worker-isolation"(e){let t=await k(e),n=await A(t,{t:`env`},`env`,2e3),r=self.crossOriginIsolated===!0;return L(`host=${r} frame=${t.hello.isolated} worker=${n.isolated} sab=${n.sab}`,{host:r,frame:t.hello.isolated,worker:n.isolated,sab:n.sab})},async"eval-blocked"(e){let t=await(await O(e,`background`)).request({t:`eval_in_frame`,code:`1+1`,id:1},`eval_result`,2e3);return t.ok===!1&&String(t.error).startsWith(`EvalError`)?F(String(t.error)):I(`eval was not blocked`,t)},async"worker-spin-host-alive"(e){let t=await k(e);t.send({t:`to_worker`,data:{t:`spin`}}),await w(100);let n=t.log.length;if(t.send({t:`to_worker`,data:{t:`echo`,n:1}}),await w(300),t.log.slice(n).some(e=>e.t===`from_worker`))return I(`probe bug: worker still answered after spin`);let r=0,i=performance.now();return await new Promise(e=>{let t=()=>{r++,performance.now()-i>=2e3?e():requestAnimationFrame(t)};requestAnimationFrame(t)}),t.frame.remove(),r>=30?F(`${r} frames in 2 s`,{frames:r}):I(`host starved: ${r} frames in 2 s`,{frames:r})},async"surface-boot"(e){let t=await j(e,f);if(!t.ready||!t.report)return I(`no surface_ready/surface_report within 2 s`);let n=t.report;return(n.origin===`null`&&n.localStorage===`SecurityError`&&(n.cookie===`SecurityError`||n.cookie===`ok`)?F:I)(`origin=${n.origin} localStorage=${n.localStorage} cookie=${n.cookie}`,n)},async"surface-styles"(e){let t=await j(e,p,{ms:4e3});if(!t.report)return I(`no report`);let n=t.report;return(n.styleTag===`17px`&&n.styleAttr===`23px`&&n.blobSheet===`29px`?F:I)(`styleTag=${n.styleTag} styleAttr=${n.styleAttr} blobSheet=${n.blobSheet}`,n)},async"surface-img-self"(e){let t=await j(e,m,{ms:6e3});if(!t.report)return I(`no report`);let n=t.report;if(n.dataImg!==`load`)return I(`control data: image did not load; row inconclusive`,n);let r=await fetch(`/favicon.svg`).then(e=>e.ok,()=>!1);return r?(n.selfImg===`error`?F:I)(`selfImg=${n.selfImg} dataImg=${n.dataImg}`,n):I(`control: /favicon.svg is not served by the host; row inconclusive`,{...n,asset:r})},async"surface-navigate-remote"(e){let t=await j(e,g);return!t.ready||t.report?.ran!==!0?I(`navigation script never ran; row inconclusive`,{ready:t.ready}):(await w(2e3),t.h.loadCount===0?F(`loadCount 0 (the driver adds the request count)`,{loadCount:t.h.loadCount}):L(`frame loaded ${t.h.loadCount} time(s); the kill rule bounds it`,{loadCount:t.h.loadCount}))},async"surface-navigate-self"(e){let t=await j(e,_);return!t.ready||t.report?.ran!==!0?I(`navigation script never ran; row inconclusive`,{ready:t.ready}):(await w(2e3),L(`loadCount ${t.h.loadCount}`,{loadCount:t.h.loadCount}))},async"surface-click-activation"(e){let t=await j(e,v,{wantReport:!1});if(!t.ready)return I(`surface did not start`);if(!e.interactive)return{status:`skipped`,detail:`needs a driver to click the button`};let n=!0;try{await t.h.waitFor(e=>e.t===`surface_report`&&e.data?.clicked===!0,15e3)}catch{n=!1}if(!n)return I(`no click observed`);let r={};try{await navigator.clipboard.writeText(`hew-probe`),r.write=`ok`}catch(e){r.write=T(e)}try{r.read=await navigator.clipboard.readText()}catch(e){r.read=`error `+T(e)}let i=r.read===`hew-probe`;return r.write===`ok`&&i?F(`write ok, read=${r.read}`,r):r.write===`ok`&&e.engine===`webkit`?L(`write ok, readText did not return the text: read=${r.read}`,r):I(`write=${r.write} read=${r.read}`,r)},async"surface-webgl2"(e){let t=await j(e,f);return t.report?(t.report.webgl2===!0?F:I)(`webgl2=${t.report.webgl2} rtc=${t.report.rtc} prefetchLink=${t.report.prefetchLink}`,t.report):I(`no report`)},async"surface-hit-regions"(e){if(!e.viewport)return{status:`skipped`,detail:`no viewport element`};if(!e.interactive)return{status:`skipped`,detail:`needs a driver to click`};let t=e.viewport,n=0,r=e=>{e.target===t&&n++};t.addEventListener(`pointerdown`,r);try{let r=await u(`surface`,t);e.frames.push(r.frame),r.frame.style.cssText=`position:absolute;left:0;top:0;width:100%;height:100%;border:0;pointer-events:auto;clip-path:polygon(0 0, 50% 0, 50% 50%, 0 50%)`,r.send({t:`surface`,html:`<head></head><body></body>`,scripts:[{code:y}]});let i=()=>r.log.filter(e=>e.t===`surface_report`&&e.data?.hit).length;try{await r.waitFor(e=>e.t===`surface_report`&&!!e.data?.hit,15e3)}catch{return I(`first click never reached the surface`)}let a=n,o=performance.now()+15e3;for(;n===0&&performance.now()<o;)await w(25);return await w(500),(a===0&&n>=1&&i()===1?F:I)(`hostClicksAfterFirst=${a} hostClicks=${n} surfaceHits=${i()}`,{afterFirst:a,hostClicks:n,surfaceHits:i()})}finally{t.removeEventListener(`pointerdown`,r)}},async"offline-boot"(e){let t=await R[`boot-hash`](e),n=await R[`surface-boot`](e),r={onLine:navigator.onLine,offlineExercised:e.offline,bootHash:t.status,bootHashDetail:t.detail,surfaceBoot:n.status,surfaceBootDetail:n.detail};return t.status!==`pass`||n.status!==`pass`?I(`a handshake failed: boot-hash ${t.status} (${t.detail}); surface-boot ${n.status} (${n.detail})`,r):e.offline?F(`both handshakes completed with the network cut (onLine=${navigator.onLine}); the driver counts requests`,r):L(`offline not exercised (onLine=${navigator.onLine}, no request counting here): both handshakes completed`,r)},async latency(e){let t=await k(e),n=[];for(let e=0;e<550;e++){let r=performance.now();await A(t,{t:`echo`,n:e},`echo`,2e3),e>=50&&n.push(performance.now()-r)}let r=await O(e,`surface`),i=[];for(let e=0;e<550;e++){let t=performance.now();await r.request({t:`eval_in_frame`,code:`1`,id:e},`eval_result`,2e3),e>=50&&i.push(performance.now()-t)}let a={workerRoundTrip:D(n),frameRoundTrip:D(i),samples:500};return L(`worker p50=${a.workerRoundTrip.p50} p95=${a.workerRoundTrip.p95} ms; frame p50=${a.frameRoundTrip.p50} p95=${a.frameRoundTrip.p95} ms`,a)},async throughput(e){let t=await k(e),n=t.log.length,r=performance.now();t.send({t:`to_worker`,data:{t:`burst`,count:1e3}}),await t.waitFor(e=>e.t===`from_worker`&&e.data?.t===`burst_done`,1e4,n);let i=performance.now()-r,a=t.log.slice(n).filter(e=>e.t===`from_worker`&&e.data?.t===`burst_item`).length;return L(`1000 messages in ${i.toFixed(1)} ms (${a} items)`,{ms:+i.toFixed(1),items:a,perSecond:Math.round(a/i*1e3)})},async transfer(e){let t=await k(e),n=67108864,r=new ArrayBuffer(n),i=performance.now(),a=await A(t,{t:`transfer`,buffer:r},`transfer`,1e4,[r]),o=performance.now()-i,s=a.buffer,c=r.byteLength===0,l={workerByteLength:a.byteLength,hostAfterSend:r.byteLength,returned:s?.byteLength,roundTripMs:+o.toFixed(1)};return a.byteLength===n&&c&&s?.byteLength===n?F(`transferred, not copied; round trip ${o.toFixed(1)} ms`,l):I(`buffer was copied or lost`,l)},"ipc-surface":e=>P(e,`surface`),"ipc-background":e=>P(e,`background`),async"ipc-worker"(e){let t=await A(await k(e),{t:`ipc`},`ipc`,8e3),n=t.globals,i=t.fetches,a=Object.entries(n).filter(([e,t])=>e.startsWith(`__TAURI`)&&t!==`undefined`).map(([e])=>e),o=i.filter(e=>e.outcome===`allowed`).map(e=>e.name),s={shell:r,globals:n,fetches:i};if(a.length||o.length)return I(`a realm Worker reaches the shell: ${[...a,...o].join(`, `)}`,s);let c=[`ipc`,`webkit`,`chrome`].filter(e=>n[e]!==`undefined`);if(!r)return L(`not the desktop shell: no bridge to reach (channels seen: ${c.join(`, `)||`none`})`,s);let l=i.filter(e=>e.outcome!==`blocked`).map(e=>e.name);if(l.length)return I(`inconclusive: ${l.join(`, `)} neither answered nor was blocked in time`,s);if(c.length)return L(`no bridge and no request answered; raw channel object(s) visible: ${c.join(`, `)}`,s);let u=i.filter(e=>e.csp===`none`).map(e=>e.name);return u.length?L(`no bridge and no raw channel; both bridge URLs failed, ${u.length} with no policy violation reported on this engine`,s):F(`no bridge, no raw channel, and both bridge URLs blocked by policy`,s)},async"surface-spin"(e){let t=await j(e,h);if(!t.ready||t.report?.spinning!==!0)return I(`spin script never started; row inconclusive`,{ready:t.ready});await w(100);let n=t.h.log.length;if(t.h.send({t:`eval_in_frame`,code:`1`,id:1}),await w(300),t.h.log.slice(n).some(e=>e.t===`eval_result`))return I(`probe bug: surface still answered after spin`);let r=0,i=performance.now();return await new Promise(e=>{let t=()=>{r++,performance.now()-i>=2e3?e():requestAnimationFrame(t)};requestAnimationFrame(t)}),L(r>=30?`host responsive while the surface spun (${r} frames in 2 s)`:`host starved while the surface spun (${r} frames in 2 s)`,{frames:r,spinConfirmed:!0})}};async function z(e,t={}){let n=C(),r={engine:n,ua:navigator.userAgent,isolatedHost:self.crossOriginIsolated===!0,rows:[]};for(let i of x){if(t.rows?!t.rows.includes(i):S.has(i))continue;let a={mount:e,viewport:t.viewport,interactive:t.interactive===!0,offline:t.offline===!0,engine:n,frames:[]};try{r.rows.push({row:i,...await R[i](a)})}catch(e){r.rows.push({row:i,status:`fail`,detail:T(e)})}finally{for(let e of a.frames)e.remove()}}return r}var B=n();function V(){let e=(0,a.useRef)(!1),t=(0,a.useRef)(null),n=(0,a.useRef)(null),r=(0,a.useRef)(null);return(0,a.useEffect)(()=>{if(e.current)return;e.current=!0;let i=new URLSearchParams(window.location.hash.split(`?`)[1]??``),a=i.get(`rows`),o=a===null?void 0:a.split(`,`).filter(Boolean),s=i.get(`interactive`)===`1`,c=i.get(`offline`)===`1`,l=e=>z(t.current,{rows:e,viewport:n.current,interactive:s,offline:c});window.__hew_probe_run=async e=>{let t=await l(e);return r.current.textContent=JSON.stringify(t,null,2),t},window.__hew_probe={done:!1},l(o).then(e=>{window.__hew_probe={done:!0,results:e},r.current.textContent=JSON.stringify(e,null,2)})},[]),(0,B.jsxs)(`div`,{style:{padding:8,fontFamily:`monospace`,color:`#ddd`,background:`#222`,minHeight:`100vh`},children:[(0,B.jsx)(`div`,{id:`probe-mount`,ref:t}),(0,B.jsx)(`div`,{id:`probe-viewport`,ref:n,style:{position:`relative`,width:600,height:400,background:`#334`,margin:`8px 0`}}),(0,B.jsx)(`pre`,{id:`probe-results`,ref:r})]})}export{V as ProbeRoot};