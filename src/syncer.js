// -----------------------------------------------------------------------------
// The synchronization: for every user who enabled the integration ("My
// calendars"), read their Cal.com bookings, mirror them into ONE Gladys
// calendar of theirs ("Cal.com"), and tell the scenes what changed.
//
//   - one request per 100 bookings and per user at each refresh: Cal.com
//     allows 120 per minute and per key;
//   - nothing is written when nothing changed: the core allows 30 calendar
//     writes per minute for the whole integration (src/limiter.js);
//   - a calendar the user switched off (`sync: false`) is not read at all:
//     the core emptied it and refuses its events;
//   - only SHARED calendars reach the scenes and the dashboard (the core's
//     own rule for its calendar triggers): the household chose to see them;
//   - the status of every booking is remembered in /data, so that a restart
//     neither misses a cancellation nor announces old bookings as new.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { GladysApiError, createLogger } from '@gladysassistant/integration-sdk';
import { parseAccount } from './config.js';
import { CalcomError, ERROR_CODES, MAX_PAGES, PAGE_SIZE, fetchBookings } from './calcom.js';
import {
  MAX_CHANGES_AT_ONCE,
  diffBookings,
  dueReminders,
  isActive,
  isFollowed,
  snapshotOf,
  toGladysEvent,
} from './bookings.js';
import { REPORT_TEXT, allLanguages, errorText, pick } from './i18n.js';
import { ProblemLog } from './problems.js';

const logger = createLogger({ name: 'sync' });

export const CALENDAR_NAME = 'Cal.com';
export const CALENDAR_COLOR = '#292929';
// Bookings already started are kept this long in the window (in progress).
export const PAST_MS = 24 * 3_600_000;
// The prune window always reaches the largest horizon offered, so that
// shortening the horizon removes the events beyond it.
const PRUNE_MS = 180 * 86_400_000;
// The core takes 500 events per request.
const MAX_EVENTS = 500;

const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

export class Syncer {
  /**
   * @param {object} options
   * @param {import('@gladysassistant/integration-sdk').GladysIntegration} options.gladys
   * @param {ReturnType<import('./store.js').createStore>} options.store
   * @param {ReturnType<import('./limiter.js').createLimiter>} options.limiter
   * @param {() => object} options.getConfig the normalized admin config
   * @param {typeof fetch} [options.fetchImpl]
   * @param {() => number} [options.now]
   * @param {string} [options.userAgent]
   * @param {(ms: number) => Promise<void>} [options.sleep]
   * @param {(state: object, changes: object[]) => Promise<void>} [options.onChanges]
   * @param {(state: object, reminders: object[]) => Promise<void>} [options.onReminders]
   */
  constructor(options) {
    this.gladys = options.gladys;
    this.store = options.store;
    this.limiter = options.limiter;
    this.getConfig = options.getConfig;
    this.fetchImpl = options.fetchImpl;
    this.now = options.now ?? Date.now;
    this.userAgent = options.userAgent;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.onChanges = options.onChanges ?? (async () => {});
    this.onReminders = options.onReminders ?? (async () => {});
    /** @type {Map<string, object>} account states by user selector */
    this.accounts = new Map();
    this.ready = false;
    this.running = Promise.resolve();
    // Failures repeated at every refresh: one line when they start.
    this.problems = new ProblemLog(logger);
    this.rateLimited = false;
  }

  /** Run `fn` after the synchronization in progress: one at a time. */
  exclusive(fn) {
    const run = this.running.then(() => {
      this.rateLimited = false;
      return fn();
    });
    this.running = run.catch(() => {});
    return run;
  }

