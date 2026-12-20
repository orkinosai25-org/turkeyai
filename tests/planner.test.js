'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../data/catalog.json');
const { checkActivity, findTransitOptions } = require('../src/constraints');
const { solveItineraries } = require('../src/solver');

test('seasonal activity windows enforce dates and required gear', () => {
  const erciyes = catalog.cities.find((city) => city.id === 'erciyes');
  assert.equal(checkActivity(erciyes, 'skiing', '2027-01-10', ['ski-gear', 'warm-layers']).eligible, true);
  assert.equal(checkActivity(erciyes, 'skiing', '2027-04-10', ['ski-gear', 'warm-layers']).eligible, false);
  assert.deepEqual(
    checkActivity(erciyes, 'skiing', '2027-01-10', ['ski-gear']).missingGear,
    ['warm-layers']
  );

  const bodrum = catalog.cities.find((city) => city.id === 'bodrum');
  assert.equal(checkActivity(bodrum, 'beach', '2027-01-10').eligible, false);
  assert.equal(checkActivity(bodrum, 'beach', '2027-07-10').eligible, true);
});

test('closed transit edges are excluded and alternatives retain connection buffers', () => {
  const summer = findTransitOptions(catalog, 'cappadocia', 'erciyes', '2027-07-10');
  assert.equal(summer.some((option) => option.legs.some((leg) => leg.mode === 'regional-transfer')), false);

  const winter = findTransitOptions(catalog, 'cappadocia', 'erciyes', '2027-01-10');
  assert.equal(winter.some((option) => option.legs.some((leg) => leg.mode === 'regional-transfer')), true);
  assert.ok(winter.every((option) => option.durationHours > 4));
});

test('solver aligns all hotel dates and returns a non-dominated multi-center set', () => {
  const result = solveItineraries(catalog, {
    route: ['istanbul', 'bodrum', 'oludeniz', 'antalya'],
    startDate: '2027-07-01',
    nights: 7,
    travellers: 2,
    maxBudget: 2500,
    pace: 'balanced',
    activities: { bodrum: 'beach', oludeniz: 'boat-tour', antalya: 'beach' }
  });

  assert.ok(result.itineraries.length > 0);
  assert.ok(result.exploredStates > 0);
  for (const itinerary of result.itineraries) {
    assert.equal(itinerary.stays.reduce((sum, stay) => sum + stay.nights, 0), 7);
    assert.equal(itinerary.stays[0].checkIn, '2027-07-01');
    for (let index = 1; index < itinerary.stays.length; index += 1) {
      assert.equal(itinerary.stays[index].checkIn, itinerary.stays[index - 1].checkOut);
      assert.equal(itinerary.transfers[index - 1].departureDate, itinerary.stays[index].checkIn);
    }
  }
  for (let i = 0; i < result.itineraries.length; i += 1) {
    for (let j = 0; j < result.itineraries.length; j += 1) {
      if (i !== j) {
        const a = result.itineraries[i].metrics;
        const b = result.itineraries[j].metrics;
        assert.equal(
          b.totalCost <= a.totalCost &&
          b.transitHours <= a.transitHours &&
          b.pacePenalty <= a.pacePenalty &&
          (b.totalCost < a.totalCost || b.transitHours < a.transitHours || b.pacePenalty < a.pacePenalty),
          false
        );
      }
    }
  }
});

test('ski itinerary requires winter dates, cold-weather gear, and a feasible connection', () => {
  const request = {
    route: ['istanbul', 'erciyes'],
    startDate: '2027-01-12',
    nights: 4,
    travellers: 2,
    activities: { erciyes: 'skiing' },
    packing: ['ski-gear', 'warm-layers']
  };
  assert.ok(solveItineraries(catalog, request).itineraries.length > 0);
  assert.equal(
    solveItineraries(catalog, { ...request, startDate: '2027-04-12' }).itineraries.length,
    0
  );
  assert.equal(
    solveItineraries(catalog, { ...request, packing: ['ski-gear'] }).itineraries.length,
    0
  );
});

test('input errors are explicit instead of returning a success-shaped empty plan', () => {
  assert.throws(
    () => solveItineraries(catalog, { route: ['istanbul'], startDate: '2027-07-01', nights: 2 }),
    /between 2 and 5/
  );
  assert.throws(
    () => solveItineraries(catalog, {
      route: ['istanbul', 'bodrum'],
      startDate: '2027-02-01',
      nights: 2,
      activities: { bodrum: 'not-an-activity' }
    }),
    /Unknown activity/
  );
});
