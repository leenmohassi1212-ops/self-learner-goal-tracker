// The hourly check end to end, with 48 quiet hours faked by moving the clock — never by waiting.

const test = require('node:test');
const assert = require('node:assert');
const { startTestApp, createBrowser, createGoalWithTasks } = require('./helpers/test-app');

let testApp;
test.before(async () => { testApp = await startTestApp(); });
test.after(async () => { await testApp.close(); await testApp.database.close(); });
test.beforeEach(async () => {
  testApp.clock.set('2026-12-01T09:00:00Z');
  testApp.emailBehaviour.fail = false;
  // Each test starts with no goals, so earlier tests' goals don't send emails here.
  await testApp.database.query('delete from goal');
  testApp.outbox.length = 0;
});

const key = { authorization: 'Bearer test-hourly-key' };
const runCheck = () => createBrowser(testApp.baseUrl).post('/api/hourly-check', {}, key);
const sentTo = () => testApp.outbox.map((email) => email.to.email).sort();

function quietly(work) {
  const original = console.error;
  const originalLog = console.log;
  console.error = () => {};
  console.log = () => {};
  return work().finally(() => { console.error = original; console.log = originalLog; });
}

test('N12: calling the check without the secret key is refused and sends nothing', async () => {
  await createGoalWithTasks(testApp);
  testApp.clock.advanceHours(50);
  testApp.outbox.length = 0;
  const noKey = await createBrowser(testApp.baseUrl).post('/api/hourly-check');
  const wrongKey = await createBrowser(testApp.baseUrl).post('/api/hourly-check', {}, { authorization: 'Bearer nope' });
  assert.strictEqual(noKey.status, 401);
  assert.strictEqual(wrongKey.status, 401);
  assert.strictEqual(testApp.outbox.length, 0);
});

test('R9 / N5: 48 quiet hours email both people once, even if the check runs twice', async () => {
  const learner = await createGoalWithTasks(testApp, { personEmail: 'sara@example.test' });
  testApp.outbox.length = 0;
  testApp.clock.advanceHours(47);
  await quietly(runCheck);
  assert.deepStrictEqual(sentTo(), []);

  testApp.clock.advanceHours(1);
  await quietly(runCheck);
  await quietly(runCheck);
  assert.deepStrictEqual(sentTo(), [learner.email, 'sara@example.test'].sort());

  const toSara = testApp.outbox.find((email) => email.to.email === 'sara@example.test');
  // N6: no task names. N7: a stop link. N3: the estimate.
  assert.doesNotMatch(toSara.text, /Task 1|Task 2|Task 3/);
  assert.ok(toSara.text.includes(`/chosen-person.html?link=${learner.linkValue}`));
  assert.match(toSara.text, /\(estimate\)/);
  assert.match(toSara.text, /2 days/);
});

test('A22: another email goes out at 96 hours', async () => {
  await createGoalWithTasks(testApp);
  testApp.outbox.length = 0;
  testApp.clock.advanceHours(48);
  await quietly(runCheck);
  testApp.clock.advanceHours(48);
  await quietly(runCheck);
  assert.strictEqual(testApp.outbox.length, 4);
});

test('N1: a pending chosen person receives only the confirmation email, whatever happens', async () => {
  const learner = await createGoalWithTasks(testApp, { confirm: false });
  testApp.clock.advanceHours(200);
  await quietly(runCheck);
  const toSara = testApp.outbox.filter((email) => email.to.email === 'sara@example.test');
  assert.strictEqual(toSara.length, 1);
  assert.match(toSara[0].subject, /picked you/);
  // A waiting goal warns nobody, not even the learner.
  assert.strictEqual(testApp.outbox.filter((email) => email.to.email === learner.email).length, 0);
});

test('N7: after the chosen person stops, only the learner is emailed', async () => {
  const learner = await createGoalWithTasks(testApp);
  await createBrowser(testApp.baseUrl).post(`/api/chosen-person/${learner.linkValue}/stop`);
  testApp.outbox.length = 0;
  testApp.clock.advanceHours(48);
  await quietly(runCheck);
  assert.deepStrictEqual(sentTo(), [learner.email]);
});

test('N5: someone chosen by two learners gets both learners\' emails', async () => {
  const first = await createGoalWithTasks(testApp, { personEmail: 'shared@example.test' });
  const second = await createGoalWithTasks(testApp, { personEmail: 'shared@example.test' });
  testApp.outbox.length = 0;
  testApp.clock.advanceHours(48);
  await quietly(runCheck);
  assert.deepStrictEqual(sentTo(), [first.email, second.email, 'shared@example.test', 'shared@example.test'].sort());
});

