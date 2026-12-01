// -----------------------------------------------------------------------------
// Dashboard widget "Cal.com bookings": today's count, whether a booking is in
// progress, and the coming bookings of the SHARED Cal.com calendars (a
// dashboard is seen by the whole household). Guest names and places stay
// behind a tap.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { ActionFailure, TEXT, pick } from './i18n.js';
import { formatWhen } from './format.js';
import { guestsLine, summary, truncate } from './bookings.js';

export const BOOKINGS_WIDGET = 'upcoming_bookings';
export const WIDGET_ACTIONS = { SYNC: 'sync' };
export const WIDGET_DAYS = ['1', '7', '14', '30'];
const MAX_ITEMS = 8;
// Past this delay, the "Sync now" button answers before the end of the sync.
const ACTION_WAIT_MS = 25_000;

/** Texts of the widget that depend on a number of days. */
export const WIDGET_TEXT = {
  en: {
    empty: (days) => (days === 1 ? 'No booking today.' : `No booking in the next ${days} days.`),
    started: 'Synchronization started.',
  },
  fr: {
    empty: (days) =>
      days === 1 ? "Aucune réservation aujourd'hui." : `Aucune réservation dans les ${days} jours.`,
    started: 'Synchronisation lancée.',
  },
  de: {
    empty: (days) =>
      days === 1 ? 'Heute keine Buchung.' : `Keine Buchung in den nächsten ${days} Tagen.`,
    started: 'Synchronisierung gestartet.',
  },
  es: {
    empty: (days) =>
      days === 1 ? 'Ninguna reserva hoy.' : `Ninguna reserva en los próximos ${days} días.`,
    started: 'Sincronización iniciada.',
  },
};

/**
 * The widget content.
 * @param {import('./syncer.js').Syncer} syncer
 * @param {{ settings?: object, language?: string, now: number }} request
 */
export function bookingsContent(syncer, { settings = {}, language = 'en', now }) {
  const text = pick(TEXT, language);
  if (!syncer.ready) {
    return {
      ttl_seconds: 30,
      components: [{ type: 'text', variant: 'caption', text: text.loading }],
    };
  }
  const accounts = syncer.sharedAccounts();
  if (accounts.length === 0) {
    return {
      ttl_seconds: 300,
      components: [{ type: 'text', variant: 'body', text: text.noSharedCalendar }],
    };
  }
  const days = Number(WIDGET_DAYS.includes(String(settings.days)) ? settings.days : '7');
  // Calendar days, today included: "7 days" ends at the 7th midnight.
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + days);
  const all = syncer.sharedBookings();
  // Today's count includes the bookings already over.
  const { todayCount, inProgress } = summary(all, now);
  const bookings = all.filter((booking) => booking.endMs > now);

  const components = [
    { type: 'value', label: text.today, value: todayCount, icon: 'calendar' },
    {
      type: 'value',
      label: text.inProgress,
      value: inProgress ? text.yes : text.no,
      icon: 'clock',
      color: inProgress ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    },
  ];
  const coming = bookings.filter((booking) => booking.startMs < end.getTime()).slice(0, MAX_ITEMS);
  if (coming.length === 0) {
    components.push({
      type: 'text',
      variant: 'body',
      text: pick(WIDGET_TEXT, language).empty(days),
    });
  } else {
    components.push({
      type: 'card-list',
      display: 'list',
      items: coming.map((booking) => {
        const details = [booking.location, guestsLine(booking, language)]
          .filter(Boolean)
          .join('\n\n');
        return {
          title: truncate(booking.title || text.untitled, 60),
          subtitle: truncate(formatWhen(booking, language, now), 60),
          ...(booking.status === 'pending'
            ? { badge: { text: truncate(text.pending, 16), color: WIDGET_COLORS.WARNING } }
            : {}),
          ...(details ? { description: truncate(details, 2000) } : {}),
        };
      }),
    });
  }
  const failing = accounts.filter((state) => state.lastError).slice(0, 10);
  if (failing.length > 0) {
    components.push({
      type: 'status',
      items: failing.map((state) => ({
        label: truncate(state.userName, 40),
        value: text.unreachable,
        icon: 'alert-triangle',
        color: WIDGET_COLORS.DANGER,
      })),
    });
  }
  if (settings.show_sync_button !== false) {
    components.push({
      type: 'button',
      label: text.syncButton,
      icon: 'refresh-cw',
      style: 'secondary',
      action: { key: WIDGET_ACTIONS.SYNC },
    });
  }
  return { ttl_seconds: 60, components };
}

/**
 * "Sync now" from the dashboard: the result in green, a failure in red, or
 * "started" when the synchronization takes longer.
 */
export async function bookingsAction(syncer, { actionKey, config, waitMs = ACTION_WAIT_MS }) {
  if (actionKey !== WIDGET_ACTIONS.SYNC) {
    throw new Error(`Unknown widget action: ${actionKey}`);
  }
  const language = config.language;
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs);
  });
  const result = await Promise.race([syncer.syncAll(), timeout]);
  clearTimeout(timer);
  if (!result) {
    return pick(WIDGET_TEXT, language).started;
  }
  if (!result.ok) {
    throw new ActionFailure(result.text);
  }
  return result.text;
}