  /** Every enabled user. */
  syncAll() {
    return this.exclusive(async () => {
      const accounts = await this.gladys.getCalendarAccounts();
      const calendars = await this.gladys.getCalendars();
      const enabled = new Set(accounts.map((account) => account.user.selector));
      for (const user of [...this.accounts.keys()]) {
        if (!enabled.has(user)) {
          this.forget(user);
        }
      }
      for (const account of accounts) {
        const own = calendars.filter((calendar) => calendar.user === account.user.selector);
        await this.syncAccount(account, own);
      }
      this.ready = true;
      await this.checkReminders({ save: false });
      await this.store.save();
      await this.publishStatus();
      return this.report(accounts.length);
    });
  }

  /** One user, after they enabled, disabled or changed their account. */
  syncUser(selector) {
    return this.exclusive(async () => {
      const accounts = await this.gladys.getCalendarAccounts();
      const account = accounts.find((candidate) => candidate.user.selector === selector);
      if (!account) {
        // Disabled: the core already destroyed their calendar.
        this.forget(selector);
      } else {
        await this.syncAccount(account, await this.gladys.getCalendars(selector));
      }
      await this.store.save();
      await this.publishStatus();
    });
  }

  /** After a reconnection: toggles may have been missed, publish everything again. */
  republishAll() {
    for (const state of this.accounts.values()) {
      state.publishedHash = null;
    }
  }

  forget(user) {
    this.accounts.delete(user);
    this.store.set(user, undefined);
  }

  /** The state of one account, created or refreshed. */
  stateFor(account, parsed) {
    const user = account.user.selector;
    // Tells accounts apart without keeping anything derived from the whole key.
    const sig = digest(`${parsed.baseUrl}\n${parsed.apiKey.slice(-4)}`);
    let state = this.accounts.get(user);
    if (!state) {
      const saved = this.store.get(user) ?? {};
      state = {
        user,
        calendarId: this.gladys.externalId(`${user}:bookings`),
        sig: saved.sig ?? null,
        snapshot: saved.snapshot && typeof saved.snapshot === 'object' ? saved.snapshot : null,
        snapshotTo: Number.isFinite(saved.snapshotTo) ? saved.snapshotTo : null,
        sent: new Set(Array.isArray(saved.sent) ? saved.sent : []),
        bookings: [],
        lastError: null,
        publishedHash: null,
        exists: false,
        sync: true,
        shared: false,
      };
      this.accounts.set(user, state);
    }
    if (state.sig !== sig) {
      // Another account (key or address changed): its bookings are not news.
      state.sig = sig;
      state.snapshot = null;
      state.snapshotTo = null;
      state.sent = new Set();
      state.bookings = [];
      state.publishedHash = null;
    }
    state.parsed = parsed;
    state.userName = account.user.first_name || user;
    return state;
  }

