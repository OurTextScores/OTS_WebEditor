import type { test } from './diagnostic-test';

/**
 * Performer mode's device: an 11" iPad in landscape, with touch. The specs drive it with the mouse, which a touch
 * device's browser also takes. Firefox is left without touch emulation: with hasTouch on, Playwright's Firefox delivers
 * a mouse click as mousedown/click only, no pointer events, so the surface's taps and long presses never arrive (stock
 * Firefox fires pointer events for a mouse on touch hardware too). Nothing in the app reads touch support except the
 * self-test's report.
 */
export const performerTablet: Parameters<typeof test.use>[0] = {
  viewport: { width: 1180, height: 820 },
  hasTouch: async ({ browserName }, provide) => provide(browserName !== 'firefox'),
};
