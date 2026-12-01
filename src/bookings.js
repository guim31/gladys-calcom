// -----------------------------------------------------------------------------
// What the bookings mean for Gladys, without any I/O: which ones count, the
// calendar events they become, what changed since the last synchronization
// (new booking, cancellation) and which reminders are due.
// -----------------------------------------------------------------------------

import { TEXT, pick } from './i18n.js';
import { localDate } from './time.js';

export const ACTIVE_STATUSES = ['accepted', 'pending'];
const CANCELLED_STATUSES = ['cancelled', 'rejected'];
// The "starting soon" reminders, in minutes (manifest trigger field options).
export const REMINDER_MINUTES = ['15', '30', '60', '120'];
// A reminder missed by more than this (container stopped) is not sent late.
export const REMINDER_GRACE_MS = 5 * 60_000;
// More changes than this at once is not news: an account switched, a restore.
export const MAX_CHANGES_AT_ONCE = 20;

export const isActive = (booking) => ACTIVE_STATUSES.includes(booking.status);

/** Whether a booking is of a followed event type (none listed: all). */
export function isFollowed(booking, eventTypes) {
  if (!eventTypes || eventTypes.length === 0) {
    return true;
  }
  return (
    eventTypes.includes(booking.eventTypeSlug.toLowerCase()) ||
    (booking.eventTypeId !== '' && eventTypes.includes(booking.eventTypeId))
  );
}

export const truncate = (text, max) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/** The event name: the booking title, marked when still to confirm. */
export function eventName(booking, language) {
  const text = pick(TEXT, language);
  const title = booking.title || text.untitled;
  return truncate(booking.status === 'pending' ? `${text.pending} · ${title}` : title, 255);
}

/** Attendee names only: no e-mail, no phone, no booking answers. */
export function guestsLine(booking, language) {
  if (booking.attendees.length === 0) {
    return '';
  }
  return truncate(`${pick(TEXT, language).guests} ${booking.attendees.join(', ')}`, 2000);
}

/**
 * The Gladys calendar event of a booking.
 * @param {object} booking from toBooking()
 * @param {(suffix: string) => string} eventId user-scoped external id builder
 * @param {string} language
 */
export function toGladysEvent(booking, eventId, language) {
  const event = {
    external_id: eventId(booking.uid),
    name: eventName(booking, language),
    start: new Date(booking.startMs).toISOString(),
    end: new Date(booking.endMs).toISOString(),
  };
  if (booking.location) {
    event.location = truncate(booking.location, 500);
  }
  const guests = guestsLine(booking, language);
  if (guests) {
    event.description = guests;
  }
  return event;
}

/** What is remembered of a synchronization: the status of every booking uid. */
export function snapshotOf(bookings) {
  return Object.fromEntries(bookings.map((booking) => [booking.uid, booking.status]));
}

/**
 * New bookings and cancellations since `previous` (a snapshotOf()), for the
 * bookings still to come. A rescheduling cancels the old booking and creates
 * a new one: only the new one is announced, as a new booking. A booking
 * unknown because it was beyond the previous window (`previousTo`: it just
 * entered the horizon, or the horizon grew) is not news.
 * @returns {{ change: 'created'|'cancelled', booking: object }[]}
 */
export function diffBookings(previous, bookings, now, previousTo = Infinity) {
  const changes = [];
  for (const booking of bookings) {
    if (booking.endMs <= now) {
      continue;
    }
    const before = previous[booking.uid];
    if (before === undefined && isActive(booking) && booking.startMs < previousTo) {
      changes.push({ change: 'created', booking });
    } else if (
      ACTIVE_STATUSES.includes(before) &&
      CANCELLED_STATUSES.includes(booking.status) &&
      !booking.rescheduledToUid &&
      booking.startMs > now
    ) {
      changes.push({ change: 'cancelled', booking });
    }
  }
  return changes;
}

/**
 * The reminders due now: an accepted booking whose start minus N minutes has
 * passed, by less than the grace delay, and not sent yet.
 * @param {object[]} bookings
 * @param {Set<string>} sent `<uid>:<minutes>` already sent
 * @param {number} now
 * @returns {{ booking: object, minutes: string }[]}
 */
export function dueReminders(bookings, sent, now) {
  const due = [];
  for (const booking of bookings) {
    if (booking.status !== 'accepted' || booking.startMs <= now) {
      continue;
    }
    for (const minutes of REMINDER_MINUTES) {
      const at = booking.startMs - Number(minutes) * 60_000;
      if (now >= at && now - at < REMINDER_GRACE_MS && !sent.has(`${booking.uid}:${minutes}`)) {
        due.push({ booking, minutes });
      }
    }
  }
  return due;
}

/**
 * Today's figures: the number of bookings of the day (local), the booking in
 * progress and the next one.
 */
export function summary(bookings, now) {
  const today = localDate(new Date(now));
  const active = bookings.filter(isActive);
  return {
    todayCount: active.filter((booking) => localDate(new Date(booking.startMs)) === today).length,
    inProgress: active.find((booking) => booking.startMs <= now && booking.endMs > now) ?? null,
    next: active.find((booking) => booking.startMs > now) ?? null,
  };
}
