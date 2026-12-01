// -----------------------------------------------------------------------------
// Dates as people read them, in the Gladys time zone (TZ of the container)
// and the requested language: the widget rows and the texts handed to scenes.
// -----------------------------------------------------------------------------

import { LOCALES, TEXT, pick } from './i18n.js';
import { addDays, localDate } from './time.js';

const formatters = new Map();
function formatter(language, options) {
  const key = `${language}|${JSON.stringify(options)}`;
  if (!formatters.has(key)) {
    formatters.set(key, new Intl.DateTimeFormat(LOCALES[language] ?? LOCALES.en, options));
  }
  return formatters.get(key);
}

const time = (ms, language) =>
  formatter(language, { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));

const shortDay = (ms, language) =>
  formatter(language, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(ms));

const longDay = (ms, language) =>
  formatter(language, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(ms));

/** "Today", "Tomorrow" or "Thu 15 Oct". */
function dayLabel(ms, now, language) {
  const text = pick(TEXT, language);
  const date = localDate(new Date(ms));
  const today = localDate(new Date(now));
  if (date === today) {
    return text.today;
  }
  if (date === addDays(today, 1)) {
    return text.tomorrow;
  }
  return shortDay(ms, language);
}

/** When a booking happens, for a widget row: "Today · 14:00–14:30". */
export function formatWhen(booking, language, now) {
  const day = dayLabel(booking.startMs, now, language);
  if (localDate(new Date(booking.startMs)) === localDate(new Date(booking.endMs))) {
    return `${day} · ${time(booking.startMs, language)}–${time(booking.endMs, language)}`;
  }
  return `${day} ${time(booking.startMs, language)} – ${dayLabel(booking.endMs, now, language)} ${time(booking.endMs, language)}`;
}

/** The start of a booking for a scene message: "Thursday 15 October, 14:00". */
export function formatStart(booking, language) {
  return `${longDay(booking.startMs, language)}, ${time(booking.startMs, language)}`;
}

/** Whole minutes from now to the start (0 once started). */
export function minutesUntil(booking, now) {
  return Math.max(0, Math.ceil((booking.startMs - now) / 60_000));
}
