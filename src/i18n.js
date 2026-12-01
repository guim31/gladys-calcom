// -----------------------------------------------------------------------------
// Every text the code produces, in the four languages of the Gladys interface.
// German says "du", Spanish "usted". The widget gets the language of the
// person looking at it; the scene texts, the action reports and the event
// names follow the `language` setting. Brands are never translated.
// -----------------------------------------------------------------------------

export const LOCALES = { en: 'en-GB', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };

/** Short texts, one table per language (same keys everywhere). */
export const TEXT = {
  en: {
    untitled: 'Cal.com booking',
    pending: 'To confirm',
    guests: 'Guests:',
    today: 'Today',
    tomorrow: 'Tomorrow',
    inProgress: 'In progress',
    yes: 'Yes',
    no: 'No',
    syncButton: 'Sync now',
    loading: 'First synchronization in progress…',
    noSharedCalendar:
      'No shared Cal.com calendar yet: share yours in "My calendars" of the integration page.',
    unreachable: 'Unreachable',
  },
  fr: {
    untitled: 'Réservation Cal.com',
    pending: 'À confirmer',
    guests: 'Invités :',
    today: "Aujourd'hui",
    tomorrow: 'Demain',
    inProgress: 'En cours',
    yes: 'Oui',
    no: 'Non',
    syncButton: 'Synchroniser',
    loading: 'Première synchronisation en cours…',
    noSharedCalendar:
      "Aucun calendrier Cal.com partagé : partagez le vôtre dans « Mes calendriers » de la page de l'intégration.",
    unreachable: 'Injoignable',
  },
  de: {
    untitled: 'Cal.com-Buchung',
    pending: 'Zu bestätigen',
    guests: 'Gäste:',
    today: 'Heute',
    tomorrow: 'Morgen',
    inProgress: 'Läuft',
    yes: 'Ja',
    no: 'Nein',
    syncButton: 'Synchronisieren',
    loading: 'Erste Synchronisierung läuft…',
    noSharedCalendar:
      'Noch kein geteilter Cal.com-Kalender: Teile deinen unter „Meine Kalender“ auf der Seite der Integration.',
    unreachable: 'Nicht erreichbar',
  },
  es: {
    untitled: 'Reserva de Cal.com',
    pending: 'Por confirmar',
    guests: 'Invitados:',
    today: 'Hoy',
    tomorrow: 'Mañana',
    inProgress: 'En curso',
    yes: 'Sí',
    no: 'No',
    syncButton: 'Sincronizar',
    loading: 'Primera sincronización en curso…',
    noSharedCalendar:
      'Aún no hay calendario de Cal.com compartido: comparta el suyo en «Mis calendarios» de la página de la integración.',
    unreachable: 'Inaccesible',
  },
};

