'use strict';

const { addDays } = require('./date-utils');
const { checkActivity, eligibleLodgings, findTransitOptions, getCity } = require('./constraints');

const PACE_TARGET_HOURS = { relaxed: 2, balanced: 4, fast: 7 };

function inputError(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function validateInput(catalog, input) {
  if (!input || !Array.isArray(input.route) || input.route.length < 2 || input.route.length > 5) {
    throw inputError('route must contain between 2 and 5 city IDs in travel order');
  }
  if (new Set(input.route).size !== input.route.length) {
    throw inputError('route cannot visit the same city more than once');
  }
  const cities = input.route.map((cityId) => getCity(catalog, cityId));
  if (cities.some((city) => !city)) throw inputError('route contains an unknown city ID');
  if (typeof input.startDate !== 'string') throw inputError('startDate is required');
  try {
    addDays(input.startDate, 0);
  } catch (error) {
    throw inputError(error.message);
  }
  const nights = Number(input.nights);
  const travellers = Number(input.travellers ?? 1);
  if (!Number.isInteger(nights) || nights < input.route.length || nights > 30) {
    throw inputError(`nights must be an integer from ${input.route.length} to 30`);
  }
  if (!Number.isInteger(travellers) || travellers < 1 || travellers > 20) {
    throw inputError('travellers must be an integer from 1 to 20');
  }
  if (input.maxBudget !== undefined &&
      (!Number.isFinite(Number(input.maxBudget)) || Number(input.maxBudget) < 0)) {
    throw inputError('maxBudget must be a non-negative number');
  }
  const pace = input.pace ?? 'balanced';
  if (!Object.hasOwn(PACE_TARGET_HOURS, pace)) {
    throw inputError('pace must be relaxed, balanced, or fast');
  }
  const activities = input.activities ?? {};
  if (typeof activities !== 'object' || Array.isArray(activities)) {
    throw inputError('activities must map city IDs to activity IDs');
  }
  for (const [cityId, activityId] of Object.entries(activities)) {
    const city = getCity(catalog, cityId);
    if (!city || !input.route.includes(cityId)) {
      throw inputError(`activities contains a city outside the route: ${cityId}`);
    }
    if (typeof activityId !== 'string' || !city.activities[activityId]) {
      throw inputError(`Unknown activity "${activityId}" for ${city.name}`);
    }
  }
  const packing = input.packing ?? [];
  if (!Array.isArray(packing) || packing.some((item) => typeof item !== 'string')) {
    throw inputError('packing must be an array of gear IDs');
  }
  return {
    cities,
    route: input.route,
    startDate: input.startDate,
    nights,
    travellers,
    maxBudget: input.maxBudget === undefined ? Infinity : Number(input.maxBudget),
    pace,
    activities,
    packing
  };
}

function isDominated(candidate, other) {
  const a = candidate.metrics;
  const b = other.metrics;
  return b.totalCost <= a.totalCost &&
    b.transitHours <= a.transitHours &&
    b.pacePenalty <= a.pacePenalty &&
    (b.totalCost < a.totalCost || b.transitHours < a.transitHours || b.pacePenalty < a.pacePenalty);
}

function solveItineraries(catalog, input, { maxSearchStates = 50000, maxResults = 20 } = {}) {
  const request = validateInput(catalog, input);
  const itineraries = [];
  let exploredStates = 0;
  const targetHours = PACE_TARGET_HOURS[request.pace];

  function record(stays, transfers, totalCost, transitHours) {
    const averageTravelHours = transfers.length === 0
      ? 0
      : transitHours / transfers.length;
    const pacePenalty = Math.abs(averageTravelHours - targetHours);
    itineraries.push({
      route: stays.map((stay) => stay.cityId),
      stays,
      transfers,
      metrics: {
        totalCost: Number(totalCost.toFixed(2)),
        transitHours: Number(transitHours.toFixed(2)),
        pacePenalty: Number(pacePenalty.toFixed(2))
      }
    });
  }

  function search(index, offset, remainingNights, stays, transfers, partialCost, transitHours) {
    exploredStates += 1;
    if (exploredStates > maxSearchStates) {
      throw new RangeError(`Search exceeded the ${maxSearchStates} state limit`);
    }
    const city = request.cities[index];
    const checkIn = addDays(request.startDate, offset);
    const maxNightsHere = remainingNights - (request.route.length - index - 1);

    for (let stayNights = 1; stayNights <= maxNightsHere; stayNights += 1) {
      const activity = checkActivity(
        city,
        request.activities[city.id],
        checkIn,
        request.packing
      );
      if (!activity.eligible) continue;

      const lodgingOptions = eligibleLodgings(city, {
        checkIn,
        nights: stayNights,
        travellers: request.travellers
      });
      for (const lodging of lodgingOptions) {
        const stayCost = lodging.totalCost;
        const nextCost = partialCost + stayCost;
        if (nextCost > request.maxBudget) continue;
        const checkOut = addDays(checkIn, stayNights);
        const stay = {
          cityId: city.id,
          cityName: city.name,
          checkIn,
          checkOut,
          nights: stayNights,
          propertyId: lodging.id,
          propertyName: lodging.name,
          roomCount: lodging.roomCount,
          nightlyRate: lodging.nightlyRate,
          totalCost: stayCost
        };
        const nextStays = [...stays, stay];

        if (index === request.route.length - 1) {
          if (stayNights === remainingNights) {
            record(nextStays, transfers, nextCost, transitHours);
          }
          continue;
        }

        const nextCity = request.cities[index + 1];
        const transitOptions = findTransitOptions(catalog, city.id, nextCity.id, checkOut);
        for (const transit of transitOptions) {
          const nextTotal = nextCost + transit.fare;
          if (nextTotal > request.maxBudget) continue;
          search(
            index + 1,
            offset + stayNights,
            remainingNights - stayNights,
            nextStays,
            [...transfers, {
              from: city.id,
              to: nextCity.id,
              departureDate: checkOut,
              legs: transit.legs,
              fare: transit.fare,
              durationHours: Number(transit.durationHours.toFixed(2))
            }],
            nextTotal,
            transitHours + transit.durationHours
          );
        }
      }
    }
  }

  search(0, 0, request.nights, [], [], 0, 0);
  const pareto = itineraries.filter((candidate, index) =>
    !itineraries.some((other, otherIndex) =>
      index !== otherIndex && isDominated(candidate, other)
    )
  );
  pareto.sort((a, b) =>
    a.metrics.totalCost - b.metrics.totalCost ||
    a.metrics.transitHours - b.metrics.transitHours ||
    a.metrics.pacePenalty - b.metrics.pacePenalty
  );
  return {
    itineraries: pareto.slice(0, maxResults),
    exploredStates
  };
}

module.exports = { solveItineraries };
