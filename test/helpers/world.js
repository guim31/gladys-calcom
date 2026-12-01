// -----------------------------------------------------------------------------
// A test world: the SDK's fake Gladys, the fake Cal.com, a settable clock,
// an in-memory store and a limiter that never waits. Times are read in
// Europe/Paris (the TZ the supervisor injects for a French instance).
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { API_KEY, createFakeCalcom } from './fake-calcom.js';

process.env.TZ = 'Europe/Paris';

export const NOW = Date.parse('2026-10-12T06:00:00.000Z'); // Monday 12 October 2026, 08:00 in Paris

export function createMemoryStore(initial = {}) {
  const data = structuredClone(initial);
  return {
    data,
    saves: 0,
    async load() {},
    get: (key) => data[key],
    set(key, value) {
      if (value === undefined) {
        delete data[key];
      } else {
        data[key] = value;
      }
    },
    keys: () => Object.keys(data),
    async save() {
      this.saves += 1;
    },
  };
}

export function account(selector, config = {}, firstName = 'Alex') {
  return {
    user: { selector, first_name: firstName, language: 'fr' },
    config: { api_key: API_KEY, base_url: 'https://api.cal.com', ...config },
  };
}

/** The calendar external id the integration gives a user (selector of the fake: `test-integration`). */
export const calendarIdOf = (user) => `ext:test-integration:${user}:bookings`;

/** A calendar already pushed, with its user-owned flags. */
export function calendar(user, { shared = true, sync = true } = {}) {
  return { user, external_id: calendarIdOf(user), name: 'Cal.com', sync, shared };
}

/**
 * @param {object} [options]
 * @param {object[]} [options.accounts]
 * @param {object[]} [options.calendars]
 * @param {object[]} [options.bookings] raw API bookings
 * @param {object} [options.config]
 * @param {object} [options.store] initial store content (shared with a previous world: restart)
 * @param {number} [options.now]
 */
export async function createWorld(options = {}) {
  const clock = { now: options.now ?? NOW };
  const calcom = createFakeCalcom({ bookings: options.bookings });
  const store = options.storeObject ?? createMemoryStore(options.store ?? {});
  const gladys = createFakeGladys({
    config: options.config ?? {},
    calendarAccounts: options.accounts ?? [account('alex')],
    calendars: options.calendars ?? [calendar('alex')],
  });
  const app = registerHandlers(gladys, {
    fetchImpl: calcom.fetchImpl,
    now: () => clock.now,
    store,
    limiter: { schedule: (fn) => Promise.resolve().then(fn) },
    sleep: async () => {},
    timers: false,
  });
  await gladys.connect();
  await app.idle();
  return {
    gladys,
    fake: gladys.fake,
    app,
    syncer: app.syncer,
    calcom,
    store,
    clock,
    eventsOf(calendarExternalId) {
      return gladys.fake.calendarEvents.filter(
        (event) => event.calendar_external_id === calendarExternalId,
      );
    },
    sceneEvents(key) {
      return gladys.fake.sceneEvents.filter((event) => event.key === key);
    },
    async sync() {
      const report = await app.syncer.syncAll();
      await app.idle();
      return report;
    },
  };
}
