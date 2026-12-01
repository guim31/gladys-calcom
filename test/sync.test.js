// -----------------------------------------------------------------------------
// The synchronization against the SDK's fake Gladys and the fake Cal.com:
// the calendar, its events, the scene triggers, the restarts, the failures.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  NOW,
  account,
  calendar,
  calendarIdOf,
  createMemoryStore,
  createWorld,
} from './helpers/world.js';
import { rawBooking, sampleBookings } from './helpers/fake-calcom.js';
import { registerHandlers } from '../src/app.js';
import { TRIGGERS } from '../src/scenes.js';
import { REMINDER_GRACE_MS } from '../src/bookings.js';

const MINUTE = 60_000;
const ALEX = calendarIdOf('alex');

test('a first synchronization creates the private Cal.com calendar of the user', async () => {
  const world = await createWorld({ calendars: [] });
  assert.deepEqual(world.fake.publishedCalendars, [
    {
      user: 'alex',
      calendars: [{ external_id: ALEX, name: 'Cal.com', color: '#292929' }],
    },
  ]);
  // Private until the user shares it: no scene, no reminder.
  assert.equal(world.fake.calendars[0].shared, false);
  assert.deepEqual(world.fake.sceneEvents, []);
  assert.equal(world.eventsOf(ALEX).length, 3);
});

test('the accepted and pending bookings become events, the cancelled ones do not', async () => {
  const world = await createWorld();
  const [batch] = world.fake.publishedCalendarEvents;
  assert.deepEqual(batch.window, {
    from: new Date(NOW - 24 * 3_600_000).toISOString(),
    // The prune window reaches the largest horizon (180 days) whatever the setting.
    to: new Date(NOW - 24 * 3_600_000 + 180 * 86_400_000).toISOString(),
  });
  assert.deepEqual(
    batch.events.map((event) => event.name),
    [
      '30 Min Meeting between Alex Host and Jane Doe',
      'À confirmer · Visit between Alex Host and Paul Martin',
      'Visit between Alex Host and Sam Petit',
    ],
  );
  assert.deepEqual(batch.events[1], {
    external_id: 'ext:test-integration:alex:booking:9QwErTyUiOp1AsDfGhJkLz',
    name: 'À confirmer · Visit between Alex Host and Paul Martin',
    start: '2026-10-13T12:00:00.000Z',
    end: '2026-10-13T13:00:00.000Z',
    location: "12 rue de l'Exemple, 31000 Toulouse",
    description: 'Invités : Paul Martin, Marie Martin',
  });
  assert.doesNotMatch(JSON.stringify(batch), /@/);
});

test('nothing is written again when nothing changed', async () => {
  const world = await createWorld();
  await world.sync();
  await world.sync();
  assert.equal(world.fake.publishedCalendarEvents.length, 1);
  assert.equal(world.fake.publishedCalendars.length, 0);
  world.calcom.bookings[0].title = 'Renamed';
  await world.sync();
  assert.equal(world.fake.publishedCalendarEvents.length, 2);
});

test('only the followed event types are kept, by slug or by id', async () => {
  const world = await createWorld({ accounts: [account('alex', { event_types: 'Visit' })] });
  assert.deepEqual(
    world.eventsOf(ALEX).map((event) => event.name),
    [
      'À confirmer · Visit between Alex Host and Paul Martin',
      'Visit between Alex Host and Sam Petit',
    ],
  );
  const byId = await createWorld({ accounts: [account('alex', { event_types: '50' })] });
  assert.equal(byId.eventsOf(ALEX).length, 1);
});

test('a new booking and a cancellation fire their triggers, a rescheduling only once', async () => {
  const world = await createWorld();
  world.fake.sceneEvents.length = 0;
  world.calcom.bookings.push(
    rawBooking({
      uid: 'brandNew0000000000000C',
      title: 'Visit between Alex Host and Noa Roux',
      status: 'pending',
      start: '2026-10-20T08:00:00.000Z',
      end: '2026-10-20T09:00:00.000Z',
      eventType: { id: 51, slug: 'visit' },
      location: 'Office',
      attendees: [{ name: 'Noa Roux', email: 'noa@example.com' }],
    }),
  );
  // Rescheduled: the old booking is cancelled, a new one created.
  world.calcom.bookings[0].status = 'cancelled';
  world.calcom.bookings[0].rescheduledToUid = 'moved00000000000000000D';
  world.calcom.bookings.push(
    rawBooking({
      uid: 'moved00000000000000000D',
      start: '2026-10-21T08:00:00.000Z',
      end: '2026-10-21T08:30:00.000Z',
    }),
  );
  // Declined by the host.
  world.calcom.bookings[1].status = 'rejected';
  await world.sync();

  const created = world.sceneEvents(TRIGGERS.BOOKING_CREATED).map((event) => event.data);
  assert.deepEqual(created, [
    {
      title: 'Visit between Alex Host and Noa Roux',
      start: 'mardi 20 octobre, 10:00',
      minutes_until: 8 * 24 * 60 + 2 * 60,
      attendee: 'Noa Roux',
      location: 'Office',
      event_type: 'visit',
      user: 'Alex',
      confirmed: 0,
    },
    {
      title: '30 Min Meeting between Alex Host and Jane Doe',
      start: 'mercredi 21 octobre, 10:00',
      minutes_until: 9 * 24 * 60 + 2 * 60,
      attendee: 'Jane Doe',
      location: 'Cal Video',
      event_type: '30min',
      user: 'Alex',
      confirmed: 1,
    },
  ]);
  const cancelled = world.sceneEvents(TRIGGERS.BOOKING_CANCELLED).map((event) => event.data);
  assert.equal(cancelled.length, 1);
  assert.equal(cancelled[0].title, 'Visit between Alex Host and Paul Martin');
  assert.equal(cancelled[0].confirmed, undefined);
});

