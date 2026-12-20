'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const catalog = require('../data/catalog.json');
const { FileJournal, HoldManager } = require('../src/journal');

async function createTempManager(t, { rooms = 2, clock = () => Date.parse('2027-01-01T00:00:00.000Z') } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'turkiye-planner-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const fixture = structuredClone(catalog);
  fixture.cities[0].lodgings[0].rooms = rooms;
  const journal = new FileJournal(path.join(directory, 'holds.jsonl'));
  return {
    directory,
    fixture,
    journal,
    manager: new HoldManager({ catalog: fixture, journal, ttlMs: 60_000, clock })
  };
}

test('concurrent package holds cannot exceed room allotment', async (t) => {
  const { manager } = await createTempManager(t, { rooms: 2 });
  const requests = Array.from({ length: 1000 }, () => manager.createHolds([{
    propertyId: 'ist-harbor-house',
    checkIn: '2027-02-01',
    checkOut: '2027-02-03',
    rooms: 1
  }]));
  const outcomes = await Promise.allSettled(requests);
  const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
  const rejected = outcomes.filter((outcome) => outcome.status === 'rejected');
  assert.equal(fulfilled.length, 2);
  assert.equal(rejected.length, 998);
  assert.ok(rejected.every((outcome) => /Insufficient rooms/.test(outcome.reason.message)));
});

test('a journaled multi-center hold is restored after constructing a new manager', async (t) => {
  const { fixture, journal, manager } = await createTempManager(t);
  const holds = await manager.createHolds([
    { propertyId: 'ist-harbor-house', checkIn: '2027-02-01', checkOut: '2027-02-02' },
    { propertyId: 'cap-stone-lodge', checkIn: '2027-02-02', checkOut: '2027-02-04' }
  ]);
  assert.equal(holds.length, 2);

  const restarted = new HoldManager({ catalog: fixture, journal, ttlMs: 60_000 });
  await assert.rejects(
    restarted.createHolds([{
      propertyId: 'ist-harbor-house',
      checkIn: '2027-02-01',
      checkOut: '2027-02-02',
      rooms: 2
    }]),
    /Insufficient rooms/
  );
});

test('expired holds no longer consume inventory', async (t) => {
  let now = Date.parse('2027-01-01T00:00:00.000Z');
  const { manager } = await createTempManager(t, { rooms: 1, clock: () => now });
  await manager.createHolds([{
    propertyId: 'ist-harbor-house',
    checkIn: '2027-02-01',
    checkOut: '2027-02-02'
  }]);
  now += 60_001;
  const next = await manager.createHolds([{
    propertyId: 'ist-harbor-house',
    checkIn: '2027-02-01',
    checkOut: '2027-02-02'
  }]);
  assert.equal(next.length, 1);
});

test('corrupt journal data is reported during recovery', async (t) => {
  const { directory, fixture } = await createTempManager(t);
  const filePath = path.join(directory, 'corrupt.jsonl');
  await fs.writeFile(filePath, '{"type":"unknown"}\n{broken\n');
  const manager = new HoldManager({ catalog: fixture, journal: new FileJournal(filePath) });
  await assert.rejects(manager.createHolds([{
    propertyId: 'ist-harbor-house',
    checkIn: '2027-02-01',
    checkOut: '2027-02-02'
  }]), /Invalid journal entry on line 2/);
});

test('an incomplete final journal write is discarded while complete records recover', async (t) => {
  const { directory } = await createTempManager(t);
  const filePath = path.join(directory, 'partial.jsonl');
  const completeRecord = `${JSON.stringify({ type: 'holds-created', holds: [] })}\n`;
  await fs.writeFile(filePath, `${completeRecord}{"type":"holds-created","holds":[`);
  const journal = new FileJournal(filePath);

  assert.deepEqual(await journal.readEvents(), [{ type: 'holds-created', holds: [] }]);
  assert.equal(await fs.readFile(filePath, 'utf8'), completeRecord);
});
