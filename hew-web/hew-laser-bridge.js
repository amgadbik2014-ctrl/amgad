(() => {
  // 0. Capture native fetch BEFORE any host iframe shim overrides window.fetch
  const nativeFetch = window.fetch.bind(window);
  window.__hewNativeFetch = nativeFetch;

  window.__hewFetchWasm = async function fetchHewWasm(fallbackUrl) {
    if (typeof DecompressionStream === 'function') {
      try {
        const res = await nativeFetch('/hew/assets/wasm_api_bg-BgYrXni5.wasm.gz');
        if (res.ok && res.body) {
          const total = Number(res.headers.get('content-length')) || 4970441;
          let loaded = 0;
          let lastPct = -1;
          const progressStream = new TransformStream({
            transform(chunk, controller) {
              loaded += chunk.byteLength;
              const pct = Math.min(99, Math.round((loaded / total) * 100));
              if (pct !== lastPct) {
                lastPct = pct;
                window.parent.postMessage(
                  { type: 'HEWLASER_LOAD_PROGRESS', loaded, total, percent: pct },
                  '*'
                );
              }
              controller.enqueue(chunk);
            },
            flush() {
              window.parent.postMessage(
                { type: 'HEWLASER_LOAD_PROGRESS', loaded: total, total, percent: 100 },
                '*'
              );
            },
          });
          const decompressed = res.body
            .pipeThrough(progressStream)
            .pipeThrough(new DecompressionStream('gzip'));
          return new Response(decompressed, {
            status: 200,
            headers: { 'Content-Type': 'application/wasm' },
          });
        }
      } catch {
        // Fall back to direct uncompressed .wasm fetch below
      }
    }
    return nativeFetch(fallbackUrl);
  };

  // 1. Auto-enable Hew3D Preview -> Plugins switch before the bundle reads localStorage
  try {
    const key = 'hew.settings.preview';
    const raw = localStorage.getItem(key);
    let parsed = { off: [], on: ['plugins'] };
    if (raw) {
      try {
        const obj = JSON.parse(raw);
        if (obj && typeof obj === 'object') {
          const off = Array.isArray(obj.off) ? obj.off.filter((x) => x !== 'plugins') : [];
          const on = Array.isArray(obj.on) ? obj.on : [];
          if (!on.includes('plugins')) on.push('plugins');
          parsed = { off, on };
        }
      } catch {
        parsed = { off: [], on: ['plugins'] };
      }
    }
    localStorage.setItem(key, JSON.stringify(parsed));
  } catch {
    // ignore storage errors
  }

  // 2. Expose Hew3D's plugin-host bridge hook so host-BcfwMvJr.js attaches window.__hew_test.plugins
  if (typeof window.__hew_test !== 'object' || window.__hew_test === null) {
    window.__hew_test = {};
  }

  let reqSeq = 1;
  async function rpc(method, params) {
    const plugins = window.__hew_test && window.__hew_test.plugins;
    if (!plugins || typeof plugins.call !== 'function') {
      throw new Error('لم يكتمل تحميل نواة Hew3D بعد. افتح نموذجاً أو ارسم شكلاً أولاً.');
    }
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      id: 'bridge_' + (reqSeq++),
      method,
      params: params || {},
    });
    const raw = await plugins.call(payload);
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && parsed.error) {
      const msg =
        (parsed.error.data && (parsed.error.data.explanation || parsed.error.data.refusal)) ||
        parsed.error.message ||
        'RPC error';
      throw new Error(msg);
    }
    return parsed ? parsed.result : null;
  }

  async function extractLiveModelToParent() {
    // First try saving native .hew document bytes in memory (lossless faces, layers & tags)
    try {
      const res = await rpc('hew.doc.save', { format: 'hew' });
      if (res && res.bytes_base64) {
        window.parent.postMessage(
          {
            type: 'HEWLASER_LIVE_MODEL',
            format: 'hew',
            bytesBase64: res.bytes_base64,
            fileName: 'hew3d-live.hew',
          },
          '*'
        );
        return;
      }
    } catch (err) {
      // Fall back to GLB export if document save asks for a path or hits a guard
      try {
        const exp = await rpc('hew.doc.export', { format: 'glb' });
        if (exp && exp.bytes_base64) {
          window.parent.postMessage(
            {
              type: 'HEWLASER_LIVE_MODEL',
              format: 'glb',
              bytesBase64: exp.bytes_base64,
              fileName: 'hew3d-live.glb',
            },
            '*'
          );
          return;
        }
      } catch {
        // Re-throw original meaningful error
      }
      window.parent.postMessage(
        {
          type: 'HEWLASER_LIVE_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
        '*'
      );
    }
  }

  // Listen to commands from parent HewLaser shell
  window.addEventListener('message', async (ev) => {
    const data = ev.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'HEWLASER_PING') {
      const ready = Boolean(window.__hew_test && window.__hew_test.plugins && window.__hew_test.plugins.call);
      window.parent.postMessage({ type: 'HEWLASER_STATUS', ready }, '*');
      return;
    }

    if (data.type === 'HEWLASER_EXPORT_LIVE') {
      await extractLiveModelToParent();
      return;
    }

    if (data.type === 'HEWLASER_RPC') {
      try {
        const result = await rpc(data.method, data.params);
        window.parent.postMessage({ type: 'HEWLASER_RPC_RESULT', id: data.id, result }, '*');
      } catch (err) {
        window.parent.postMessage(
          {
            type: 'HEWLASER_RPC_RESULT',
            id: data.id,
            error: err instanceof Error ? err.message : String(err),
          },
          '*'
        );
      }
    }
  });

  // 3. Inject an in-canvas HewLaser trigger button directly inside Hew3D UI once mounted
  function mountTriggerButton() {
    if (document.getElementById('hewlaser-inapp-trigger')) return;
    if (!document.body) return;

    const btn = document.createElement('button');
    btn.id = 'hewlaser-inapp-trigger';
    btn.type = 'button';
    btn.dir = 'rtl';
    btn.textContent = 'تطبيق السماكة والتعشيق والليزر (1–20mm)';
    btn.style.cssText = [
      'position:fixed',
      'bottom:16px',
      'right:16px',
      'z-index:9999',
      'padding:9px 16px',
      'border-radius:8px',
      'border:1px solid rgba(245,158,11,0.55)',
      'background:#f59e0b',
      'color:#0b0f17',
      'font-family:system-ui,-apple-system,sans-serif',
      'font-size:12px',
      'font-weight:700',
      'cursor:pointer',
      'box-shadow:0 6px 20px rgba(0,0,0,0.45)',
    ].join(';');
    btn.addEventListener('mouseenter', () => {
      btn.style.background = '#fbbf24';
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.background = '#f59e0b';
    });
    btn.addEventListener('click', () => {
      void extractLiveModelToParent();
    });
    document.body.appendChild(btn);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountTriggerButton);
  } else {
    mountTriggerButton();
  }

  // Clean any stale Service Worker cache from earlier builds so fixed assets always load fresh
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const reg of regs) void reg.unregister();
      })
      .catch(() => {});
  }

  // Forward uncaught boot/kernel errors to parent HewLaser shell
  window.addEventListener('error', (ev) => {
    if (ev && ev.message) {
      window.parent.postMessage({ type: 'HEWLASER_LOAD_ERROR', message: String(ev.message) }, '*');
    }
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev && ev.reason;
    const msg = reason instanceof Error ? reason.message : String(reason || '');
    if (msg) {
      window.parent.postMessage({ type: 'HEWLASER_LOAD_ERROR', message: msg }, '*');
    }
  });

  // Notify parent when plugin host attaches
  const pollReady = setInterval(() => {
    if (window.__hew_test && window.__hew_test.plugins && window.__hew_test.plugins.call) {
      window.parent.postMessage({ type: 'HEWLASER_STATUS', ready: true }, '*');
      clearInterval(pollReady);
    }
  }, 500);
})();
