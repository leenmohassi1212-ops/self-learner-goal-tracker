const test = require('node:test');
const assert = require('node:assert');
const { startTestApp, createBrowser, signUp, createGoalWithTasks } = require('./helpers/test-app');

let testApp;
test.before(async () => { testApp = await startTestApp(); });
test.after(async () => { await testApp.close(); await testApp.database.close(); });
test.beforeEach(() => testApp.clock.set('2026-12-01T09:00:00Z'));

test('R2: "AWS exam on a set date" and "finish a React course in four weeks" both save', async () => {
  const first = await signUp(testApp.baseUrl);
  const exam = await first.browser.post('/api/goals', { target: 'AWS exam', goalType: 'exam', deadline: '2026-12-20', careerNote: 'cloud' });
  assert.strictEqual(exam.status, 201);
  const second = await signUp(testApp.baseUrl);
  const course = await second.browser.post('/api/goals', { target: 'Finish a React course', goalType: 'self_set', deadline: '2026-12-29' });
  assert.strictEqual(course.status, 201);
  const current = await first.browser.get('/api/goals/current');
  assert.strictEqual(current.body.goal.target, 'AWS exam');
  assert.strictEqual(current.body.goal.deadline, '2026-12-20');
  assert.strictEqual(current.body.careerNote, 'cloud');
});

test('R2: a second active or waiting goal is refused', async () => {
  const { browser } = await signUp(testApp.baseUrl);
  await browser.post('/api/goals', { target: 'One', goalType: 'exam', deadline: '2026-12-20' });
  const second = await browser.post('/api/goals', { target: 'Two', goalType: 'exam', deadline: '2026-12-20' });
  assert.strictEqual(second.status, 409);
  assert.match(second.body.message, /already have a goal/);
});

test('a deadline in the past is refused', async () => {
  const { browser } = await signUp(testApp.baseUrl);
  const response = await browser.post('/api/goals', { target: 'Late', goalType: 'exam', deadline: '2026-11-30' });
  assert.strictEqual(response.status, 400);
  assert.strictEqual(response.body.field, 'deadline');
});

test('R13: a waiting goal can be edited and abandoned (marked ended)', async () => {
  const { browser } = await signUp(testApp.baseUrl);
  const { body } = await browser.post('/api/goals', { target: 'Draft', goalType: 'exam', deadline: '2026-12-20' });
  const edited = await browser.put(`/api/goals/${body.id}`, { target: 'Better draft', goalType: 'self_set', deadline: '2026-12-25' });
  assert.strictEqual(edited.status, 200);
  assert.strictEqual((await browser.get('/api/goals/current')).body.goal.deadline, '2026-12-25');
  assert.strictEqual((await browser.post(`/api/goals/${body.id}/abandon`)).status, 200);
  assert.strictEqual((await browser.get('/api/dashboard')).body.state, 'ended');
  // A new goal can now be created.
  assert.strictEqual((await browser.post('/api/goals', { target: 'Next', goalType: 'exam', deadline: '2026-12-20' })).status, 201);
});

