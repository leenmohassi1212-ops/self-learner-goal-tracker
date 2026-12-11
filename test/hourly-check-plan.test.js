const test = require('node:test');
const assert = require('node:assert');
const { planWarningEmails, planMissedDeadlineEmails } = require('../server/hourly-check');

const hour = 60 * 60 * 1000;
const start = new Date('2026-12-01T09:00:00Z');
const at = (hours) => new Date(start.getTime() + hours * hour);

const learner = { email: 'leen@example.test', name: 'Leen', timeZone: 'UTC' };
const confirmed = { email: 'sara@example.test', name: 'Sara', status: 'confirmed' };
const activeGoal = { id: 1, status: 'active', startTime: start, deadline: '2026-12-31' };
const untickedTasks = [{ id: 1, completedAt: null }, { id: 2, completedAt: null }];

function plan({ now, tasks = untickedTasks, chosenPerson = confirmed, sentRecords = [], goal = activeGoal }) {
  return planWarningEmails({ goal, learner, chosenPerson, tasks, sentRecords, now });
}

// What the hourly check would write after sending these.
function recordsFor(planned) {
  return planned.map(({ recipientKind, recipientEmail, emailKind, periodStart, periodNumber }) => ({
    recipientKind, recipientEmail, emailKind, periodStart, periodNumber,
  }));
}

test('R9: 47 hours without a tick sends nothing', () => {
  assert.deepStrictEqual(plan({ now: at(47.9) }), []);
});

test('R9: 48 hours sends both emails', () => {
  const planned = plan({ now: at(48) });
  assert.deepStrictEqual(planned.map((email) => email.recipientEmail), ['leen@example.test', 'sara@example.test']);
  assert.ok(planned.every((email) => email.periodNumber === 1));
});

test('N5: running again in the same period sends nothing more', () => {
  const sentRecords = recordsFor(plan({ now: at(48) }));
  assert.deepStrictEqual(plan({ now: at(49), sentRecords }), []);
});

test('R9 / A22: 96 hours sends both again', () => {
  const sentRecords = recordsFor(plan({ now: at(48) }));
  const planned = plan({ now: at(96), sentRecords });
  assert.strictEqual(planned.length, 2);
  assert.ok(planned.every((email) => email.periodNumber === 2));
});

test('A24: after an outage, only the latest 48-hour block sends an email', () => {
  const planned = plan({ now: at(150) });
  assert.strictEqual(planned.length, 2);
  assert.ok(planned.every((email) => email.periodNumber === 3));
});

test('R9: a tick restarts the clock', () => {
  const tasks = [{ id: 1, completedAt: at(40) }, { id: 2, completedAt: null }];
  assert.deepStrictEqual(plan({ now: at(87), tasks }), []);
  assert.strictEqual(plan({ now: at(88), tasks }).length, 2);
});

test('R9: a tick followed by an untick gains no time', () => {
  const sentRecords = recordsFor(plan({ now: at(48) }));
  // Ticked at 50 h, then unticked: the clock is back at the start, and period 1 was already emailed.
  assert.deepStrictEqual(plan({ now: at(52), sentRecords }), []);
  // Without an email yet, unticking at 50 h means the warning goes out straight away.
  assert.strictEqual(plan({ now: at(50) }).length, 2);
});

test('N1: a pending chosen person gets no warning; only the learner does', () => {
  const planned = plan({ now: at(48), chosenPerson: { ...confirmed, status: 'pending' } });
  assert.deepStrictEqual(planned.map((email) => email.recipientKind), ['learner']);
});

test('N7 / R9: after the chosen person stops, only the learner gets the email', () => {
  const planned = plan({ now: at(48), chosenPerson: { ...confirmed, status: 'stopped' } });
  assert.deepStrictEqual(planned.map((email) => email.recipientKind), ['learner']);
});

test('A11: the clock stops once every task is done', () => {
  const tasks = [{ id: 1, completedAt: at(1) }];
  assert.deepStrictEqual(plan({ now: at(200), tasks }), []);
});

test('A11: the clock runs only until the deadline', () => {
  const goal = { ...activeGoal, deadline: '2026-12-02' };
  assert.deepStrictEqual(plan({ now: at(48), goal }), []);
});

test('a waiting goal sends no warnings', () => {
  assert.deepStrictEqual(plan({ now: at(200), goal: { ...activeGoal, status: 'waiting', startTime: null } }), []);
});

test('R13: a started goal that ended sends one missed-deadline email to each person, once', () => {
  const ended = { ...activeGoal, status: 'ended' };
  const planned = planMissedDeadlineEmails({ goal: ended, learner, chosenPerson: confirmed, sentRecords: [] });
  assert.deepStrictEqual(planned.map((email) => email.recipientKind), ['learner', 'chosen_person']);
  const again = planMissedDeadlineEmails({ goal: ended, learner, chosenPerson: confirmed, sentRecords: recordsFor(planned) });
  assert.deepStrictEqual(again, []);
});

test('R13: a goal that ended before it started, or was completed, sends no final email', () => {
  const neverStarted = { ...activeGoal, status: 'ended', startTime: null };
  assert.deepStrictEqual(planMissedDeadlineEmails({ goal: neverStarted, learner, chosenPerson: confirmed, sentRecords: [] }), []);
  const completed = { ...activeGoal, status: 'completed' };
  assert.deepStrictEqual(planMissedDeadlineEmails({ goal: completed, learner, chosenPerson: confirmed, sentRecords: [] }), []);
});
