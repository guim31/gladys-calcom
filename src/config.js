// -----------------------------------------------------------------------------
// The admin configuration (manifest `config_schema`, shared by everyone) and
// the per-user account (manifest `account_schema`, "My calendars"): what the
// code expects, whatever the core sends.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];
export const REFRESH_MINUTES = ['5', '10', '15', '30'];
export const HORIZON_DAYS = ['30', '90', '180'];

/** Mirrors the manifest defaults (test/manifest.test.js checks it). */
export const DEFAULT_CONFIG = {
  refresh_minutes: '5',
  horizon_days: '90',
  language: 'fr',
};

export const DEFAULT_BASE_URL = 'https://api.cal.com';

const pickOption = (value, options, fallback) => {
  const text = value === undefined || value === null ? '' : String(value);
  return options.includes(text) ? text : fallback;
};

/** @param {object} [raw] what `getConfig()` resolved */
export function normalizeConfig(raw = {}) {
  const config = raw && typeof raw === 'object' ? raw : {};
  return {
    refresh_minutes: pickOption(
      config.refresh_minutes,
      REFRESH_MINUTES,
      DEFAULT_CONFIG.refresh_minutes,
    ),
    horizon_days: pickOption(config.horizon_days, HORIZON_DAYS, DEFAULT_CONFIG.horizon_days),
    language: pickOption(config.language, LANGUAGES, DEFAULT_CONFIG.language),
  };
}

export const refreshMs = (config) => Number(config.refresh_minutes) * 60_000;

/**
 * The API root of a Cal.com instance, without the `/v2` the API paths add:
 * `https://api.cal.com`, `https://cal.example/api` behind a reverse proxy…
 * Returns null when the address is not http(s).
 * @param {string} [value]
 */
export function normalizeBaseUrl(value) {
  const text = String(value ?? '').trim() || DEFAULT_BASE_URL;
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return null;
  }
  // Pasted from the documentation: the version and the endpoint go away.
  const path = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/v2(\/.*)?$/, '')
    .replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

/**
 * The event types a user follows: slugs or numeric ids, separated by commas,
 * semicolons or spaces. Empty: all of them.
 * @param {string} [value]
 * @returns {string[]} lowercase
 */
export function parseEventTypes(value) {
  return [
    ...new Set(
      String(value ?? '')
        .split(/[\s,;]+/)
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

/**
 * One user's account values.
 * @param {object} [raw] `config` of a calendar account
 */
export function parseAccount(raw = {}) {
  const config = raw && typeof raw === 'object' ? raw : {};
  return {
    apiKey: String(config.api_key ?? '').trim(),
    baseUrl: normalizeBaseUrl(config.base_url),
    eventTypes: parseEventTypes(config.event_types),
  };
}