/** Why a synchronization failed, by CalcomError code (see src/calcom.js). */
export const ERROR_TEXT = {
  en: {
    no_key: 'no API key in "My calendars"',
    invalid_url: 'invalid API address',
    invalid_key: 'API key refused by Cal.com (HTTP 401)',
    forbidden: 'access refused by Cal.com (HTTP 403)',
    not_found: 'no Cal.com API v2 at this address (HTTP 404)',
    rate_limited: 'too many requests, Cal.com asks to wait (HTTP 429)',
    http: (detail) => `Cal.com answered HTTP ${detail}`,
    timeout: 'no answer within 30 s',
    network: (detail) => `network error (${detail})`,
    bad_response: 'the address does not answer like the Cal.com API v2',
  },
  fr: {
    no_key: 'pas de clé API dans « Mes calendriers »',
    invalid_url: "adresse de l'API invalide",
    invalid_key: 'clé API refusée par Cal.com (HTTP 401)',
    forbidden: 'accès refusé par Cal.com (HTTP 403)',
    not_found: "pas d'API v2 de Cal.com à cette adresse (HTTP 404)",
    rate_limited: "trop de requêtes, Cal.com demande d'attendre (HTTP 429)",
    http: (detail) => `Cal.com a répondu HTTP ${detail}`,
    timeout: 'pas de réponse en 30 s',
    network: (detail) => `erreur réseau (${detail})`,
    bad_response: "l'adresse ne répond pas comme l'API v2 de Cal.com",
  },
  de: {
    no_key: 'kein API-Schlüssel unter „Meine Kalender“',
    invalid_url: 'ungültige API-Adresse',
    invalid_key: 'API-Schlüssel von Cal.com abgelehnt (HTTP 401)',
    forbidden: 'Zugriff von Cal.com verweigert (HTTP 403)',
    not_found: 'keine Cal.com-API v2 unter dieser Adresse (HTTP 404)',
    rate_limited: 'zu viele Anfragen, Cal.com bittet zu warten (HTTP 429)',
    http: (detail) => `Cal.com antwortete mit HTTP ${detail}`,
    timeout: 'keine Antwort innerhalb von 30 s',
    network: (detail) => `Netzwerkfehler (${detail})`,
    bad_response: 'die Adresse antwortet nicht wie die Cal.com-API v2',
  },
  es: {
    no_key: 'no hay clave API en «Mis calendarios»',
    invalid_url: 'dirección de la API no válida',
    invalid_key: 'clave API rechazada por Cal.com (HTTP 401)',
    forbidden: 'acceso denegado por Cal.com (HTTP 403)',
    not_found: 'no hay API v2 de Cal.com en esta dirección (HTTP 404)',
    rate_limited: 'demasiadas solicitudes, Cal.com pide esperar (HTTP 429)',
    http: (detail) => `Cal.com respondió HTTP ${detail}`,
    timeout: 'sin respuesta en 30 s',
    network: (detail) => `error de red (${detail})`,
    bad_response: 'la dirección no responde como la API v2 de Cal.com',
  },
};

/** Report of the "Sync now" actions and connection status lines. */
export const REPORT_TEXT = {
  en: {
    noAccount:
      'No user has enabled the integration yet: each user enters their API key in "My calendars".',
    synced: (ok, total) => `${ok} of ${total} Cal.com account(s) synchronized.`,
    failed: (user, error) => `${user}: ${error}`,
    statusFailing: (count) => `${count} Cal.com account(s) unreachable, see the integration logs.`,
  },
  fr: {
    noAccount:
      "Aucun utilisateur n'a encore activé l'intégration : chacun saisit sa clé API dans « Mes calendriers ».",
    synced: (ok, total) => `${ok} compte(s) Cal.com sur ${total} synchronisé(s).`,
    failed: (user, error) => `${user} : ${error}`,
    statusFailing: (count) =>
      `${count} compte(s) Cal.com injoignable(s), voir les logs de l'intégration.`,
  },
  de: {
    noAccount:
      'Noch niemand hat die Integration aktiviert: Jeder gibt seinen API-Schlüssel unter „Meine Kalender“ ein.',
    synced: (ok, total) => `${ok} von ${total} Cal.com-Konto/Konten synchronisiert.`,
    failed: (user, error) => `${user}: ${error}`,
    statusFailing: (count) =>
      `${count} Cal.com-Konto/Konten nicht erreichbar, siehe die Logs der Integration.`,
  },
  es: {
    noAccount:
      'Ningún usuario ha activado aún la integración: cada uno introduce su clave API en «Mis calendarios».',
    synced: (ok, total) => `${ok} de ${total} cuenta(s) de Cal.com sincronizada(s).`,
    failed: (user, error) => `${user}: ${error}`,
    statusFailing: (count) =>
      `${count} cuenta(s) de Cal.com inaccesible(s), consulte los registros de la integración.`,
  },
};

export function pick(table, language) {
  return table[language] ?? table.en;
}

/** Why a synchronization failed, in `language`. */
export function errorText(error, language) {
  const table = pick(ERROR_TEXT, language);
  const entry = table[error?.code] ?? table.network;
  return typeof entry === 'function' ? entry(error?.detail ?? '?') : entry;
}

/** A multi-language object built from a function of the language. */
export function allLanguages(build) {
  return Object.fromEntries(Object.keys(LOCALES).map((language) => [language, build(language)]));
}

/**
 * An error whose message is the multi-language object: Gladys shows a thrown
 * action error in red, and a returned message in green.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}
