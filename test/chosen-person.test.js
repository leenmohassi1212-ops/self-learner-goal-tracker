const test = require('node:test');
const assert = require('node:assert');
const { startTestApp, createBrowser, signUp, createGoalWithTasks } = require('./helpers/test-app');

let testApp;
test.before(async () => { testApp = await startTestApp(); });
test.after(async () => { await testApp.close(); await testApp.database.close(); });
test.beforeEach(() => {
  testApp.clock.set('2026-12-01T09:00:00Z');
  testApp.emailBehaviour.fail = false;
});

const stranger = () => createBrowser(testApp.baseUrl);

test('R8: naming the learner\'s own account address is refused', async () => {
  const { browser, email } = await signUp(testApp.baseUrl);
  const { body: goal } = await browser.post('/api/goals', { target: 'G', goalType: 'exam', deadline: '2026-12-20' });
  await browser.post(`/api/goals/${goal.id}/tasks`, { title: 'T' });
  const response = await browser.post(`/api/goals/${goal.id}/chosen-person`, { name: 'Me', email: email.toUpperCase() });
  assert.strictEqual(response.status, 400);
  assert.strictEqual(response.body.message, "Your chosen person can't be you — pick someone who'll notice.");
});

test('R8: no confirmation request is sent while the goal has no tasks', async () => {
  const { browser } = await signUp(testApp.baseUrl);
  const { body: goal } = await browser.post('/api/goals', { target: 'G', goalType: 'exam', deadline: '2026-12-20' });
  const before = testApp.outbox.length;
  const response = await browser.post(`/api/goals/${goal.id}/chosen-person`, { name: 'Sara', email: 'sara@example.test' });
  assert.strictEqual(response.status, 409);
  assert.strictEqual(response.body.needsTasks, true);
  assert.strictEqual(testApp.outbox.length, before);
});

test('R8: the request shows the deadline and the person stays pending until they confirm', async () => {
  const { browser, linkValue } = await createGoalWithTasks(testApp, { confirm: false, deadline: '2026-12-31' });
  const request = testApp.outbox.at(-1);
  assert.strictEqual(request.to.email, 'sara@example.test');
  assert.match(request.text, /31 December 2026/);
  assert.ok(request.text.includes(`/chosen-person.html?link=${linkValue}`));

  assert.strictEqual((await browser.get('/api/dashboard')).body.chosenPerson.status, 'pending');
  assert.strictEqual((await browser.get('/api/dashboard')).body.state, 'waiting');

  const page = await stranger().get(`/api/chosen-person/${linkValue}`);
  assert.deepStrictEqual(page.body, { state: 'request', learnerName: 'Leen', goalTarget: 'Pass AWS Cloud Practitioner', deadline: '2026-12-31' });
});

test('A17: confirming starts the goal at that moment — the plan and the 48-hour clock both', async () => {
  const { browser, linkValue } = await createGoalWithTasks(testApp, { confirm: false });
  testApp.clock.set('2026-12-02T14:00:00Z');
  const confirmed = await stranger().post(`/api/chosen-person/${linkValue}/confirm`);
  assert.strictEqual(confirmed.body.state, 'confirmed');
  const dashboard = (await browser.get('/api/dashboard')).body;
  assert.strictEqual(dashboard.state, 'active');
  assert.strictEqual(new Date(dashboard.goal.startTime).toISOString(), '2026-12-02T14:00:00.000Z');
  assert.strictEqual(dashboard.progress.clock.hoursSinceLastTask, 0);
});

test('R8: if nobody confirms, the learner can name someone else, who starts at pending; the old link stops working', async () => {
  const { browser, goalId, linkValue } = await createGoalWithTasks(testApp, { confirm: false });
  const replaced = await browser.post(`/api/goals/${goalId}/chosen-person`, { name: 'Omar', email: 'omar@example.test' });
  assert.strictEqual(replaced.status, 200);
  assert.deepStrictEqual((await browser.get('/api/dashboard')).body.chosenPerson, { name: 'Omar', email: 'omar@example.test', status: 'pending' });
  assert.strictEqual((await stranger().get(`/api/chosen-person/${linkValue}`)).body.state, 'inactive');
});

test('R8: after the goal starts, replacing a chosen person is refused unless they stopped', async () => {
  const { browser, goalId, linkValue } = await createGoalWithTasks(testApp);
  const refused = await browser.post(`/api/goals/${goalId}/chosen-person`, { name: 'Omar', email: 'omar@example.test' });
  assert.strictEqual(refused.status, 409);

  await stranger().post(`/api/chosen-person/${linkValue}/stop`);
  const allowed = await browser.post(`/api/goals/${goalId}/chosen-person`, { name: 'Omar', email: 'omar@example.test' });
  assert.strictEqual(allowed.status, 200);
  const dashboard = (await browser.get('/api/dashboard')).body;
  assert.strictEqual(dashboard.chosenPerson.status, 'pending');
  // The goal keeps running while the replacement is pending.
  assert.strictEqual(dashboard.state, 'active');

  const omarLink = (await testApp.database.query('select link_value from chosen_person where goal_id = $1', [goalId])).rows[0].link_value;
  const startBefore = dashboard.goal.startTime;
  testApp.clock.advanceHours(5);
  await stranger().post(`/api/chosen-person/${omarLink}/confirm`);
  assert.strictEqual((await browser.get('/api/dashboard')).body.goal.startTime, startBefore);
});

test('N7: after clicking stop, the learner can see they stopped', async () => {
  const { browser, linkValue } = await createGoalWithTasks(testApp);
  const stopped = await stranger().post(`/api/chosen-person/${linkValue}/stop`);
  assert.strictEqual(stopped.body.state, 'stopped');
  assert.strictEqual((await browser.get('/api/dashboard')).body.chosenPerson.status, 'stopped');
  assert.strictEqual((await stranger().get(`/api/chosen-person/${linkValue}`)).body.state, 'stopped');
});

test('R13: a confirm link on an ended goal is refused', async () => {
  const { browser, goalId, linkValue } = await createGoalWithTasks(testApp, { confirm: false });
  await browser.post(`/api/goals/${goalId}/abandon`);
  const answer = await stranger().post(`/api/chosen-person/${linkValue}/confirm`);
  assert.deepStrictEqual(answer.body, { state: 'inactive' });
});

test('an unknown link shows the inactive state', async () => {
  assert.deepStrictEqual((await stranger().get('/api/chosen-person/not-a-real-link-value-at-all')).body, { state: 'inactive' });
});

test('a failed confirmation email changes nothing and says so plainly', async () => {
  const { browser } = await signUp(testApp.baseUrl);
  const { body: goal } = await browser.post('/api/goals', { target: 'G', goalType: 'exam', deadline: '2026-12-20' });
  await browser.post(`/api/goals/${goal.id}/tasks`, { title: 'T' });
  testApp.emailBehaviour.fail = true;
  const original = console.error;
  console.error = () => {};
  const response = await browser.post(`/api/goals/${goal.id}/chosen-person`, { name: 'Sara', email: 'sara@example.test' });
  console.error = original;
  assert.strictEqual(response.status, 502);
  assert.strictEqual(response.body.message, "The email didn't go out. Nothing was lost — try again.");
  assert.strictEqual((await browser.get('/api/dashboard')).body.chosenPerson, null);
});
