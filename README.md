# Cal.com for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration that brings your
[Cal.com](https://cal.com) bookings into Gladys: the Gladys calendar, a dashboard widget, and scene
triggers to prepare the house before a visit (heating, lights, gate).

> **Developed without a real Cal.com account: feedback welcome** on the
> [Gladys forum](https://community.gladysassistant.com/). Not affiliated with Cal.com, Inc.

## Features

- **Calendar**: each user who enables the integration gets a "Cal.com" calendar with their
  bookings to come (title, guest names, place; nothing else about the guests). Bookings waiting for
  confirmation are marked, cancelled and declined ones removed.
- **Scene triggers**: new booking (or rescheduled), booking cancelled, booking starting in 15, 30, 60
  or 120 minutes — each with the title, start, guest, place and event type.
- **Scene action** "Get the next Cal.com booking": next booking, today's count, booking in progress.
- **Dashboard widget** "Cal.com bookings": today's count, in progress, the coming bookings.
- Cal.com cloud or self-hosted (API v2 server), several users, event type filter, four languages
  (English, French, German, Spanish).

Calendly is not covered (another API).

## Requirements

- Gladys Assistant **5.2.0** or later (calendar integrations).
- A Cal.com API key (Settings → Developer → API keys), per user.
- Internet access from Gladys, or network access to your self-hosted Cal.com API v2 server.

## Installation

In Gladys: **Integrations → Install from GitHub**, address
`https://github.com/guim31/gladys-calcom`. Then each user pastes their API key in **My calendars**,
clicks **Enable**, and shares the "Cal.com" calendar with the household to use it in scenes and on
the dashboard. Full documentation: [English](docs/en.md), [français](docs/fr.md),
[Deutsch](docs/de.md), [español](docs/es.md).

## How it works

Every 5 minutes (setting), the container reads `GET /v2/bookings` (header
`cal-api-version: 2024-08-13`) for each enabled user, over a window from 24 hours ago to the
horizon, and mirrors the accepted and pending bookings into the user's Gladys calendar (one write
when something changed). It compares the statuses with the previous reading (kept in `/data`) to
fire "new booking" and "cancelled", and a one-minute ticker fires the "starting soon" reminders. One
request per 100 bookings and per user: far below the Cal.com limit of 120 requests per minute.

## Limitations

- One-way: Gladys never writes to Cal.com.
- Polling, not webhooks: changes are seen within the refresh period.
- Only **shared** calendars reach the scenes and the widget (the Gladys rule for calendars).
- The official Cal.com Docker image only contains the web application: a self-hosted instance needs
  its separate API v2 server. The API v1 is not supported.
- Tested against a fake Cal.com built from the official API v2 reference and against the real cloud
  API for authentication errors only (no account was used).

## Development

Node.js 22+, ESM, no build step. Only runtime dependency:
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js).

```bash
npm install
npm test              # node --test, against the SDK's fake Gladys and a fake Cal.com; no network
npm run lint
npm run format:check
npx -y github:GladysAssistant/integration-store --skip-image-check .   # store validator
```

```
index.js                  SDK wiring (src/app.js registers the handlers)
src/app.js                every SDK handler, the periodic refresh, the reminder ticker
src/syncer.js             per user: read, diff, publish the calendar and its events
src/calcom.js             Cal.com API v2 client (bookings, pagination, errors)
src/bookings.js           bookings -> events, changes, reminders, today's figures
src/scenes.js             scene trigger data and the "next booking" action
src/widgets.js            "Cal.com bookings" dashboard widget
src/config.js             DEFAULT_CONFIG (mirrors the manifest), account parsing
src/i18n.js, format.js    texts in four languages, dates for people
src/store.js, limiter.js, problems.js, time.js   /data state, write limit, quiet logs, dates
test/helpers/fake-calcom.js   the fake Cal.com API v2 used by the tests
```

Releases are made by the **Release** workflow (Actions → Release); never edit the versions by
hand. See [`CLAUDE.md`](CLAUDE.md) for the project rules.

## Credits

- [Cal.com](https://github.com/calcom/cal.com): the test fixtures follow the schemas and examples of
  its public [API v2 reference](https://cal.com/docs/api-reference/v2/introduction); the 401 body
  was recorded from the real API on 2026-12-01. Names and addresses in the fixtures are invented.
- Cover: the official Cal.com wordmark, from [cal.com/logo-white.svg](https://cal.com/logo-white.svg)
  (also on [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Cal.com,_Inc._Logo.svg)).
- [ICS Calendars for Gladys](https://github.com/guim31/gladys-ics-calendar): the calendar
  synchronization pattern (write limiter, quiet logs, test world).

## Disclaimer

Cal.com is a trademark of Cal.com, Inc. This project is not affiliated with, endorsed or sponsored
by Cal.com, Inc.

## License

[Apache-2.0](LICENSE)
