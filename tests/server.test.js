'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server');

test('local server serves the planner and validates itinerary requests', async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'turkiye-server-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const server = createServer({ dataDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) =>
    server.close((error) => error ? reject(error) : resolve())
  ));
  const base = `http://127.0.0.1:${server.address().port}`;

  const home = await fetch(base);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Plan your itinerary/);

  const health = await fetch(`${base}/api/health`);
  assert.deepEqual(await health.json(), { status: 'ok', mode: 'offline' });

  const invalid = await fetch(`${base}/api/itineraries`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ route: ['istanbul'], startDate: '2027-01-01', nights: 2 })
  });
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /between 2 and 5/);
});
