# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Added

- Cal.com bookings (cloud or self-hosted API v2) in a "Cal.com" calendar of each Gladys user who
  enables the integration: title, guest names and place; bookings to confirm are marked,
  cancelled and declined ones removed. Optional filter by event type.
- Scene triggers: new Cal.com booking, booking cancelled, booking starting in 15, 30, 60 or 120
  minutes.
- Scene action "Get the next Cal.com booking": next booking, today's count, booking in progress.
- Dashboard widget "Cal.com bookings", and a "Sync now" action.
- Texts and documentation in English, French, German and Spanish.
