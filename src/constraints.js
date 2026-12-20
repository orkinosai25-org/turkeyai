'use strict';

const { datesForNights, monthOf } = require('./date-utils');

function getCity(catalog, cityId) {
  return catalog.cities.find((city) => city.id === cityId);
}

function checkActivity(city, activityId, date, packing = []) {
  if (!activityId) return { eligible: true, missingGear: [] };
  const activity = city.activities[activityId];
  if (!activity) {
    return { eligible: false, reason: `Unknown activity "${activityId}" for ${city.name}` };
  }
  if (!activity.months.includes(monthOf(date))) {
    return { eligible: false, reason: `${activityId} is out of season in ${date}` };
  }
  const packed = new Set(packing);
  const missingGear = activity.gear.filter((item) => !packed.has(item));
  if (missingGear.length > 0) {
    return { eligible: false, reason: `Missing required gear: ${missingGear.join(', ')}`, missingGear };
  }
  return { eligible: true, missingGear: [] };
}

function eligibleLodgings(city, { checkIn, nights, travellers }) {
  const stayDates = datesForNights(checkIn, nights);
  return city.lodgings
    .map((lodging) => ({
      ...lodging,
      roomCount: Math.ceil(travellers / lodging.maxGuestsPerRoom),
      totalCost: nights * lodging.nightlyRate * Math.ceil(travellers / lodging.maxGuestsPerRoom)
    }))
    .filter((lodging) =>
      nights >= lodging.minimumStay &&
      lodging.roomCount <= lodging.rooms &&
      stayDates.every((date) => !lodging.blackouts.includes(date))
    );
}

function findTransitOptions(catalog, from, to, travelDate, { maxHops = 4 } = {}) {
  if (from === to) return [{ legs: [], fare: 0, durationHours: 0 }];
  const month = monthOf(travelDate);
  const options = [];

  function visit(current, visited, legs, fare, durationHours) {
    if (legs.length >= maxHops) return;
    for (const edge of catalog.transitEdges) {
      if (edge.from !== current || visited.has(edge.to) || edge.closedMonths.includes(month)) continue;
      const leg = {
        from: edge.from,
        to: edge.to,
        mode: edge.mode,
        fare: edge.fare,
        durationHours: edge.durationHours +
          (edge.connectionBufferMinutes + edge.transferMinutes) / 60
      };
      const nextLegs = [...legs, leg];
      const nextFare = fare + leg.fare;
      const nextDuration = durationHours + leg.durationHours;
      if (edge.to === to) {
        options.push({ legs: nextLegs, fare: nextFare, durationHours: nextDuration });
      } else {
        const nextVisited = new Set(visited);
        nextVisited.add(edge.to);
        visit(edge.to, nextVisited, nextLegs, nextFare, nextDuration);
      }
    }
  }

  visit(from, new Set([from]), [], 0, 0);
  return options.filter((candidate, index) => !options.some((other, otherIndex) =>
    index !== otherIndex &&
    other.fare <= candidate.fare &&
    other.durationHours <= candidate.durationHours &&
    (other.fare < candidate.fare || other.durationHours < candidate.durationHours)
  ));
}

module.exports = { checkActivity, eligibleLodgings, findTransitOptions, getCity };