  /**
   * @param {{ user: { selector: string, first_name?: string }, config: object }} account
   * @param {object[]} calendars the user's calendars of this integration (GET /calendar)
   */
  async syncAccount(account, calendars) {
    const state = this.stateFor(account, parseAccount(account.config ?? {}));
    const calendar = calendars.find((candidate) => candidate.external_id === state.calendarId);
    state.exists = Boolean(calendar);
    state.sync = calendar ? calendar.sync !== false : true;
    state.shared = calendar ? calendar.shared === true : false;
    if (!state.sync) {
      state.bookings = [];
      state.lastError = null;
      state.publishedHash = null;
      return;
    }

    const now = this.now();
    const from = now - PAST_MS;
    const to = now + Number(this.getConfig().horizon_days) * 86_400_000;
    let bookings;
    try {
      bookings = await fetchBookings({
        baseUrl: state.parsed.baseUrl,
        apiKey: state.parsed.apiKey,
        from,
        to,
        fetchImpl: this.fetchImpl,
        userAgent: this.userAgent,
      });
    } catch (err) {
      this.failed(state, err);
      return;
    }
    this.succeeded(state);
    state.bookings = bookings;
    logger.debug(`${bookings.length} booking(s) read for ${state.user}`);
    if (bookings.length >= PAGE_SIZE * MAX_PAGES) {
      this.problems.fail(
        `cap:${state.user}`,
        `${state.user}: more than ${bookings.length} bookings in the window, the next ones are left out`,
      );
    } else {
      this.problems.recover(`cap:${state.user}`);
    }

    if (state.snapshot && state.shared) {
      const changes = diffBookings(
        state.snapshot,
        bookings,
        now,
        state.snapshotTo ?? Infinity,
      ).filter((change) => isFollowed(change.booking, state.parsed.eventTypes));
      if (changes.length > MAX_CHANGES_AT_ONCE) {
        logger.info(
          `${changes.length} booking changes at once for ${state.user}: no scene fired (restored or switched account)`,
        );
      } else if (changes.length > 0) {
        await this.onChanges(state, changes).catch((err) =>
          logger.warn(`Could not fire the booking triggers: ${describe(err)}`),
        );
      }
    }
    state.snapshot = snapshotOf(bookings);
    state.snapshotTo = to;
    const known = new Set(bookings.map((booking) => booking.uid));
    state.sent = new Set(
      [...state.sent].filter((key) => known.has(key.slice(0, key.lastIndexOf(':')))),
    );
    this.persist(state);

    if (!calendar) {
      // A new (or recreated) calendar is empty: everything goes again.
      state.publishedHash = null;
      try {
        await this.write(() =>
          this.gladys.publishCalendars(state.user, [
            { external_id: state.calendarId, name: CALENDAR_NAME, color: CALENDAR_COLOR },
          ]),
        );
      } catch (err) {
        this.problems.fail(
          `publish:${state.user}`,
          `Could not create the calendar of ${state.user}: ${describe(err)}`,
          'error',
        );
        return;
      }
      logger.info(`Calendar created for ${state.user}`);
      calendars.push({
        external_id: state.calendarId,
        name: CALENDAR_NAME,
        user: state.user,
        sync: true,
        shared: false,
      });
      state.exists = true;
    }
    await this.publishEvents(state, { from, to });
  }

  /** The bookings of an account that become calendar events. */
  calendarBookings(state) {
    return state.bookings.filter(
      (booking) => isActive(booking) && isFollowed(booking, state.parsed.eventTypes),
    );
  }

  /** Replace the events of the window, when they changed. */
  async publishEvents(state, { from, to }) {
    const language = this.getConfig().language;
    const eventId = (uid) => this.gladys.externalId(`${state.user}:booking:${uid}`);
    let kept = this.calendarBookings(state);
    let windowEnd = Math.max(to, from + PRUNE_MS);
    if (kept.length > MAX_EVENTS) {
      // Sorted by start: the window stops at the first booking left out.
      // Bookings starting with the first one left out go too: the core
      // refuses an event that does not start before the end of the window.
      windowEnd = kept[MAX_EVENTS].startMs;
      kept = kept.slice(0, MAX_EVENTS).filter((booking) => booking.startMs < windowEnd);
      logger.debug(`${state.user}: only the first ${kept.length} bookings go to the calendar`);
    }
    const events = kept.map((booking) => toGladysEvent(booking, eventId, language));
    const hash = digest(JSON.stringify(events));
    if (hash === state.publishedHash) {
      return;
    }
    try {
      await this.write(() =>
        this.gladys.publishCalendarEvents(state.calendarId, events, {
          from: new Date(from).toISOString(),
          to: new Date(windowEnd).toISOString(),
        }),
      );
    } catch (err) {
      if (err instanceof GladysApiError && err.status === 403) {
        // Switched off by the user while we were reading.
        state.sync = false;
        return;
      }
      this.problems.fail(
        `publish:${state.user}`,
        `Could not publish the bookings of ${state.user}: ${describe(err)}`,
        'error',
      );
      return;
    }
    state.publishedHash = hash;
    logger.debug(`Published ${events.length} booking(s) of ${state.user}`);
    this.problems.recover(`publish:${state.user}`, `Bookings of ${state.user} published again`);
  }