test('a private calendar fires nothing, and sharing it later does not replay the past', async () => {
  const world = await createWorld({ calendars: [calendar('alex', { shared: false })] });
  world.calcom.bookings.push(rawBooking({ uid: 'privateNew000000000000' }));
  await world.sync();
  assert.deepEqual(world.fake.sceneEvents, []);
  world.fake.calendars[0].shared = true;
  await world.sync();
  assert.deepEqual(world.sceneEvents(TRIGGERS.BOOKING_CREATED), []);
});

test('a restart neither announces the known bookings nor misses a cancellation', async () => {
  const store = createMemoryStore();
  await createWorld({ storeObject: store });
  const bookings = sampleBookings();
  bookings[0].status = 'cancelled';
  const restarted = await createWorld({ storeObject: store, bookings });
  assert.deepEqual(restarted.sceneEvents(TRIGGERS.BOOKING_CREATED), []);
  assert.equal(restarted.sceneEvents(TRIGGERS.BOOKING_CANCELLED).length, 1);
  // What /data keeps: uids and statuses, no title, no guest, no key.
  assert.doesNotMatch(JSON.stringify(store.data), /Jane|Meeting|cal_live/);
});

test('another key starts afresh: its bookings are not news', async () => {
  const world = await createWorld();
  world.fake.calendarAccounts[0].config.api_key = 'cal_live_other';
  world.calcom.apiKey = 'cal_live_other';
  world.calcom.bookings.push(rawBooking({ uid: 'otherAccount0000000000' }));
  await world.sync();
  assert.deepEqual(world.sceneEvents(TRIGGERS.BOOKING_CREATED), []);
});

test('many changes at once fire nothing', async () => {
  const world = await createWorld();
  for (let index = 0; index < 25; index += 1) {
    world.calcom.bookings.push(
      rawBooking({
        uid: `bulk${index}`,
        start: '2026-10-22T08:00:00.000Z',
        end: '2026-10-22T08:30:00.000Z',
      }),
    );
  }
  await world.sync();
  assert.deepEqual(world.sceneEvents(TRIGGERS.BOOKING_CREATED), []);
});

test('reminders fire once at each threshold, never late after a stop', async () => {
  const world = await createWorld();
  // 08:00, booking at 10:00: the 120-minute reminder is due right away.
  const first = world.sceneEvents(TRIGGERS.BOOKING_STARTING_SOON).map((event) => event.data);
  assert.deepEqual(
    first.map((data) => data.minutes),
    ['120'],
  );
  assert.equal(first[0].minutes_until, 120);
  await world.app.syncer.checkReminders();
  assert.equal(world.sceneEvents(TRIGGERS.BOOKING_STARTING_SOON).length, 1);

  world.clock.now = NOW + 60 * MINUTE; // 09:00
  await world.app.syncer.checkReminders();
  world.clock.now = NOW + 90 * MINUTE + 30_000; // 09:30:30
  await world.app.syncer.checkReminders();
  // Stopped from 09:31 to 09:51: the 15-minute reminder (09:45) is too old.
  world.clock.now = NOW + 105 * MINUTE + REMINDER_GRACE_MS + MINUTE;
  await world.app.syncer.checkReminders();
  assert.deepEqual(
    world.sceneEvents(TRIGGERS.BOOKING_STARTING_SOON).map((event) => event.data.minutes),
    ['120', '60', '30'],
  );
  // A pending booking is not reminded.
  world.clock.now = Date.parse('2026-10-13T11:00:00Z');
  await world.app.syncer.checkReminders();
  assert.equal(world.sceneEvents(TRIGGERS.BOOKING_STARTING_SOON).length, 3);
});

test('the reminders already sent survive a restart', async () => {
  const store = createMemoryStore();
  await createWorld({ storeObject: store });
  const restarted = await createWorld({ storeObject: store, now: NOW + MINUTE });
  assert.deepEqual(restarted.sceneEvents(TRIGGERS.BOOKING_STARTING_SOON), []);
});

/** Capture what the SDK logger writes, at `level`, until `stop()`. */
function captureLogs(t, level = 'info') {
  const lines = [];
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  for (const stream of [process.stdout, process.stderr]) {
    t.mock.method(stream, 'write', (chunk) => {
      lines.push(...String(chunk).split('\n').filter(Boolean));
      return true;
    });
  }
  return {
    lines,
    stop() {
      t.mock.restoreAll();
      if (previous === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = previous;
      }
    },
  };
}

