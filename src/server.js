'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { FileJournal, HoldManager } = require('./journal');
const { FileRepository } = require('./repository');
const { solveItineraries } = require('./solver');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(Object.assign(new Error('Request body exceeds 1 MiB'), { statusCode: 413 }));
        request.destroy();
      }
    });
    request.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(Object.assign(new Error('Request body must be valid JSON'), { statusCode: 400 }));
      }
    });
    request.on('error', reject);
  });
}

function serveStatic(response, pathname) {
  const files = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/index.html': ['index.html', 'text/html; charset=utf-8'],
    '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
    '/styles.css': ['styles.css', 'text/css; charset=utf-8']
  };
  const file = files[pathname];
  if (!file) return false;
  response.writeHead(200, { 'content-type': file[1] });
  fs.createReadStream(path.join(PUBLIC_DIR, file[0])).pipe(response);
  return true;
}

function createServer({
  catalog = new FileRepository().loadCatalog(),
  dataDir = path.join(__dirname, '..', 'data', 'runtime'),
  holdTtlMs = 10 * 60 * 1000,
  clock = Date.now
} = {}) {
  const holdManager = new HoldManager({
    catalog,
    journal: new FileJournal(path.join(dataDir, 'booking-journal.jsonl')),
    ttlMs: holdTtlMs,
    clock
  });

  return http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    try {
      if (request.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(response, 200, { status: 'ok', mode: 'offline' });
      }
      if (request.method === 'GET' && url.pathname === '/api/catalog') {
        return sendJson(response, 200, catalog);
      }
      if (request.method === 'POST' && url.pathname === '/api/itineraries') {
        const body = await readJson(request);
        return sendJson(response, 200, solveItineraries(catalog, body));
      }
      if (request.method === 'POST' && url.pathname === '/api/holds') {
        const body = await readJson(request);
        const holds = await holdManager.createHolds(body.stays);
        return sendJson(response, 201, { holds });
      }
      if (request.method === 'DELETE' && url.pathname === '/api/holds') {
        const body = await readJson(request);
        const holdIds = await holdManager.releaseHolds(body.holdIds);
        return sendJson(response, 200, { holdIds });
      }
      if (request.method === 'GET' && serveStatic(response, url.pathname)) return;
      return sendJson(response, 404, { error: 'Not found' });
    } catch (error) {
      const status = error.statusCode || (error instanceof TypeError ? 400 : 500);
      return sendJson(response, status, { error: error.message });
    }
  });
}

module.exports = { createServer };
