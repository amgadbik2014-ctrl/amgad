import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const MIME_MAP: Record<string, string> = {
  '.wasm': 'application/wasm',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.hew': 'application/octet-stream',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
};

async function startServer() {
  const app = express();

  // Redirect /hew -> /hew/ so relative ./ and asset paths resolve cleanly under /hew/
  app.use((req, res, next) => {
    if (req.path === '/hew' && !req.originalUrl.startsWith('/hew/')) {
      const qIdx = req.originalUrl.indexOf('?');
      const query = qIdx >= 0 ? req.originalUrl.slice(qIdx) : '';
      res.redirect(302, `/hew/${query}`);
      return;
    }
    next();
  });

  // Serve self-hosted open-source Hew3D web application (v1.5.0-pre.4 + HewLaser bridge)
  const hewWebDir = path.resolve(__dirname, 'hew-web');
  if (fs.existsSync(hewWebDir)) {
    // Serve pre-compressed .gz assets (cuts WASM 14.3MB -> 4.6MB & JS 3.4MB -> 0.75MB)
    app.use('/hew', (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }

      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      if (!acceptEncoding.includes('gzip')) {
        next();
        return;
      }

      let decodedPath = '';
      try {
        decodedPath = decodeURIComponent(req.path);
      } catch {
        res.status(400).end();
        return;
      }

      const relPath = decodedPath.replace(/^\/+/, '');
      if (!relPath || relPath.endsWith('/')) {
        next();
        return;
      }

      const candidate = path.resolve(hewWebDir, relPath);
      if (!candidate.startsWith(hewWebDir + path.sep)) {
        res.status(403).end();
        return;
      }

      const gzCandidate = `${candidate}.gz`;
      if (!fs.existsSync(gzCandidate)) {
        next();
        return;
      }

      const ext = path.extname(candidate).toLowerCase();
      const mime = MIME_MAP[ext];
      if (mime) {
        res.setHeader('Content-Type', mime);
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.removeHeader('X-Frame-Options');

      if (relPath.startsWith('assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }

      res.sendFile(gzCandidate, (err) => {
        if (err && !res.headersSent) {
          next(err);
        }
      });
    });

    app.use(
      '/hew',
      express.static(hewWebDir, {
        index: 'index.html',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.gz')) {
            res.setHeader('Content-Type', 'application/octet-stream');
          } else {
            const ext = path.extname(filePath).toLowerCase();
            if (MIME_MAP[ext]) {
              res.setHeader('Content-Type', MIME_MAP[ext]);
            }
          }
          if (
            filePath.endsWith(`${path.sep}index.html`) ||
            filePath.endsWith(`${path.sep}hew-laser-bridge.js`)
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
          // Allow seamless same-origin embedding inside HewLaser 3D
          res.removeHeader('X-Frame-Options');
        },
      })
    );
  }

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HewLaser 3D + Self-Hosted Hew3D running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