test('a wrong key: one warning, a status message object, then recovery', async (t) => {
  const logs = captureLogs(t);
  let world;
  try {
    world = await createWorld({ accounts: [account('alex', { api_key: 'cal_live_wrong' })] });
    await world.sync();
    await world.sync();
  } finally {
    logs.stop();
  }
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.deepEqual(Object.keys(world.fake.connectionStatus.message), ['en', 'fr', 'de', 'es']);
  assert.equal(world.fake.publishedCalendarEvents.length, 0);
  const warnings = logs.lines.filter((line) => line.includes('[WARN]'));
  assert.equal(warnings.length, 1, logs.lines.join('\n'));
  assert.match(warnings[0], /invalid_key \(401\)/);
  assert.doesNotMatch(logs.lines.join('\n'), /cal_live/);

  world.fake.calendarAccounts[0].config.api_key = world.calcom.apiKey;
  await world.sync();
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.equal(world.eventsOf(ALEX).length, 3);
});

test('a calendar switched off is neither read nor written', async () => {
  const world = await createWorld({ calendars: [calendar('alex', { sync: false })] });
  assert.equal(world.calcom.requests.length, 0);
  assert.equal(world.fake.publishedCalendarEvents.length, 0);
});

test('a user who disables the integration is forgotten', async () => {
  const world = await createWorld();
  world.fake.calendarAccounts.length = 0;
  await world.fake.calendarAccountUpdated('alex');
  await world.app.idle();
  assert.equal(world.syncer.accounts.size, 0);
  assert.equal(world.store.get('alex'), undefined);
});

test('a normal cycle writes nothing at the info level', async (t) => {
  const world = await createWorld();
  const logs = captureLogs(t);
  try {
    world.clock.now += 5 * MINUTE;
    await world.sync();
    world.clock.now += 5 * MINUTE;
    await world.sync();
    await world.app.syncer.checkReminders();
  } finally {
    logs.stop();
  }
  assert.deepEqual(logs.lines, []);
});

test('the configuration language renames the events', async () => {
  const world = await createWorld({ config: { language: 'en' } });
  assert.equal(
    world.eventsOf(ALEX)[1].name,
    'To confirm · Visit between Alex Host and Paul Martin',
  );
  await world.fake.configUpdated({ language: 'de' });
  await world.app.idle();
  assert.equal(
    world.eventsOf(ALEX)[1].name,
    'Zu bestätigen · Visit between Alex Host and Paul Martin',
  );
});

test('the handlers start without any account', async () => {
  const gladys = createFakeGladys();
  const app = registerHandlers(gladys, { timers: false, store: createMemoryStore() });
  await gladys.connect();
  await app.idle();
  assert.equal(gladys.fake.connectionStatus.connected, true);
});

test('a booking entering the horizon is not announced as new', async () => {
  const world = await createWorld({ config: { horizon_days: '30' } });
  world.calcom.bookings.push(
    rawBooking({
      uid: 'farAway000000000000000',
      start: new Date(NOW + 31 * 86_400_000).toISOString(),
      end: new Date(NOW + 31 * 86_400_000 + 30 * MINUTE).toISOString(),
    }),
  );
  await world.sync();
  world.clock.now = NOW + 2 * 86_400_000;
  await world.sync();
  assert.deepEqual(world.sceneEvents(TRIGGERS.BOOKING_CREATED), []);
  assert.ok(
    world.eventsOf(ALEX).some((event) => event.external_id.endsWith('farAway000000000000000')),
  );
  // A real new booking, inside the previous window, still is.
  world.calcom.bookings.push(
    rawBooking({
      uid: 'reallyNew0000000000000',
      start: new Date(NOW + 5 * 86_400_000).toISOString(),
      end: new Date(NOW + 5 * 86_400_000 + 30 * MINUTE).toISOString(),
    }),
  );
  await world.sync();
  assert.equal(world.sceneEvents(TRIGGERS.BOOKING_CREATED).length, 1);
});

test('a recreated calendar gets its events again, and a reconnection republishes', async () => {
  const world = await createWorld();
  world.fake.calendars.length = 0;
  world.fake.calendarEvents.length = 0;
  await world.sync();
  assert.equal(world.eventsOf(ALEX).length, 3);
  const before = world.fake.publishedCalendarEvents.length;
  world.app.syncer.republishAll();
  await world.sync();
  assert.equal(world.fake.publishedCalendarEvents.length, before + 1);
});

test('500 events at most, never one starting at the end of the window', async () => {
  const start = NOW + 86_400_000;
  const bookings = Array.from({ length: 502 }, (_, index) =>
    rawBooking({
      uid: `many${index}`,
      start: new Date(start + Math.min(index, 499) * MINUTE).toISOString(),
      end: new Date(start + Math.min(index, 499) * MINUTE + MINUTE).toISOString(),
    }),
  );
  const world = await createWorld({ bookings });
  const [batch] = world.fake.publishedCalendarEvents;
  const to = Date.parse(batch.window.to);
  assert.equal(batch.events.length, 499);
  assert.ok(batch.events.every((event) => Date.parse(event.start) < to));
});