  succeeded(state) {
    state.lastError = null;
    this.problems.recover(`read:${state.user}`, `Cal.com account of ${state.user} reachable again`);
  }

  failed(state, err) {
    state.lastError =
      err instanceof CalcomError ? err : new CalcomError(ERROR_CODES.NETWORK, err?.name);
    this.problems.fail(
      `read:${state.user}`,
      `Could not read the Cal.com bookings of ${state.user}: ${state.lastError.message}`,
    );
  }

  persist(state) {
    this.store.set(state.user, {
      sig: state.sig,
      snapshot: state.snapshot,
      snapshotTo: state.snapshotTo,
      sent: [...state.sent],
    });
  }

  /**
   * Fire the "starting soon" reminders that are due. Runs every minute and
   * after every synchronization; reads nothing from Cal.com.
   */
  async checkReminders({ save = true } = {}) {
    const now = this.now();
    let fired = false;
    for (const state of this.sharedAccounts()) {
      const due = dueReminders(this.calendarBookings(state), state.sent, now);
      if (due.length === 0) {
        continue;
      }
      for (const { booking, minutes } of due) {
        state.sent.add(`${booking.uid}:${minutes}`);
      }
      this.persist(state);
      fired = true;
      await this.onReminders(state, due).catch((err) =>
        logger.warn(`Could not fire the reminder triggers: ${describe(err)}`),
      );
    }
    if (fired && save) {
      await this.store.save();
    }
  }

  /** A calendar write, through the rate limiter, retried once after a 429. */
  async write(fn) {
    try {
      return await this.limiter.schedule(fn);
    } catch (err) {
      if (err instanceof GladysApiError && err.status === 429) {
        logger[this.rateLimited ? 'debug' : 'warn'](
          'Calendar write rate limit reached, waiting a minute',
        );
        this.rateLimited = true;
        await this.sleep(60_000);
        return this.limiter.schedule(fn);
      }
      throw err;
    }
  }

  /** The accounts that currently fail. */
  failing() {
    return [...this.accounts.values()].filter((state) => state.lastError);
  }

  /** Accounts whose calendar is shared with the household and synchronized. */
  sharedAccounts() {
    return [...this.accounts.values()].filter((state) => state.shared && state.sync);
  }

  /** Active, followed bookings of the shared accounts, by start. */
  sharedBookings() {
    return this.sharedAccounts()
      .flatMap((state) => this.calendarBookings(state))
      .sort((a, b) => a.startMs - b.startMs);
  }

  /** Connection status of the Configuration screen. */
  async publishStatus() {
    const failing = this.failing();
    const total = this.accounts.size;
    try {
      if (failing.length === 0) {
        await this.gladys.setConnectionStatus(true);
      } else {
        await this.gladys.setConnectionStatus(
          failing.length < total,
          allLanguages((language) => pick(REPORT_TEXT, language).statusFailing(failing.length)),
        );
      }
      this.problems.recover('status');
    } catch (err) {
      this.problems.fail('status', `Could not update the connection status: ${describe(err)}`);
    }
  }

  /**
   * What the "Sync now" actions show, in every language.
   * @returns {{ ok: boolean, text: Record<string, string> }}
   */
  report(accountCount) {
    const failing = this.failing();
    const total = this.accounts.size;
    return {
      ok: accountCount > 0 && failing.length === 0,
      text: allLanguages((language) => {
        const text = pick(REPORT_TEXT, language);
        if (accountCount === 0) {
          return text.noAccount;
        }
        const lines = [text.synced(total - failing.length, total)];
        for (const state of failing) {
          lines.push(text.failed(state.userName, errorText(state.lastError, language)));
        }
        return lines.join('\n');
      }),
    };
  }
}

/** An error, in a log line, without anything secret. */
export function describe(err) {
  if (err instanceof GladysApiError) {
    return `HTTP ${err.status} ${err.code ?? ''} ${err.message ?? ''}`.trim();
  }
  return err?.message || err?.name || 'error';
}
