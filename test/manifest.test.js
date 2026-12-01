// -----------------------------------------------------------------------------
// Consistency checks between `gladys-assistant-integration.json` and the code.
// The manifest is validated by the store indexer, but nothing there can know
// which handlers the code actually registers — these tests keep both in sync.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { DEFAULT_CONFIG, HORIZON_DAYS, LANGUAGES, REFRESH_MINUTES } from '../src/config.js';
import { ACTIONS, registerHandlers } from '../src/app.js';
import { REMINDER_MINUTES } from '../src/bookings.js';
import { SCENE_ACTIONS, SCENE_TRIGGER_KEYS } from '../src/scenes.js';
import { BOOKINGS_WIDGET, WIDGET_DAYS } from '../src/widgets.js';
import { createMemoryStore } from './helpers/world.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

const keysOf = (list) => (list ?? []).map((entry) => entry.key);
const optionsOf = (field) => field.options.map((option) => option.value);
const field = (list, key) => list.find((entry) => entry.key === key);

const allFields = [
  ...manifest.config_schema,
  ...manifest.account_schema,
  ...[...manifest.actions, ...manifest.scene_triggers, ...manifest.scene_actions].flatMap(
    (item) => item.fields ?? [],
  ),
  ...manifest.widgets.flatMap((widget) => widget.settings ?? []),
];

function minGladysVersion() {
  const match = manifest.gladys_version.match(/>=\s*(\d+)\.(\d+)\.(\d+)/);
  assert.ok(match, 'gladys_version must declare a minimum version');
  return match.slice(1).map(Number);
}

test('a cloud calendar integration, for Gladys 5.2.0 and later', () => {
  // `type: "calendar"` and `account_schema` came with 5.2.0; widgets, scene
  // triggers and actions with 5.1.0, categories with 4.86.0.
  assert.equal(manifest.type, 'calendar');
  assert.deepEqual(minGladysVersion(), [5, 2, 0]);
  assert.deepEqual(manifest.categories, ['services']);
  assert.deepEqual(manifest.transports, ['cloud']);
});

test('the account holds the key as a secret, the address and the event types', () => {
  const fields = manifest.account_schema;
  assert.deepEqual(keysOf(fields), ['intro', 'api_key', 'base_url', 'event_types']);
  assert.equal(field(fields, 'api_key').type, 'secret');
  assert.equal(field(fields, 'api_key').required, true);
  assert.equal(field(fields, 'base_url').default, 'https://api.cal.com');
});

test('config_schema defaults and choices are the ones of the code', () => {
  for (const entry of manifest.config_schema.filter((item) => item.type !== 'section')) {
    assert.equal(DEFAULT_CONFIG[entry.key], entry.default, `default of ${entry.key}`);
  }
  assert.deepEqual(
    Object.keys(DEFAULT_CONFIG).sort(),
    keysOf(manifest.config_schema)
      .filter((key) => key !== 'intro')
      .sort(),
  );
  assert.deepEqual(optionsOf(field(manifest.config_schema, 'refresh_minutes')), REFRESH_MINUTES);
  assert.deepEqual(optionsOf(field(manifest.config_schema, 'horizon_days')), HORIZON_DAYS);
  assert.deepEqual(optionsOf(field(manifest.config_schema, 'language')), LANGUAGES);
});

test('every declared action, scene action and widget has a handler', async () => {
  const gladys = createFakeGladys();
  registerHandlers(gladys, { timers: false, store: createMemoryStore() });
  assert.deepEqual(keysOf(manifest.actions), Object.values(ACTIONS));
  assert.deepEqual(keysOf(manifest.scene_actions), Object.keys(SCENE_ACTIONS));
  assert.deepEqual(keysOf(manifest.widgets), [BOOKINGS_WIDGET]);
  const ack = await gladys.fake.widgetGet(BOOKINGS_WIDGET, { settings: {}, language: 'en' });
  assert.equal(ack.success, true);
});

test('the scene triggers fired by the code are the declared ones, with their variables', () => {
  assert.deepEqual(keysOf(manifest.scene_triggers), SCENE_TRIGGER_KEYS);
  const common = ['title', 'start', 'minutes_until', 'attendee', 'location', 'event_type', 'user'];
  const variables = (key) => keysOf(field(manifest.scene_triggers, key).variables);
  assert.deepEqual(variables('booking_created'), [...common, 'confirmed']);
  assert.deepEqual(variables('booking_cancelled'), common);
  assert.deepEqual(variables('booking_starting_soon'), [...common, 'minutes']);
  const soon = field(manifest.scene_triggers, 'booking_starting_soon');
  assert.deepEqual(optionsOf(field(soon.fields, 'minutes')), REMINDER_MINUTES);
  assert.deepEqual(keysOf(field(manifest.scene_actions, 'next_booking').outputs), [
    'found',
    'title',
    'start',
    'minutes_until',
    'attendee',
    'location',
    'today_count',
    'in_progress',
  ]);
});

test('the widget settings are the ones the code reads', () => {
  const [widget] = manifest.widgets;
  assert.deepEqual(keysOf(widget.settings), ['days', 'show_sync_button']);
  assert.deepEqual(optionsOf(field(widget.settings, 'days')), WIDGET_DAYS);
});

test('no secret in an action, no decimal number field', () => {
  for (const item of [...manifest.actions, ...manifest.scene_actions]) {
    assert.ok(!(item.fields ?? []).some((f) => f.type === 'secret'), item.key);
  }
  for (const entry of allFields.filter((f) => f.type === 'number')) {
    assert.ok(Number.isInteger(entry.min ?? 0) && Number.isInteger(entry.default ?? 0));
  }
});

test('the manifest version is the package version, and the image is tagged with it', () => {
  assert.equal(manifest.version, pkg.version, 'manifest version must match package.json');
  assert.equal(manifest.docker_image, `ghcr.io/guim31/gladys-calcom:${manifest.version}`);
  assert.equal(
    manifest.cover_image,
    'https://raw.githubusercontent.com/guim31/gladys-calcom/main/cover.png',
  );
});

test('the catalog description holds 10 to 100 characters per language', () => {
  for (const [lang, text] of Object.entries(manifest.description)) {
    assert.ok(text.length >= 10 && text.length <= 100, `${lang}: ${text.length}`);
  }
});

test('section fields are purely presentational', () => {
  for (const section of allFields.filter((f) => f.type === 'section')) {
    assert.equal(section.required, undefined);
    assert.equal(section.default, undefined);
    assert.equal(section.placeholder, undefined);
  }
});
