// -----------------------------------------------------------------------------
// A fake Cal.com API v2, faithful to its OpenAPI description
// (docs/api-reference/v2/openapi.json of calcom/cal.com) for GET /v2/bookings:
// Bearer key, `cal-api-version` header, afterStart / beforeEnd / sortStart /
// take / skip, the `{ status, data, pagination }` envelope, and the error
// bodies the real cloud API returns (captured, test/fixtures/calcom/).
//
// `handle(url, headers)` answers like the server; `fetchImpl` wraps it for the
// unit tests; `serve()` puts it behind node:http for the tests in Docker.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/calcom/${name}`, import.meta.url), 'utf8'));

export const API_KEY = 'cal_live_0123456789abcdef0123456789abcdef';

/** The real body of a 401 answered to an unknown key. */
export const INVALID_KEY_BODY = fixture('unauthorized-invalid-key.json');

/** The bookings of the fixture file, as the API returns them. */
export const sampleBookings = () => fixture('bookings.json');

/**
 * @param {object} [options]
 * @param {object[]} [options.bookings] raw API bookings
 * @param {string} [options.apiKey]
 */
export function createFakeCalcom(options = {}) {
  const fake = {
    bookings: options.bookings ?? sampleBookings(),
    apiKey: options.apiKey ?? API_KEY,
    requests: [],
    /** A function (url) → Response | Error to force an answer, or null. */
    override: null,
  };

  fake.handle = (url, headers) => {
    const parsed = new URL(url);
    if (parsed.pathname !== '/v2/bookings') {
      return { status: 404, body: { message: `Cannot GET ${parsed.pathname}`, statusCode: 404 } };
    }
    const auth = headers.authorization ?? '';
    if (auth !== `Bearer ${fake.apiKey}`) {
      return { status: 401, body: INVALID_KEY_BODY };
    }
    if (headers['cal-api-version'] !== '2024-08-13') {
      // Without the version, the endpoint answers in an older format.
      return { status: 200, body: { status: 'success', data: { bookings: [] } } };
    }
    const query = parsed.searchParams;
    const afterStart = query.has('afterStart') ? Date.parse(query.get('afterStart')) : -Infinity;
    const beforeEnd = query.has('beforeEnd') ? Date.parse(query.get('beforeEnd')) : Infinity;
    const take = Number(query.get('take') ?? 100);
    const skip = Number(query.get('skip') ?? 0);
    const matching = fake.bookings
      .filter((b) => Date.parse(b.start) >= afterStart && Date.parse(b.end) <= beforeEnd)
      .sort((a, b) =>
        query.get('sortStart') === 'desc'
          ? Date.parse(b.start) - Date.parse(a.start)
          : Date.parse(a.start) - Date.parse(b.start),
      );
    const data = matching.slice(skip, skip + take);
    return {
      status: 200,
      body: {
        status: 'success',
        data,
        pagination: {
          totalItems: matching.length,
          remainingItems: Math.max(0, matching.length - skip - data.length),
          returnedItems: data.length,
          itemsPerPage: take,
          currentPage: Math.floor(skip / take) + 1,
          totalPages: Math.ceil(matching.length / take),
          hasNextPage: skip + data.length < matching.length,
          hasPreviousPage: skip > 0,
        },
      },
    };
  };

  fake.fetchImpl = async (url, init = {}) => {
    const headers = Object.fromEntries(
      Object.entries(init.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
    );
    fake.requests.push({ url, headers });
    const forced = fake.override?.(url);
    if (forced instanceof Error) {
      throw forced;
    }
    if (forced) {
      return forced;
    }
    const { status, body } = fake.handle(url, headers);
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  };

  /** Serve on `port` (Docker tests). Resolves the node:http server. */
  fake.serve = (port) =>
    new Promise((resolve) => {
      const server = createServer((req, res) => {
        const { status, body } = fake.handle(`http://fake${req.url}`, req.headers);
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(body));
      });
      server.listen(port, () => resolve(server));
    });

  return fake;
}

/** A raw API booking, from the first fixture, with overrides. */
export function rawBooking(overrides = {}) {
  return { ...sampleBookings()[0], ...overrides };
}
