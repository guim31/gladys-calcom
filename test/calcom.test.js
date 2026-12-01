// -----------------------------------------------------------------------------
// The Cal.com API v2 client, against the fake Cal.com (test/helpers/).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  API_VERSION,
  CalcomError,
  ERROR_CODES,
  PAGE_SIZE,
  fetchBookings,
  readableLocation,
  toBooking,
} from '../src/calcom.js';
import { normalizeBaseUrl, parseAccount, parseEventTypes } from '../src/config.js';
import { API_KEY, createFakeCalcom, rawBooking, sampleBookings } from './helpers/fake-calcom.js';

const FROM = Date.parse('2026-10-11T00:00:00Z');
const TO = Date.parse('2027-01-01T00:00:00Z');

const read = (fake, overrides = {}) =>
  fetchBookings({
    baseUrl: 'https://api.cal.com',
    apiKey: API_KEY,
    from: FROM,
    to: TO,
    fetchImpl: fake.fetchImpl,
    ...overrides,
  });

test('reads the bookings with the key, the API version and the window', async () => {
  const fake = createFakeCalcom();
  const bookings = await read(fake, { userAgent: 'gladys-calcom/test' });
  assert.equal(bookings.length, 5);
  assert.equal(fake.requests.length, 1);
  const { url, headers } = fake.requests[0];
  assert.equal(headers.authorization, `Bearer ${API_KEY}`);
  assert.equal(headers['cal-api-version'], API_VERSION);
  assert.equal(headers['user-agent'], 'gladys-calcom/test');
  const query = new URL(url).searchParams;
  assert.equal(new URL(url).pathname, '/v2/bookings');
  assert.equal(query.get('afterStart'), '2026-10-11T00:00:00.000Z');
  assert.equal(query.get('beforeEnd'), '2027-01-01T00:00:00.000Z');
  assert.equal(query.get('take'), String(PAGE_SIZE));
});

test('keeps the title, the guest names and the place, never an e-mail nor an answer', async () => {
  const [first, second] = await read(createFakeCalcom());
  assert.deepEqual(first, {
    uid: '4mDZkyJpYQs6Gx1VbS2nHa',
    title: '30 Min Meeting between Alex Host and Jane Doe',
    status: 'accepted',
    startMs: Date.parse('2026-10-12T08:00:00Z'),
    endMs: Date.parse('2026-10-12T08:30:00Z'),
    eventTypeId: '50',
    eventTypeSlug: '30min',
    location: 'Cal Video',
    attendees: ['Jane Doe'],
    rescheduledToUid: '',
    rescheduledFromUid: '',
  });
  assert.deepEqual(second.attendees, ['Paul Martin', 'Marie Martin']);
  assert.doesNotMatch(JSON.stringify([first, second]), /@|\+33|Door code|Bring the plans/);
});

test('follows the pages until the last one', async () => {
  const bookings = Array.from({ length: 230 }, (_, index) =>
    rawBooking({
      uid: `uid${index}`,
      start: new Date(FROM + (index + 1) * 3_600_000).toISOString(),
      end: new Date(FROM + (index + 1) * 3_600_000 + 1_800_000).toISOString(),
    }),
  );
  const fake = createFakeCalcom({ bookings });
  const read230 = await read(fake);
  assert.equal(read230.length, 230);
  assert.equal(fake.requests.length, 3);
  assert.deepEqual(
    fake.requests.map(({ url }) => new URL(url).searchParams.get('skip')),
    ['0', '100', '200'],
  );
  assert.ok(read230.every((booking, i) => i === 0 || booking.startMs >= read230[i - 1].startMs));
});

test('a wrong key, a wrong address, a limit and a cut connection are told apart', async () => {
  const fake = createFakeCalcom();
  const codeOf = (promise) =>
    promise.then(
      () => 'resolved',
      (err) => {
        assert.ok(err instanceof CalcomError);
        // Never the key in a message.
        assert.doesNotMatch(err.message, /cal_live/);
        return err.code;
      },
    );
  assert.equal(await codeOf(read(fake, { apiKey: 'cal_live_wrong' })), ERROR_CODES.INVALID_KEY);
  assert.equal(await codeOf(read(fake, { apiKey: '' })), ERROR_CODES.NO_KEY);
  assert.equal(await codeOf(read(fake, { baseUrl: null })), ERROR_CODES.INVALID_URL);
  assert.equal(
    await codeOf(read(fake, { baseUrl: 'https://api.cal.com/api' })),
    ERROR_CODES.NOT_FOUND,
  );

  fake.override = () => new Response('<html>Cal.com</html>', { status: 200 });
  assert.equal(await codeOf(read(fake)), ERROR_CODES.BAD_RESPONSE);
  fake.override = () => new Response('{}', { status: 429 });
  assert.equal(await codeOf(read(fake)), ERROR_CODES.RATE_LIMITED);
  fake.override = () => new Response('{}', { status: 503 });
  const http = await read(fake).catch((err) => err);
  assert.equal(http.code, ERROR_CODES.HTTP);
  assert.equal(http.detail, 503);
  fake.override = () =>
    Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  const network = await read(fake).catch((err) => err);
  assert.equal(network.code, ERROR_CODES.NETWORK);
  assert.equal(network.detail, 'ECONNREFUSED');
  fake.override = () => new DOMException('timeout', 'TimeoutError');
  assert.equal(await codeOf(read(fake)), ERROR_CODES.TIMEOUT);
});

test('unusable bookings are skipped, a missing end follows the duration', () => {
  assert.equal(toBooking({ title: 'no uid' }), null);
  assert.equal(toBooking(rawBooking({ start: 'soon' })), null);
  const booking = toBooking(rawBooking({ end: undefined, duration: 45, attendees: undefined }));
  assert.equal(booking.endMs - booking.startMs, 45 * 60_000);
  assert.deepEqual(booking.attendees, []);
  assert.equal(toBooking(sampleBookings()[3]).rescheduledToUid, 'nEwSlOt00000000000000B');
});

test('Cal.com locations read like people say them', () => {
  assert.equal(readableLocation('integrations:daily'), 'Cal Video');
  assert.equal(readableLocation('integrations:google:meet'), 'Google Meet');
  assert.equal(readableLocation('integrations:whereby_video'), 'Whereby');
  assert.equal(readableLocation('  Office, 1st floor '), 'Office, 1st floor');
  assert.equal(readableLocation(undefined), '');
});

test('the account values are normalized', () => {
  assert.equal(normalizeBaseUrl(''), 'https://api.cal.com');
  assert.equal(normalizeBaseUrl('https://api.cal.com/v2/'), 'https://api.cal.com');
  assert.equal(
    normalizeBaseUrl('cal-api.example:8080/v2/bookings'),
    'https://cal-api.example:8080',
  );
  assert.equal(normalizeBaseUrl('http://192.0.2.10/api/'), 'http://192.0.2.10/api');
  assert.equal(normalizeBaseUrl('ftp://example'), null);
  assert.equal(normalizeBaseUrl('https://user:pw@example'), null);
  assert.deepEqual(parseEventTypes(' 30min, Visit;; 51 visit'), ['30min', 'visit', '51']);
  assert.deepEqual(parseAccount({ api_key: ' k ', event_types: '' }), {
    apiKey: 'k',
    baseUrl: 'https://api.cal.com',
    eventTypes: [],
  });
});
