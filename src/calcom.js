// -----------------------------------------------------------------------------
// The Cal.com API v2 client: the bookings of the account the API key belongs
// to, in a time window (GET /v2/bookings, `cal-api-version: 2024-08-13`).
// Cal.com allows 120 requests per minute per API key; one synchronization
// costs one request per 100 bookings.
//
// The key travels in the Authorization header only, never in a log line nor
// in an error message.
// -----------------------------------------------------------------------------

export const API_VERSION = '2024-08-13';
export const PAGE_SIZE = 100;
// 1,000 bookings in the window: far beyond a person's agenda.
export const MAX_PAGES = 10;
const TIMEOUT_MS = 30_000;

export const ERROR_CODES = {
  NO_KEY: 'no_key',
  INVALID_URL: 'invalid_url',
  INVALID_KEY: 'invalid_key',
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'not_found',
  RATE_LIMITED: 'rate_limited',
  HTTP: 'http',
  TIMEOUT: 'timeout',
  NETWORK: 'network',
  BAD_RESPONSE: 'bad_response',
};

export class CalcomError extends Error {
  /**
   * @param {string} code one of ERROR_CODES
   * @param {string|number} [detail] an HTTP status or an error name, never a secret
   */
  constructor(code, detail) {
    super(detail === undefined ? code : `${code} (${detail})`);
    this.name = 'CalcomError';
    this.code = code;
    this.detail = detail;
  }
}

/** What Cal.com writes for its own video and phone locations. */
const LOCATION_LABELS = {
  'integrations:daily': 'Cal Video',
  'integrations:google:meet': 'Google Meet',
  'integrations:zoom': 'Zoom',
  'integrations:office365_video': 'Microsoft Teams',
};

/** A booking location as people read it. */
export function readableLocation(location) {
  const text = typeof location === 'string' ? location.trim() : '';
  if (LOCATION_LABELS[text]) {
    return LOCATION_LABELS[text];
  }
  if (text.startsWith('integrations:')) {
    const name = text.slice('integrations:'.length).split(/[:_]/)[0];
    return name ? name[0].toUpperCase() + name.slice(1) : '';
  }
  return text;
}

/**
 * A booking of the API, reduced to what the integration uses: no e-mail
 * address, no phone number, no answer to the booking questions.
 * @returns {object|null} null when unusable (no uid, no valid start)
 */
export function toBooking(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.uid !== 'string' || !raw.uid) {
    return null;
  }
  const startMs = Date.parse(raw.start);
  let endMs = Date.parse(raw.end);
  if (!Number.isFinite(startMs)) {
    return null;
  }
  if (!Number.isFinite(endMs) || endMs < startMs) {
    endMs = startMs + (Number(raw.duration) > 0 ? Number(raw.duration) * 60_000 : 0);
  }
  const eventType = raw.eventType && typeof raw.eventType === 'object' ? raw.eventType : {};
  const eventTypeId = eventType.id ?? raw.eventTypeId;
  return {
    uid: raw.uid,
    title: typeof raw.title === 'string' ? raw.title.trim() : '',
    status: typeof raw.status === 'string' ? raw.status.toLowerCase() : 'accepted',
    startMs,
    endMs,
    eventTypeId: eventTypeId === undefined || eventTypeId === null ? '' : String(eventTypeId),
    eventTypeSlug: typeof eventType.slug === 'string' ? eventType.slug : '',
    location: readableLocation(raw.location),
    attendees: (Array.isArray(raw.attendees) ? raw.attendees : [])
      .map((attendee) => (typeof attendee?.name === 'string' ? attendee.name.trim() : ''))
      .filter(Boolean),
    rescheduledToUid: typeof raw.rescheduledToUid === 'string' ? raw.rescheduledToUid : '',
    rescheduledFromUid: typeof raw.rescheduledFromUid === 'string' ? raw.rescheduledFromUid : '',
  };
}

function errorForStatus(status) {
  switch (status) {
    case 401:
      return new CalcomError(ERROR_CODES.INVALID_KEY, status);
    case 403:
      return new CalcomError(ERROR_CODES.FORBIDDEN, status);
    case 404:
      return new CalcomError(ERROR_CODES.NOT_FOUND, status);
    case 429:
      return new CalcomError(ERROR_CODES.RATE_LIMITED, status);
    default:
      return new CalcomError(ERROR_CODES.HTTP, status);
  }
}

/**
 * Every booking of the account starting after `from` and ending before `to`,
 * whatever its status (cancellations are news too).
 * @param {object} options
 * @param {string|null} options.baseUrl from normalizeBaseUrl()
 * @param {string} options.apiKey
 * @param {number} options.from
 * @param {number} options.to
 * @param {typeof fetch} [options.fetchImpl]
 * @param {string} [options.userAgent]
 * @returns {Promise<object[]>} toBooking() results, sorted by start
 */
export async function fetchBookings({ baseUrl, apiKey, from, to, fetchImpl, userAgent }) {
  if (!apiKey) {
    throw new CalcomError(ERROR_CODES.NO_KEY);
  }
  if (!baseUrl) {
    throw new CalcomError(ERROR_CODES.INVALID_URL);
  }
  const doFetch = fetchImpl ?? fetch;
  const bookings = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({
      afterStart: new Date(from).toISOString(),
      beforeEnd: new Date(to).toISOString(),
      sortStart: 'asc',
      take: String(PAGE_SIZE),
      skip: String(page * PAGE_SIZE),
    });
    let response;
    try {
      response = await doFetch(`${baseUrl}/v2/bookings?${params}`, {
        headers: {
          authorization: `Bearer ${apiKey}`,
          'cal-api-version': API_VERSION,
          accept: 'application/json',
          ...(userAgent ? { 'user-agent': userAgent } : {}),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new CalcomError(ERROR_CODES.TIMEOUT);
      }
      throw new CalcomError(ERROR_CODES.NETWORK, err?.cause?.code ?? err?.name ?? 'error');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw errorForStatus(response.status);
    }
    let body;
    try {
      body = await response.json();
    } catch {
      // An HTML page: the address of the web app instead of the API.
      throw new CalcomError(ERROR_CODES.BAD_RESPONSE);
    }
    if (!body || body.status !== 'success' || !Array.isArray(body.data)) {
      throw new CalcomError(ERROR_CODES.BAD_RESPONSE);
    }
    for (const raw of body.data) {
      const booking = toBooking(raw);
      if (booking) {
        bookings.push(booking);
      }
    }
    const pagination = body.pagination;
    const more = pagination ? pagination.hasNextPage === true : body.data.length === PAGE_SIZE;
    if (!more || body.data.length === 0) {
      break;
    }
  }
  return bookings.sort((a, b) => a.startMs - b.startMs);
}
