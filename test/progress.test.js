const test = require('node:test');
const assert = require('node:assert');
const { calculateProgress, nextStep, clockStart, warningPeriodNumber } = require('../server/progress');
const { deadlineMoment, calendarDateInZone, startOfDateInZone } = require('../server/time');

function makeTasks(total, done, completedAt = '2026-12-01T10:00:00Z') {
  return Array.from({ length: total }, (_, index) => ({
    id: index + 1,
    title: `Task ${index + 1}`,
    position: index + 1,
    completedAt: index < done ? completedAt : null,
  }));
}

const startTime = '2026-12-01T09:00:00Z';

test('R5: 10 tasks over 20 days, day 10, 3 done → planned 5, actual 3, behind by 2', () => {
  const goal = { startTime, deadline: '2026-12-21' };
  const progress = calculateProgress({ goal, tasks: makeTasks(10, 3), timeZone: 'UTC', now: new Date('2026-12-11T12:00:00Z') });
  assert.strictEqual(progress.plannedTasks, 5);
  assert.strictEqual(progress.doneTasks, 3);
  assert.strictEqual(progress.behindBy, 2);
});

test('R5: 10 tasks over 30 days, day 10, 3 done → planned 3, behind by 0', () => {
  const goal = { startTime, deadline: '2026-12-31' };
  const progress = calculateProgress({ goal, tasks: makeTasks(10, 3), timeZone: 'UTC', now: new Date('2026-12-11T12:00:00Z') });
  assert.strictEqual(progress.plannedTasks, 3);
  assert.strictEqual(progress.behindBy, 0);
});

test('R5: the start day is day 0, so nothing is planned yet on the first day', () => {
  const goal = { startTime, deadline: '2026-12-21' };
  const progress = calculateProgress({ goal, tasks: makeTasks(10, 0), timeZone: 'UTC', now: new Date('2026-12-01T23:00:00Z') });
  assert.strictEqual(progress.plannedTasks, 0);
  assert.strictEqual(progress.risk, 'on_track');
});

test('R6: with 10 tasks, behind by 0, 1 and 2 shows On track, At risk and High risk', () => {
  const goal = { startTime, deadline: '2026-12-21' };
  const now = new Date('2026-12-11T12:00:00Z'); // planned 5
  const labels = [5, 4, 3].map((done) => calculateProgress({ goal, tasks: makeTasks(10, done), timeZone: 'UTC', now }).riskLabel);
  assert.deepStrictEqual(labels, ['On track', 'At risk', 'High risk']);
});

test('R6: once the deadline has passed with tasks left, the risk is High risk', () => {
  const goal = { startTime, deadline: '2026-12-21' };
  const progress = calculateProgress({ goal, tasks: makeTasks(10, 9), timeZone: 'UTC', now: new Date('2026-12-22T00:00:00Z') });
  assert.strictEqual(progress.deadlinePassed, true);
  assert.strictEqual(progress.risk, 'high_risk');
});

test('R3: adding a task recalculates the plan from the new total', () => {
  const goal = { startTime, deadline: '2026-12-21' };
  const now = new Date('2026-12-11T12:00:00Z');
  assert.strictEqual(calculateProgress({ goal, tasks: makeTasks(10, 0), timeZone: 'UTC', now }).plannedTasks, 5);
  assert.strictEqual(calculateProgress({ goal, tasks: makeTasks(12, 0), timeZone: 'UTC', now }).plannedTasks, 6);
});

test('R7: the next step is the next unticked task, unless the learner picked one', () => {
  const tasks = makeTasks(4, 1);
  assert.strictEqual(nextStep(tasks, null).id, 2);
  assert.strictEqual(nextStep(tasks, 4).id, 4);
  // A picked task that is done no longer counts.
  assert.strictEqual(nextStep(tasks, 1).id, 2);
  assert.strictEqual(nextStep(makeTasks(2, 2), null), null);
});

test('R7: order comes from the stored position, not from when a task was added', () => {
  const tasks = [
    { id: 1, position: 3, completedAt: null },
    { id: 2, position: 1, completedAt: null },
    { id: 3, position: 2, completedAt: null },
  ];
  assert.strictEqual(nextStep(tasks, null).id, 2);
});

test('R9: the clock counts from the most recent task still ticked, or from the start', () => {
  const goal = { startTime };
  assert.strictEqual(clockStart(goal, makeTasks(3, 0)).toISOString(), '2026-12-01T09:00:00.000Z');
  const tasks = [
    { id: 1, completedAt: '2026-12-02T08:00:00Z' },
    { id: 2, completedAt: '2026-12-03T08:00:00Z' },
    { id: 3, completedAt: null },
  ];
  assert.strictEqual(clockStart(goal, tasks).toISOString(), '2026-12-03T08:00:00.000Z');
});

test('R9: 47 hours is period 0, 48 is period 1, 96 is period 2', () => {
  const start = new Date('2026-12-01T00:00:00Z');
  const at = (hours) => new Date(start.getTime() + hours * 3600 * 1000);
  assert.strictEqual(warningPeriodNumber(start, at(47.99)), 0);
  assert.strictEqual(warningPeriodNumber(start, at(48)), 1);
  assert.strictEqual(warningPeriodNumber(start, at(95)), 1);
  assert.strictEqual(warningPeriodNumber(start, at(96)), 2);
});

test('the dashboard clock shows hours since the last task and hours until the next email', () => {
  const goal = { startTime, deadline: '2026-12-21' };
  const progress = calculateProgress({ goal, tasks: makeTasks(5, 0), timeZone: 'UTC', now: new Date('2026-12-02T16:00:00Z') });
  assert.strictEqual(progress.clock.hoursSinceLastTask, 31);
  assert.strictEqual(progress.clock.hoursUntilEmail, 17);
});

test('R13: the deadline passes at midnight at the end of the deadline date, in the learner\'s timezone', () => {
  assert.strictEqual(deadlineMoment('2026-12-31', 'UTC').toISOString(), '2027-01-01T00:00:00.000Z');
  // Amman is UTC+3, so its midnight comes three hours earlier.
  assert.strictEqual(deadlineMoment('2026-12-31', 'Asia/Amman').toISOString(), '2026-12-31T21:00:00.000Z');
  assert.strictEqual(deadlineMoment('2026-12-31', 'America/New_York').toISOString(), '2027-01-01T05:00:00.000Z');
});

test('dates are read in the learner\'s timezone, including across daylight saving', () => {
  assert.strictEqual(calendarDateInZone(new Date('2026-12-31T22:30:00Z'), 'Asia/Amman'), '2027-01-01');
  // New York moves its clocks on 8 March 2026; that midnight is still UTC-5.
  assert.strictEqual(startOfDateInZone('2026-03-08', 'America/New_York').toISOString(), '2026-03-08T05:00:00.000Z');
  assert.strictEqual(startOfDateInZone('2026-03-09', 'America/New_York').toISOString(), '2026-03-09T04:00:00.000Z');
});
