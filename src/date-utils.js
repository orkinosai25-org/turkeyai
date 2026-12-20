'use strict';

function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError(`Expected a date in YYYY-MM-DD format; received ${value}`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TypeError(`Invalid calendar date: ${value}`);
  }
  return date;
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(value, days) {
  const date = parseDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return formatDate(date);
}

function datesForNights(checkIn, nights) {
  return Array.from({ length: nights }, (_, index) => addDays(checkIn, index));
}

function monthOf(value) {
  return parseDate(value).getUTCMonth() + 1;
}

module.exports = { addDays, datesForNights, monthOf, parseDate };
