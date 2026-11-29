import assert from 'node:assert/strict';
import test from 'node:test';
import { canTrack, delayText, journeyNotices, platformForAlert, runKey, timing } from '../src/utils/journey.js';

test('an overnight reschedule preserves the origin run date and the provider delay', () => {
  const train = {
    train_number: '22362', start_date: '2026-11-21', timing_basis: 'live',
    scheduled_departure: '2026-11-21T19:10:00+05:30',
    estimated_departure: '2026-11-22T01:30:00+05:30',
    departure_delay_minutes: 0, rescheduled_minutes: 380,
  };
  assert.equal(runKey('NDLS', train), 'NDLS:22362:2026-11-21');
  assert.equal(timing(train, 'departure').expected, train.estimated_departure);
  assert.equal(timing(train, 'departure').delay, 0);
  assert.equal(timing({ ...train, timing_basis: 'scheduled' }, 'departure').expected, null);
  assert.equal(timing({ ...train, status: 'CANCELLED' }, 'departure').delay, null);
  assert.equal(delayText(-5), '5 min early');
});

test('journey alerts fire on real transitions and ignore timetable-only platforms', () => {
  assert.equal(platformForAlert({ platform_basis: 'usual', platform_number: '1' }), null);
  assert.equal(platformForAlert({ platform_basis: 'announced', platform_number: '2' }), '2');
  const previous = { platform: '2', delay: 14, status: 'ON_ROUTE' };
  const next = { platform: '3', delay: 15, status: 'ON_ROUTE' };
  assert.equal(journeyNotices(previous, next).length, 2);
  assert.deepEqual(journeyNotices(next, next), []);
  assert.deepEqual(journeyNotices(null, next), []);
  assert.deepEqual(journeyNotices(next, { ...next, status: 'CANCELLED' }), ['Train cancellation reported.']);
});

test('poll eligibility excludes completed runs and departures outside the window', () => {
  const now = Date.parse('2026-11-29T14:00:00+05:30');
  const journey = { departure: '2026-11-29T14:30:00+05:30', status: 'ON_ROUTE' };
  assert.equal(canTrack(journey, now), true);
  assert.equal(canTrack({ ...journey, status: 'DEPARTED' }, now), false);
  assert.equal(canTrack(journey, now + 60 * 60_000), false);
  assert.equal(canTrack(journey, now - 5 * 60 * 60_000), false);
});
