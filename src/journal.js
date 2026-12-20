'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { parseDate } = require('./date-utils');

class FileJournal {
  constructor(filePath) {
    this.filePath = filePath;
  }

  async readEvents() {
    let contents;
    try {
      contents = await fs.readFile(this.filePath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
    if (contents && !contents.endsWith('\n')) {
      const lastCompleteRecord = contents.lastIndexOf('\n') + 1;
      contents = contents.slice(0, lastCompleteRecord);
      await fs.truncate(this.filePath, Buffer.byteLength(contents));
      console.warn('Discarded an incomplete trailing booking-journal record during recovery.');
    }
    return contents.split('\n').filter(Boolean).map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(`Invalid journal entry on line ${index + 1}: ${error.message}`);
      }
    });
  }

  async append(event) {
    const directory = path.dirname(this.filePath);
    await fs.mkdir(directory, { recursive: true });
    const handle = await fs.open(this.filePath, 'a', 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(event)}\n`, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    const directoryHandle = await fs.open(directory, 'r');
    try {
      await directoryHandle.sync();
    } finally {
      await directoryHandle.close();
    }
  }
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

function conflict(message, statusCode = 409) {
  return Object.assign(new Error(message), { statusCode });
}

class HoldManager {
  constructor({ catalog, journal, ttlMs = 10 * 60 * 1000, clock = Date.now }) {
    this.catalog = catalog;
    this.journal = journal;
    this.ttlMs = ttlMs;
    this.clock = clock;
    this.holds = new Map();
    this.tail = Promise.resolve();
    this.ready = this.restore();
  }

  async restore() {
    const events = await this.journal.readEvents();
    for (const event of events) {
      if (event.type === 'holds-created') {
        for (const hold of event.holds) this.holds.set(hold.id, hold);
      } else if (event.type === 'holds-released') {
        for (const id of event.holdIds) {
          const hold = this.holds.get(id);
          if (hold) hold.status = 'released';
        }
      } else {
        throw new Error(`Unknown journal event type: ${event.type}`);
      }
    }
  }

  withLock(operation) {
    const result = this.tail.then(operation, operation);
    this.tail = result.catch(() => {});
    return result;
  }

  async createHolds(stays) {
    return this.withLock(async () => {
      await this.ready;
      if (!Array.isArray(stays) || stays.length === 0) {
        throw conflict('stays must contain at least one lodging interval', 400);
      }
      const now = this.clock();
      const proposed = [];

      for (const stay of stays) {
        const lodging = this.catalog.cities
          .flatMap((city) => city.lodgings)
          .find((item) => item.id === stay.propertyId);
        if (!lodging) throw conflict(`Unknown property: ${stay.propertyId}`, 400);
        try {
          parseDate(stay.checkIn);
          parseDate(stay.checkOut);
        } catch (error) {
          throw conflict(error.message, 400);
        }
        if (stay.checkOut <= stay.checkIn) {
          throw conflict('checkOut must be after checkIn', 400);
        }
        const rooms = stay.rooms ?? 1;
        if (!Number.isInteger(rooms) || rooms < 1 || rooms > lodging.rooms) {
          throw conflict('rooms must be a positive integer within the property allotment', 400);
        }

        const occupied = [...this.holds.values(), ...proposed]
          .filter((hold) =>
            hold.status === 'held' &&
            hold.propertyId === stay.propertyId &&
            hold.expiresAt > now &&
            overlaps(hold.checkIn, hold.checkOut, stay.checkIn, stay.checkOut)
          )
          .reduce((sum, hold) => sum + hold.rooms, 0);
        if (occupied + rooms > lodging.rooms) {
          throw conflict(`Insufficient rooms at ${lodging.name}`);
        }
        proposed.push({
          id: randomUUID(),
          propertyId: stay.propertyId,
          checkIn: stay.checkIn,
          checkOut: stay.checkOut,
          rooms,
          createdAt: new Date(now).toISOString(),
          expiresAt: now + this.ttlMs,
          status: 'held'
        });
      }

      await this.journal.append({ type: 'holds-created', holds: proposed });
      for (const hold of proposed) this.holds.set(hold.id, hold);
      return proposed;
    });
  }

  async releaseHolds(holdIds) {
    return this.withLock(async () => {
      await this.ready;
      if (!Array.isArray(holdIds) || holdIds.length === 0) {
        throw conflict('holdIds must contain at least one ID', 400);
      }
      const now = this.clock();
      const activeIds = [...new Set(holdIds)].filter((id) => {
        const hold = this.holds.get(id);
        return hold && hold.status === 'held' && hold.expiresAt > now;
      });
      if (activeIds.length === 0) throw conflict('No active holds found');
      await this.journal.append({ type: 'holds-released', holdIds: activeIds });
      for (const id of activeIds) this.holds.get(id).status = 'released';
      return activeIds;
    });
  }
}

module.exports = { FileJournal, HoldManager };