test('N11 / R13: a started goal can\'t move its deadline or be ended early', async () => {
  const { browser, goalId } = await createGoalWithTasks(testApp);
  const moved = await browser.put(`/api/goals/${goalId}`, { target: 'Pass AWS Cloud Practitioner', goalType: 'exam', deadline: '2026-12-30' });
  assert.strictEqual(moved.status, 409);
  const abandoned = await browser.post(`/api/goals/${goalId}/abandon`);
  assert.strictEqual(abandoned.status, 409);
  assert.match(abandoned.body.message, /can't be ended early/);
  // The career note is still editable.
  const note = await browser.put(`/api/goals/${goalId}`, { target: 'Pass AWS Cloud Practitioner', goalType: 'exam', deadline: '2026-12-21', careerNote: 'devops' });
  assert.strictEqual(note.status, 200);
});

test('R13: if the deadline passes while waiting, the goal ends by itself and its confirm link stops working', async () => {
  const { browser, linkValue } = await createGoalWithTasks(testApp, { deadline: '2026-12-02', confirm: false });
  testApp.clock.set('2026-12-03T00:00:00Z');
  assert.strictEqual((await browser.get('/api/dashboard')).body.state, 'ended');
  const confirm = await createBrowser(testApp.baseUrl).post(`/api/chosen-person/${linkValue}/confirm`);
  assert.strictEqual(confirm.body.state, 'inactive');
});

test('R3: tasks can be added, edited and reordered, and the order is still there after logging back in', async () => {
  const { browser, email, password } = await signUp(testApp.baseUrl);
  const { body: goal } = await browser.post('/api/goals', { target: 'G', goalType: 'exam', deadline: '2026-12-20' });
  const ids = [];
  for (const title of ['A', 'B', 'C']) ids.push((await browser.post(`/api/goals/${goal.id}/tasks`, { title })).body.id);
  await browser.patch(`/api/tasks/${ids[1]}`, { title: 'B, edited' });
  await browser.put(`/api/goals/${goal.id}/task-order`, { taskIds: [ids[2], ids[0], ids[1]] });

  await browser.post('/api/log-out');
  await browser.post('/api/log-in', { email, password });
  const titles = (await browser.get(`/api/goals/${goal.id}/tasks`)).body.tasks.map((task) => task.title);
  assert.deepStrictEqual(titles, ['C', 'A', 'B, edited']);
});

test('R3: deleting a task after the goal starts is refused', async () => {
  const { browser, taskIds } = await createGoalWithTasks(testApp);
  const response = await browser.delete(`/api/tasks/${taskIds[0]}`);
  assert.strictEqual(response.status, 409);
  assert.strictEqual(response.body.message, "Tasks are locked once the goal starts — that's the deal.");
});

test('R8: the last task can\'t be deleted while a request is out; before that, tasks can be deleted', async () => {
  const { browser, taskIds } = await createGoalWithTasks(testApp, { taskTitles: ['Only', 'Second'], confirm: false });
  assert.strictEqual((await browser.delete(`/api/tasks/${taskIds[1]}`)).status, 200);
  const last = await browser.delete(`/api/tasks/${taskIds[0]}`);
  assert.strictEqual(last.status, 409);
  assert.strictEqual(last.body.message, 'The request Sara got promised at least one task.');
});

test('A20: ticking is refused while the goal is waiting', async () => {
  const { browser, taskIds } = await createGoalWithTasks(testApp, { confirm: false });
  const response = await browser.post(`/api/tasks/${taskIds[0]}/tick`);
  assert.strictEqual(response.status, 409);
  assert.match(response.body.message, /once Sara confirms/);
});

test('R4: ticking records the exact time and progress changes at once; unticking clears it', async () => {
  const { browser, goalId, taskIds } = await createGoalWithTasks(testApp);
  testApp.clock.set('2026-12-01T15:30:00Z');
  await browser.post(`/api/tasks/${taskIds[0]}/tick`);
  const tasks = (await browser.get(`/api/goals/${goalId}/tasks`)).body.tasks;
  assert.strictEqual(new Date(tasks[0].completedAt).toISOString(), '2026-12-01T15:30:00.000Z');
  const dashboard = (await browser.get('/api/dashboard')).body;
  assert.strictEqual(dashboard.progress.doneTasks, 1);
  assert.strictEqual(dashboard.progress.clock.hoursSinceLastTask, 0);

  testApp.clock.set('2026-12-01T20:30:00Z');
  await browser.post(`/api/tasks/${taskIds[0]}/untick`);
  const after = (await browser.get('/api/dashboard')).body;
  assert.strictEqual(after.progress.doneTasks, 0);
  // The clock is back at the goal's start (09:00), not the tick (15:30).
  assert.strictEqual(after.progress.clock.hoursSinceLastTask, 11);
});

test('ticking works when the browser sends no body at all, as "Mark as done" does', async () => {
  const { browser, taskIds } = await createGoalWithTasks(testApp, { taskTitles: ['A', 'B'] });
  const cookie = await new Promise((resolve) => {
    const originalFetch = global.fetch;
    global.fetch = async (url, options) => { resolve(options.headers.cookie); global.fetch = originalFetch; return new Response('{}'); };
    browser.get('/api/me');
  });
  const response = await fetch(`${testApp.baseUrl}/api/tasks/${taskIds[0]}/tick`, { method: 'POST', headers: { cookie } });
  assert.strictEqual(response.status, 200);
  const last = await fetch(`${testApp.baseUrl}/api/tasks/${taskIds[1]}/tick`, { method: 'POST', headers: { cookie } });
  assert.strictEqual(last.status, 409);
  assert.strictEqual((await last.json()).needsConfirmation, true);
});

test('N4: a completion time sent by the learner is ignored', async () => {
  const { browser, goalId, taskIds } = await createGoalWithTasks(testApp);
  testApp.clock.set('2026-12-02T10:00:00Z');
  await browser.post(`/api/tasks/${taskIds[0]}/tick`, { completedAt: '2026-11-01T00:00:00Z' });
  const tasks = (await browser.get(`/api/goals/${goalId}/tasks`)).body.tasks;
  assert.strictEqual(new Date(tasks[0].completedAt).toISOString(), '2026-12-02T10:00:00.000Z');
});

test('R7: ticking the next step moves it on; a picked task stays until ticked or changed', async () => {
  const { browser, goalId, taskIds } = await createGoalWithTasks(testApp);
  assert.strictEqual((await browser.get('/api/dashboard')).body.nextStep.id, taskIds[0]);
  await browser.post(`/api/tasks/${taskIds[0]}/tick`);
  assert.strictEqual((await browser.get('/api/dashboard')).body.nextStep.id, taskIds[1]);
  await browser.post(`/api/goals/${goalId}/next-step`, { taskId: taskIds[2] });
  assert.strictEqual((await browser.get('/api/dashboard')).body.nextStep.id, taskIds[2]);
  await browser.post(`/api/tasks/${taskIds[2]}/tick`);
  assert.strictEqual((await browser.get('/api/dashboard')).body.nextStep.id, taskIds[1]);
});

test('R13: the last tick asks for confirmation, completes the goal, and can\'t be unticked', async () => {
  const { browser, taskIds } = await createGoalWithTasks(testApp, { taskTitles: ['A', 'B'] });
  await browser.post(`/api/tasks/${taskIds[0]}/tick`);
  const unconfirmed = await browser.post(`/api/tasks/${taskIds[1]}/tick`);
  assert.strictEqual(unconfirmed.status, 409);
  assert.strictEqual(unconfirmed.body.needsConfirmation, true);
  assert.strictEqual(unconfirmed.body.message, 'This completes your goal — sure?');

  const confirmed = await browser.post(`/api/tasks/${taskIds[1]}/tick`, { confirmCompletion: true });
  assert.strictEqual(confirmed.body.goalCompleted, true);
  const dashboard = (await browser.get('/api/dashboard')).body;
  assert.strictEqual(dashboard.state, 'completed');
  assert.strictEqual(dashboard.progress.doneTasks, 2);

  const untick = await browser.post(`/api/tasks/${taskIds[0]}/untick`);
  assert.strictEqual(untick.status, 409);
  assert.match(untick.body.message, /completed goal is final/);
  // A new goal can be created afterwards.
  assert.strictEqual((await browser.post('/api/goals', { target: 'Next', goalType: 'exam', deadline: '2026-12-20' })).status, 201);
  assert.strictEqual((await browser.get('/api/dashboard')).body.state, 'waiting');
});

test('reordering keeps ticked tasks in their stored place, so unticking puts a task back', async () => {
  const { browser, goalId, taskIds } = await createGoalWithTasks(testApp, { taskTitles: ['A', 'B', 'C', 'D'] });
  await browser.post(`/api/tasks/${taskIds[1]}/tick`);
  // To-do order A, C, D becomes D, A, C.
  await browser.put(`/api/goals/${goalId}/task-order`, { taskIds: [taskIds[3], taskIds[0], taskIds[2]] });
  await browser.post(`/api/tasks/${taskIds[1]}/untick`);
  const titles = (await browser.get(`/api/goals/${goalId}/tasks`)).body.tasks.map((task) => task.title);
  assert.deepStrictEqual(titles, ['D', 'B', 'A', 'C']);
});
