'use strict';

const form = document.querySelector('#planner-form');
const status = document.querySelector('#status');
const results = document.querySelector('#results');
const dateInput = document.querySelector('#start-date');

dateInput.value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
  .toISOString()
  .slice(0, 10);

function addText(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function renderItinerary(itinerary, index) {
  const card = document.createElement('article');
  card.className = 'itinerary-card';
  addText(card, 'p', `OPTION ${index + 1}`, 'eyebrow');
  addText(card, 'h3', itinerary.stays.map((stay) => stay.cityName).join(' → '));
  addText(
    card,
    'p',
    `Total ${itinerary.metrics.totalCost.toFixed(2)} synthetic units · ` +
      `${itinerary.metrics.transitHours.toFixed(1)} transit hours · ` +
      `pace fit ${itinerary.metrics.pacePenalty.toFixed(1)}`,
    'metrics'
  );
  for (const stay of itinerary.stays) {
    addText(card, 'p',
      `${stay.cityName}: ${stay.nights} night(s), ${stay.checkIn}–${stay.checkOut} · ${stay.propertyName}`);
  }
  for (const transfer of itinerary.transfers) {
    const modes = transfer.legs.map((leg) => leg.mode).join(' + ');
    addText(card, 'p', `${transfer.from} → ${transfer.to}: ${modes} · ${transfer.durationHours.toFixed(1)} h`);
  }
  return card;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  results.replaceChildren();
  status.textContent = 'Searching the local fixture catalog…';
  const route = document.querySelector('#route').value
    .split(',')
    .map((city) => city.trim())
    .filter(Boolean);

  let activities;
  try {
    activities = JSON.parse(document.querySelector('#activities').value || '{}');
  } catch {
    status.textContent = 'Activities must be valid JSON.';
    return;
  }

  const budgetValue = document.querySelector('#budget').value;
  const request = {
    route,
    startDate: dateInput.value,
    nights: Number(document.querySelector('#nights').value),
    travellers: Number(document.querySelector('#travellers').value),
    pace: document.querySelector('#pace').value,
    activities,
    packing: [...form.querySelectorAll('input[name="gear"]:checked')].map((input) => input.value)
  };
  if (budgetValue !== '') request.maxBudget = Number(budgetValue);

  try {
    const response = await fetch('/api/itineraries', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request)
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Unable to plan this trip');
    if (payload.itineraries.length === 0) {
      status.textContent = 'No itinerary satisfies all of those constraints.';
      return;
    }
    status.textContent = `${payload.itineraries.length} Pareto-ranked option(s); explored ${payload.exploredStates} search states.`;
    payload.itineraries.forEach((itinerary, index) => {
      results.append(renderItinerary(itinerary, index));
    });
  } catch (error) {
    status.textContent = error.message;
  }
});
