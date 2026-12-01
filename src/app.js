// -----------------------------------------------------------------------------
// Wiring between the Gladys SDK and the synchronization: the handlers, the
// periodic refresh, the minute ticker of the reminders, the scene events.
// Takes the SDK client as a parameter so the tests drive it with the SDK's
// fake Gladys.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig, refreshMs } from './config.js';
import { createLimiter } from './limiter.js';
import { createStore } from './store.js';
import { Syncer, describe } from './syncer.js';
import { SCENE_ACTIONS, TRIGGERS, changeData, reminderData } from './scenes.js';
import { BOOKINGS_WIDGET, bookingsAction, bookingsContent } from './widgets.js';
import { ActionFailure } from './i18n.js';
import { ProblemLog } from './problems.js';

const logger = createLogger({ name: 'app' });

export const ACTIONS = { SYNC_NOW: 'sync_now' };
const TICK_MS = 60_000;

/**
 * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
 * @param {object} [deps] test seams
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {() => number} [deps.now]
 * @param {ReturnType<typeof createStore>} [deps.store]
 * @param {ReturnType<typeof createLimiter>} [deps.limiter]
 * @param {(ms: number) => Promise<void>} [deps.sleep]
 * @param {boolean} [deps.timers] false: no periodic refresh nor ticker (tests)
 * @param {string} [deps.userAgent]
 */
export function registerHandlers(gladys, deps = {}) {
  const now = deps.now ?? Date.now;
  const store = deps.store ?? createStore();
  const useTimers = deps.timers !== false;
  let config = normalizeConfig();
  let timer = null;
  let ticker = null;
  let stopped = false;
  let loaded = null;
  let pending = Promise.resolve();
  const problems = new ProblemLog(logger);

  const context = (state) => ({ language: config.language, now: now(), user: state.userName });

  const syncer = new Syncer({
    gladys,
    store,
    limiter: deps.limiter ?? createLimiter(),
    getConfig: () => config,
    fetchImpl: deps.fetchImpl,
    now,
    sleep: deps.sleep,
    userAgent: deps.userAgent,
    onChanges: async (state, changes) => {
      for (const change of changes) {
        const key =
          change.change === 'created' ? TRIGGERS.BOOKING_CREATED : TRIGGERS.BOOKING_CANCELLED;
        await gladys.publishSceneEvent(key, changeData(change, context(state)));
      }
      logger.info(`${changes.length} booking change(s) of ${state.user} sent to the scenes`);
    },
    onReminders: async (state, reminders) => {
      for (const reminder of reminders) {
        await gladys.publishSceneEvent(
          TRIGGERS.BOOKING_STARTING_SOON,
          reminderData(reminder, context(state)),
        );
      }
      logger.debug(`${reminders.length} reminder(s) of ${state.user} sent to the scenes`);
    },
  });

  const refreshWidget = () => gladys.requestWidgetRefresh(BOOKINGS_WIDGET);

  async function run(label, fn) {
    try {
      const result = await fn();
      problems.recover('sync', 'Synchronization works again');
      refreshWidget();
      return result;
    } catch (err) {
      problems.fail('sync', `${label} failed: ${describe(err)}`, 'error');
      return undefined;
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (!useTimers || stopped) {
      return;
    }
    timer = setTimeout(async () => {
      if (gladys.connected !== false) {
        await run('Periodic synchronization', () => syncer.syncAll());
      }
      schedule();
    }, refreshMs(config));
    timer.unref?.();
  }

  function startTicker() {
    clearInterval(ticker);
    if (!useTimers || stopped) {
      return;
    }
    ticker = setInterval(() => {
      if (gladys.connected !== false && syncer.ready) {
        syncer.checkReminders().catch((err) => logger.warn(`Reminders: ${describe(err)}`));
      }
    }, TICK_MS);
    ticker.unref?.();
  }

  gladys.on('connected', async () => {
    loaded ??= store.load();
    await loaded;
    try {
      config = normalizeConfig(await gladys.getConfig());
    } catch (err) {
      logger.error(`Could not read the configuration: ${describe(err)}`);
    }
    // The resync contract of the calendar type: what was missed while
    // disconnected (an account enabled, a calendar switched back on) is only
    // known by re-reading everything.
    syncer.republishAll();
    schedule();
    startTicker();
    pending = run('Synchronization', () => syncer.syncAll());
  });

  gladys.on('disconnected', () => {
    clearTimeout(timer);
    clearInterval(ticker);
  });

  gladys.onConfigUpdated(async (newConfig) => {
    const previous = config;
    config = normalizeConfig(newConfig);
    logger.info('Configuration updated');
    if (previous.refresh_minutes !== config.refresh_minutes) {
      schedule();
    }
    if (previous.horizon_days !== config.horizon_days || previous.language !== config.language) {
      pending = run('Synchronization', () => syncer.syncAll());
    }
  });

  gladys.onCalendarAccountUpdated(async (userSelector) => {
    logger.info(`Account of ${userSelector} updated`);
    pending = run('Synchronization', async () => {
      await syncer.syncUser(userSelector);
    });
  });

  gladys.onAction(ACTIONS.SYNC_NOW, async () => {
    const report = await syncer.syncAll();
    refreshWidget();
    if (!report.ok) {
      throw new ActionFailure(report.text);
    }
    return report.text;
  });

  gladys.onSceneAction('next_booking', (fields) =>
    SCENE_ACTIONS.next_booking({ syncer, config, now: now() }, fields),
  );

  gladys.onWidgetGet(BOOKINGS_WIDGET, async ({ settings, language }) =>
    bookingsContent(syncer, { settings, language, now: now() }),
  );
  gladys.onWidgetAction(BOOKINGS_WIDGET, async (actionKey) =>
    bookingsAction(syncer, { actionKey, config }),
  );

  return {
    syncer,
    /** Resolves once the synchronization in progress is over (tests). */
    idle: async () => {
      await pending;
      await syncer.running;
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(ticker);
      await store.save();
    },
  };
}
