'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { URL } = require('url');
const { WinOnXService } = require('../core/winonxService');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function createBridgeServer(options = {}) {
  const rendererDir = path.resolve(options.rendererDir || path.join(__dirname, '..', 'renderer'));
  const service = options.service || new WinOnXService({ dataDir: options.dataDir });
  const sseClients = new Set();

  const emitEvent = (type, data) => {
    const payload = `data: ${JSON.stringify({ type, data })}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  service.engine.on('log', (entry) => emitEvent('log', entry));
  service.engine.on('logs:cleared', (data) => emitEvent('logs:cleared', data));
  service.engine.on('process:started', (proc) => emitEvent('process:started', proc));
  service.engine.on('process:exited', (proc) => emitEvent('process:exited', proc));

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = reqUrl.pathname;

    // Server-Sent Events stream for live logs & process updates
    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write('event: ready\ndata: {"ok":true}\n\n');
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // RPC-style API mirroring preload.js
    if (req.method === 'POST' && pathname.startsWith('/api/')) {
      const action = pathname.slice('/api/'.length);
      try {
        const body = await readBody(req);
        let data;
        switch (action) {
          case 'bootstrap':
            data = await service.init();
            break;
          case 'refreshWine':
            data = service.refreshWineEnvironment();
            break;
          case 'updateConfig':
            data = service.updateConfig(body.patch || body);
            break;
          case 'createBottle':
            data = await service.createBottle(body);
            break;
          case 'updateBottle':
            data = await service.updateBottle(body.bottleId, body.patch);
            break;
          case 'cloneBottle':
            data = await service.cloneBottle(body.bottleId, body.newName);
            break;
          case 'deleteBottle':
            data = await service.deleteBottle(body.bottleId);
            break;
          case 'initializeBottle':
            data = await service.initializeBottlePrefix(body.bottleId);
            break;
          case 'rebootBottle':
            data = await service.rebootBottle(body.bottleId);
            break;
          case 'killBottle':
            data = await service.killBottle(body.bottleId);
            break;
          case 'addDriveMount':
            data = service.addDriveMount(body.bottleId, body.mount);
            break;
          case 'removeDriveMount':
            data = service.removeDriveMount(body.bottleId, body.letter);
            break;
          case 'scanBottleApps':
            data = service.scanBottleApps(body.bottleId);
            break;
          case 'addApp':
            data = service.addApp(body.bottleId, body.appInput);
            break;
          case 'updateApp':
            data = service.updateApp(body.bottleId, body.appId, body.patch);
            break;
          case 'removeApp':
            data = service.removeApp(body.bottleId, body.appId);
            break;
          case 'launchApp':
            data = service.launchApp(body.bottleId, body.appId);
            break;
          case 'runExecutable':
            data = service.runExecutable(body.bottleId, body.options);
            break;
          case 'launchUtility':
            data = service.launchUtility(body.bottleId, body.utilityId);
            break;
          case 'installRuntime':
            data = service.installRuntime(body.bottleId, body.componentId);
            break;
          case 'stopProcess':
            data = service.stopProcess(body.runId);
            break;
          case 'clearLogs':
            data = service.clearLogs(body.bottleId || null);
            break;
          case 'openDriveC':
            data = { opened: service.getDriveCPath(body.bottleId), browserMode: true };
            break;
          default:
            return sendJson(res, 404, { ok: false, error: `Unknown API action: ${action}` });
        }
        return sendJson(res, 200, { ok: true, data });
      } catch (err) {
        return sendJson(res, 400, {
          ok: false,
          error: err.message || String(err),
          code: err.code || 'ERR',
        });
      }
    }

    // Avoid 404 console noise for /favicon.ico
    if (req.method === 'GET' && pathname === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }

    // Static assets for renderer
    let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const safePath = path.resolve(rendererDir, relPath);
    if (!safePath.startsWith(rendererDir)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
      const ext = path.extname(safePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      return fs.createReadStream(safePath).pipe(res);
    }

    res.writeHead(404);
    res.end('Not Found');
  });

  return { server, service };
}

module.exports = { createBridgeServer };
