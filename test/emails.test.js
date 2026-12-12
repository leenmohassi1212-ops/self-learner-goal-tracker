const test = require('node:test');
const assert = require('node:assert');
const emails = require('../server/emails');

const stopUrl = 'https://goal-tracker.test/chosen-person.html?link=abc';

test('N6 / N3 / N7: the chosen person\'s warning has only the allowed facts, an estimate, and a stop link', () => {
  const email = emails.warningToChosenPerson({
    learnerName: 'Leen',
    goalTarget: 'Pass AWS Cloud Practitioner',
    deadline: '2026-12-31',
    hoursSinceLastTask: 52,
    hasTickedTask: true,
    riskLabel: 'At risk',
    stopUrl,
  });
  for (const part of [email.text, email.html]) {
    assert.match(part, /Leen/);
    assert.match(part, /Pass AWS Cloud Practitioner/);
    assert.match(part, /31 December 2026/);
    assert.match(part, /2 days and 4 hours/);
    assert.match(part, /At risk \(estimate\)/);
    assert.ok(part.includes(stopUrl));
  }
});

test('N6: the chosen person\'s emails never take task names or account details as input', () => {
  // The functions accept no task or email fields, so they cannot leak them.
  const email = emails.warningToChosenPerson({
    learnerName: 'Leen', goalTarget: 'Goal', deadline: '2026-12-31', hoursSinceLastTask: 48, hasTickedTask: true,
    riskLabel: 'High risk', stopUrl, taskTitles: ['Read chapter 3 · IAM basics'], learnerEmail: 'leen@example.test',
  });
  assert.doesNotMatch(email.text, /IAM basics|leen@example\.test/);
});

test('N3: the learner\'s warning calls the risk an estimate', () => {
  const email = emails.warningToLearner({
    learnerName: 'Leen', goalTarget: 'Goal', hoursSinceLastTask: 48, hasTickedTask: true,
    riskLabel: 'On track', chosenPersonName: 'Sara', dashboardUrl: 'https://goal-tracker.test/dashboard.html',
  });
  assert.match(email.text, /On track \(estimate\)/);
  assert.match(email.text, /Sara got an email too/);
});

test('R8: the confirmation request states the deadline', () => {
  const email = emails.confirmationRequest({
    personName: 'Sara', learnerName: 'Leen', goalTarget: 'Goal', deadline: '2026-12-31', pageUrl: 'https://goal-tracker.test/chosen-person.html?link=abc',
  });
  assert.match(email.text, /31 December 2026/);
});

test('the plain-text version holds no HTML', () => {
  const email = emails.warningToChosenPerson({
    learnerName: 'Leen', goalTarget: 'Goal', deadline: '2026-12-31', hoursSinceLastTask: 48, hasTickedTask: true, riskLabel: 'At risk', stopUrl,
  });
  assert.doesNotMatch(email.text, /<a |<p|style=/);
  assert.strictEqual(email.text.split(stopUrl).length - 1, 1);
});

test('N7: the missed-deadline email to the chosen person also has a stop link', () => {
  const email = emails.missedDeadlineToChosenPerson({ learnerName: 'Leen', goalTarget: 'Goal', deadline: '2026-12-31', stopUrl });
  assert.ok(email.text.includes(stopUrl));
  assert.ok(email.html.includes(stopUrl));
});

test('names are escaped in the HTML email', () => {
  const email = emails.confirmationRequest({
    learnerName: '<b>Leen</b>', goalTarget: 'Goal', deadline: '2026-12-31', pageUrl: 'https://goal-tracker.test/x',
  });
  assert.ok(!email.html.includes('<b>Leen</b>'));
});

test('A24: time since the last task reads naturally', () => {
  assert.strictEqual(emails.formatHours(48), '2 days');
  assert.strictEqual(emails.formatHours(49), '2 days and 1 hour');
  assert.strictEqual(emails.formatHours(5), '5 hours');
});

test("the request uses the owner's wording, greets the person and keeps the link", () => {
  const email = emails.confirmationRequest({
    personName: 'Sara', learnerName: 'Leen', goalTarget: 'Goal', deadline: '2026-12-31', pageUrl: 'https://goal-tracker.test/chosen-person.html?link=abc',
  });
  assert.match(email.text, /^Hi Sara,/);
  assert.match(email.text, /selected by Leen to be their accountability partner/);
  assert.match(email.text, /48 hours without finishing a task/);
  assert.ok(email.text.includes('https://goal-tracker.test/chosen-person.html?link=abc'));
  assert.match(email.text, /Best regards,\nGoal Tracker Team$/);
});