test('a failed send writes no record, so the next hourly run retries', async () => {
  await createGoalWithTasks(testApp);
  testApp.outbox.length = 0;
  testApp.clock.advanceHours(48);
  testApp.emailBehaviour.fail = true;
  const failed = await quietly(runCheck);
  assert.strictEqual(failed.body.failures, 2);
  const records = await testApp.database.query('select count(*)::int as count from email_record');
  assert.strictEqual(records.rows[0].count, 0);

  testApp.emailBehaviour.fail = false;
  testApp.clock.advanceHours(1);
  await quietly(runCheck);
  assert.strictEqual(testApp.outbox.length, 2);
});

test('one learner\'s failure doesn\'t stop the check for the others', async () => {
  const broken = await createGoalWithTasks(testApp);
  const healthy = await createGoalWithTasks(testApp);
  // Break the first learner's goal so loading its tasks fails.
  await testApp.database.query(`update learner set time_zone = 'Broken/Zone' where email = $1`, [broken.email]);
  testApp.outbox.length = 0;
  testApp.clock.advanceHours(48);
  const response = await quietly(runCheck);
  assert.ok(response.body.failures >= 1);
  assert.ok(sentTo().includes(healthy.email));
});

test('R13: a missed deadline ends the goal and sends each person the email once, even if the check runs twice', async () => {
  const learner = await createGoalWithTasks(testApp, { deadline: '2026-12-03' });
  await learner.browser.post(`/api/tasks/${learner.taskIds[0]}/tick`);
  testApp.outbox.length = 0;
  // Midnight at the end of 3 December, UTC.
  testApp.clock.set('2026-12-04T00:30:00Z');
  await quietly(runCheck);
  await quietly(runCheck);
  const finalEmails = testApp.outbox.filter((email) => /deadline/.test(email.subject));
  assert.deepStrictEqual(finalEmails.map((email) => email.to.email).sort(), [learner.email, 'sara@example.test'].sort());
  assert.match(finalEmails.find((email) => email.to.email === learner.email).text, /2 of 3 tasks left/);

  const dashboard = (await learner.browser.get('/api/dashboard')).body;
  assert.strictEqual(dashboard.state, 'ended');
  assert.strictEqual(dashboard.finalEmailSent, true);

  // No more warnings about the old goal.
  testApp.outbox.length = 0;
  testApp.clock.advanceHours(100);
  await quietly(runCheck);
  assert.strictEqual(testApp.outbox.length, 0);
});

test('R13: the deadline is read in the learner\'s timezone', async () => {
  // Amman is UTC+3: the end of 3 December there is 21:00 UTC.
  const learner = await createGoalWithTasks(testApp, { deadline: '2026-12-03', timeZone: 'Asia/Amman' });
  testApp.outbox.length = 0;
  testApp.clock.set('2026-12-03T20:30:00Z');
  await quietly(runCheck);
  assert.strictEqual((await learner.browser.get('/api/dashboard')).body.state, 'active');
  testApp.clock.set('2026-12-03T21:30:00Z');
  await quietly(runCheck);
  assert.strictEqual((await learner.browser.get('/api/dashboard')).body.state, 'ended');
});

test('R13: a goal the dashboard already ended still gets its missed-deadline email from the next check', async () => {
  const learner = await createGoalWithTasks(testApp, { deadline: '2026-12-02' });
  testApp.clock.set('2026-12-03T05:00:00Z');
  assert.strictEqual((await learner.browser.get('/api/dashboard')).body.state, 'ended');
  testApp.outbox.length = 0;
  await quietly(runCheck);
  assert.strictEqual(testApp.outbox.filter((email) => /deadline/.test(email.subject)).length, 2);
});

test('R13: a completed goal sends no email', async () => {
  const learner = await createGoalWithTasks(testApp, { taskTitles: ['Only'], deadline: '2026-12-03' });
  await learner.browser.post(`/api/tasks/${learner.taskIds[0]}/tick`, { confirmCompletion: true });
  testApp.outbox.length = 0;
  testApp.clock.set('2026-12-10T00:00:00Z');
  await quietly(runCheck);
  assert.strictEqual(testApp.outbox.length, 0);
});
