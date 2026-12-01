// -----------------------------------------------------------------------------
// The scene action, the widget and the "Sync now" actions: green for a real
// success, red (a thrown multi-language error) for every failure.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { NOW, account, calendar, createWorld } from './helpers/world.js';
import { BOOKINGS_WIDGET, WIDGET_ACTIONS } from '../src/widgets.js';
import { ACTIONS } from '../src/app.js';

const MINUTE = 60_000;

test('next_booking: the next booking, today and in progress', async () => {
  const world = await createWorld();
  const ack = await world.fake.sceneAction('next_booking', {});
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, {
    found: 1,
    title: '30 Min Meeting between Alex Host and Jane Doe',
    start: 'lundi 12 octobre, 10:00',
    minutes_until: 120,
    attendee: 'Jane Doe',
    location: 'Cal Video',
    today_count: 1,
    in_progress: 0,
  });
  world.clock.now = NOW + 130 * MINUTE; // 10:10, during the meeting
  const during = await world.fake.sceneAction('next_booking', { event_type: 'visit' });
  assert.equal(during.data.outputs.title, 'Visit between Alex Host and Paul Martin');
  const any = await world.fake.sceneAction('next_booking', {});
  assert.equal(any.data.outputs.in_progress, 1);
  assert.equal(any.data.outputs.today_count, 1);
  const none = await world.fake.sceneAction('next_booking', { event_type: 'unknown' });
  assert.deepEqual(none.data.outputs, {
    found: 0,
    title: '',
    start: '',
    minutes_until: -1,
    attendee: '',
    location: '',
    today_count: 0,
    in_progress: 0,
  });
});

test('next_booking fails in red without a shared calendar', async () => {
  const world = await createWorld({ calendars: [calendar('alex', { shared: false })] });
  const ack = await world.fake.sceneAction('next_booking', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Aucun calendrier Cal.com partagé/);
});

test('Sync now: green report on success, red on a refused key', async () => {
  const world = await createWorld();
  const ok = await world.fake.action(ACTIONS.SYNC_NOW, {});
  assert.equal(ok.success, true);
  assert.match(JSON.stringify(ok), /1 compte\(s\) Cal.com sur 1 synchronisé/);

  world.fake.calendarAccounts[0].config.api_key = 'cal_live_wrong';
  const ko = await world.fake.action(ACTIONS.SYNC_NOW, {});
  assert.equal(ko.success, false);
  assert.match(ko.error.fr, /clé API refusée par Cal.com \(HTTP 401\)/);

  world.fake.calendarAccounts.length = 0;
  const empty = await world.fake.action(ACTIONS.SYNC_NOW, {});
  assert.equal(empty.success, false);
  assert.match(empty.error.en, /No user has enabled/);
});

test('the widget shows today, the booking in progress and the coming ones', async () => {
  const world = await createWorld();
  const ack = await world.fake.widgetGet(BOOKINGS_WIDGET, { settings: {}, language: 'fr' });
  assert.equal(ack.success, true);
  const { content } = ack.data;
  assert.deepEqual(validateWidgetContent(content), []);
  const [today, progress, list, button] = content.components;
  assert.equal(today.value, 1);
  assert.equal(progress.value, 'Non');
  assert.deepEqual(
    list.items.map((item) => [item.title, item.subtitle, item.badge?.text]),
    [
      ['30 Min Meeting between Alex Host and Jane Doe', "Aujourd'hui · 10:00–10:30", undefined],
      ['Visit between Alex Host and Paul Martin', 'Demain · 14:00–15:00', 'À confirmer'],
      ['Visit between Alex Host and Sam Petit', 'ven. 16 oct. · 15:00–16:00', undefined],
    ],
  );
  assert.equal(
    list.items[1].description,
    "12 rue de l'Exemple, 31000 Toulouse\n\nInvités : Paul Martin, Marie Martin",
  );
  assert.equal(button.action.key, WIDGET_ACTIONS.SYNC);

  world.clock.now = NOW + 130 * MINUTE;
  const hidden = await world.fake.widgetGet(BOOKINGS_WIDGET, {
    settings: { days: '1', show_sync_button: false },
    language: 'en',
  });
  const components = hidden.data.content.components;
  assert.equal(components[1].value, 'Yes');
  assert.equal(components.at(-1).type, 'card-list');
  assert.equal(components.at(-1).items.length, 1);
  assert.deepEqual(validateWidgetContent(hidden.data.content), []);
});

test('the widget says when nothing is shared, and lists the failing accounts', async () => {
  const world = await createWorld({ calendars: [calendar('alex', { shared: false })] });
  const ack = await world.fake.widgetGet(BOOKINGS_WIDGET, { settings: {}, language: 'de' });
  assert.match(ack.data.content.components[0].text, /Noch kein geteilter Cal.com-Kalender/);

  const failing = await createWorld({
    accounts: [account('alex', { api_key: 'cal_live_wrong' })],
  });
  const content = (await failing.fake.widgetGet(BOOKINGS_WIDGET, { settings: {}, language: 'es' }))
    .data.content;
  assert.deepEqual(validateWidgetContent(content), []);
  const status = content.components.find((component) => component.type === 'status');
  assert.deepEqual(status.items[0].value, 'Inaccesible');
});

test('the widget sync button: green when it works, red when it fails', async () => {
  const world = await createWorld();
  const ok = await world.fake.widgetAction(BOOKINGS_WIDGET, WIDGET_ACTIONS.SYNC, {});
  assert.equal(ok.success, true);
  world.fake.calendarAccounts[0].config.base_url = 'https://cal.example/app';
  const ko = await world.fake.widgetAction(BOOKINGS_WIDGET, WIDGET_ACTIONS.SYNC, {});
  assert.equal(ko.success, false);
  assert.match(ko.error.fr, /pas d'API v2 de Cal.com à cette adresse/);
});
