// -----------------------------------------------------------------------------
// Scene triggers and actions (manifest `scene_triggers` / `scene_actions`).
//
// The core already offers "an event is coming" on any shared calendar, by
// title. What the integration adds, from the bookings themselves:
//
//   - `booking_created`: someone booked (or rescheduled) a slot;
//   - `booking_cancelled`: a booking still to come was cancelled or declined;
//   - `booking_starting_soon`: 15, 30, 60 or 120 minutes before an accepted
//     booking, with the guest and the place (heat the office, open the gate);
//   - action `next_booking`: the next booking, today's count and whether one
//     is in progress, for the conditions of a scene. Numbers, not booleans:
//     the core's "condition on variables" compares strictly.
//
// Like the core's calendar scenes, only SHARED calendars are involved: a
// scene is household business, a private calendar stays private.
// -----------------------------------------------------------------------------

import { ActionFailure, TEXT, allLanguages, pick } from './i18n.js';
import { formatStart, minutesUntil } from './format.js';
import { isFollowed, summary } from './bookings.js';
import { parseEventTypes } from './config.js';

export const TRIGGERS = {
  BOOKING_CREATED: 'booking_created',
  BOOKING_CANCELLED: 'booking_cancelled',
  BOOKING_STARTING_SOON: 'booking_starting_soon',
};

export const SCENE_TRIGGER_KEYS = Object.values(TRIGGERS);

const cap = (text) => String(text ?? '').slice(0, 1000);

/** The variables every booking trigger carries. */
export function bookingData(booking, { language, now, user }) {
  return {
    title: cap(booking.title || pick(TEXT, language).untitled),
    start: formatStart(booking, language),
    minutes_until: minutesUntil(booking, now),
    attendee: cap(booking.attendees.join(', ')),
    location: cap(booking.location),
    event_type: cap(booking.eventTypeSlug),
    user: cap(user),
  };
}

/** The data of a `booking_created` / `booking_cancelled` event. */
export function changeData(change, context) {
  const data = bookingData(change.booking, context);
  if (change.change === 'created') {
    data.confirmed = change.booking.status === 'accepted' ? 1 : 0;
  }
  return data;
}

/** The data of a `booking_starting_soon` event. */
export function reminderData({ booking, minutes }, context) {
  return { ...bookingData(booking, context), minutes };
}

const NO_SHARED = allLanguages((language) => pick(TEXT, language).noSharedCalendar);

export const SCENE_ACTIONS = {
  /**
   * @param {{ syncer: import('./syncer.js').Syncer, config: object, now: number }} context
   * @param {{ event_type?: string }} fields
   */
  async next_booking({ syncer, config, now }, fields) {
    if (syncer.sharedAccounts().length === 0) {
      throw new ActionFailure(NO_SHARED);
    }
    const eventTypes = parseEventTypes(fields?.event_type);
    const bookings = syncer
      .sharedBookings()
      .filter((booking) => isFollowed(booking, eventTypes) && booking.endMs > now);
    const { todayCount, inProgress, next } = summary(bookings, now);
    const base = { today_count: todayCount, in_progress: inProgress ? 1 : 0 };
    if (!next) {
      return {
        found: 0,
        title: '',
        start: '',
        minutes_until: -1,
        attendee: '',
        location: '',
        ...base,
      };
    }
    const data = bookingData(next, { language: config.language, now, user: '' });
    return {
      found: 1,
      title: data.title,
      start: data.start,
      minutes_until: data.minutes_until,
      attendee: data.attendee,
      location: data.location,
      ...base,
    };
  },
};
