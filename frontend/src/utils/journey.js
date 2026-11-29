const ACTIVE_WINDOW = 4 * 60 * 60_000;
const DELAY_THRESHOLD = 15;
const DONE = new Set(['DEPARTED', 'ARRIVED', 'CANCELLED']);

export const journeyTime = (train) => train.estimated_departure || train.scheduled_departure;
export const runKey = (code, train) => `${code}:${train.train_number}:${train.start_date}`;
export const cancelled = (train) => train.status === 'CANCELLED' || train.cancellation?.fully_cancelled === true;

export function canTrack(journey, now) {
  const expected = Date.parse(journey.departure);
  return !DONE.has(journey.status) && Number.isFinite(expected) &&
    expected >= now - 20 * 60_000 && expected <= now + ACTIVE_WINDOW;
}

export function timing(train, direction) {
  const scheduled = train[`scheduled_${direction}`];
  const expected = train[`estimated_${direction}`];
  const delay = train[`${direction}_delay_minutes`];
  // The provider separates delay from rescheduling. Its scheduled fallback is not a live forecast.
  const forecast = train.timing_basis === 'live' && Boolean(expected) && !cancelled(train);
  return { scheduled, expected: forecast ? expected : null, delay: forecast ? delay : null };
}

export function delayText(delay) {
  if (!Number.isFinite(delay)) return '—';
  if (delay === 0) return 'On time';
  return delay > 0 ? `${delay} min late` : `${Math.abs(delay)} min early`;
}

export function platformForAlert(train) {
  return ['announced', 'expected'].includes(train.platform_basis) ? train.platform_number : null;
}

export function journeyNotices(previous, next) {
  if (!previous) return [];
  const notices = [];
  if (next.platform && previous.platform && next.platform !== previous.platform) {
    notices.push(`Platform changed from ${previous.platform} to ${next.platform}.`);
  }
  if (Number.isFinite(next.delay) && next.delay >= DELAY_THRESHOLD &&
      (!Number.isFinite(previous.delay) || previous.delay < DELAY_THRESHOLD)) {
    notices.push(`Departure is now ${next.delay} minutes late.`);
  }
  if (next.status === 'CANCELLED' && previous.status !== 'CANCELLED') notices.push('Train cancellation reported.');
  return notices;
}
