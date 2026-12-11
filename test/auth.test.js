const test = require('node:test');
const assert = require('node:assert');
const { startTestApp, createBrowser, createTestDatabase, signUp } = require('./helpers/test-app');

let testApp;
test.before(async () => { testApp = await startTestApp(); });
test.after(async () => { await testApp.close(); await testApp.database.close(); });

test('R1: a new learner signs up, logs out, and logs back in to the same account', async () => {
  const { browser, email, password } = await signUp(testApp.baseUrl, { name: 'Leen', timeZone: 'Asia/Amman' });
  assert.strictEqual((await browser.get('/api/me')).body.name, 'Leen');

  await browser.post('/api/log-out');
  assert.strictEqual((await browser.get('/api/me')).status, 401);

  const logIn = await browser.post('/api/log-in', { email: email.toUpperCase(), password });
  assert.strictEqual(logIn.status, 200);
  const me = await browser.get('/api/me');
  assert.deepStrictEqual(me.body, { name: 'Leen', email });

  const stored = await testApp.database.query('select time_zone from learner where email = $1', [email]);
  assert.strictEqual(stored.rows[0].time_zone, 'Asia/Amman');
});

test('R1: a wrong password is refused with a plain sentence', async () => {
  const { email } = await signUp(testApp.baseUrl);
  const response = await createBrowser(testApp.baseUrl).post('/api/log-in', { email, password: 'wrong-password' });
  assert.strictEqual(response.status, 401);
  assert.strictEqual(response.body.message, "That email and password didn't match. Try again or reset your password.");
});

test('R1: an unknown email gets the same answer as a wrong password', async () => {
  const response = await createBrowser(testApp.baseUrl).post('/api/log-in', { email: 'nobody@example.test', password: 'whatever1' });
  assert.strictEqual(response.status, 401);
  assert.match(response.body.message, /didn't match/);
});

test('sign-up refuses a taken email, a short password and a missing name', async () => {
  const { email } = await signUp(testApp.baseUrl);
  const browser = createBrowser(testApp.baseUrl);
  const taken = await browser.post('/api/sign-up', { name: 'X', email, password: 'long-enough', timeZone: 'UTC' });
  assert.strictEqual(taken.status, 409);
  assert.strictEqual(taken.body.field, 'email');
  const short = await browser.post('/api/sign-up', { name: 'X', email: 'new1@example.test', password: 'short', timeZone: 'UTC' });
  assert.strictEqual(short.body.field, 'password');
  const noName = await browser.post('/api/sign-up', { name: ' ', email: 'new2@example.test', password: 'long-enough', timeZone: 'UTC' });
  assert.strictEqual(noName.body.field, 'name');
});

test('A19: an unusable timezone from the browser falls back to UTC', async () => {
  const { email } = await signUp(testApp.baseUrl, { timeZone: 'Not/AZone' });
  const stored = await testApp.database.query('select time_zone from learner where email = $1', [email]);
  assert.strictEqual(stored.rows[0].time_zone, 'UTC');
});

test('N8: the database holds no readable password', async () => {
  const { email, password } = await signUp(testApp.baseUrl, { password: 'my-secret-password' });
  const stored = await testApp.database.query('select * from learner where email = $1', [email]);
  assert.ok(!JSON.stringify(stored.rows).includes(password));
  assert.match(stored.rows[0].password_hash, /^\$2[aby]\$/);
});

test('N2: logged in as learner A, opening learner B\'s goal by its address is refused', async () => {
  const learnerB = await signUp(testApp.baseUrl);
  const goal = await learnerB.browser.post('/api/goals', { target: 'B goal', goalType: 'exam', deadline: '2026-12-20' });
  await learnerB.browser.post(`/api/goals/${goal.body.id}/tasks`, { title: 'B task' });
  const taskId = (await learnerB.browser.get(`/api/goals/${goal.body.id}/tasks`)).body.tasks[0].id;

  const learnerA = await signUp(testApp.baseUrl);
  const attempts = [
    await learnerA.browser.get(`/api/goals/${goal.body.id}/tasks`),
    await learnerA.browser.put(`/api/goals/${goal.body.id}`, { target: 'stolen', goalType: 'exam', deadline: '2026-12-20' }),
    await learnerA.browser.post(`/api/goals/${goal.body.id}/abandon`),
    await learnerA.browser.post(`/api/goals/${goal.body.id}/tasks`, { title: 'sneaky' }),
    await learnerA.browser.patch(`/api/tasks/${taskId}`, { title: 'renamed' }),
    await learnerA.browser.delete(`/api/tasks/${taskId}`),
    await learnerA.browser.post(`/api/tasks/${taskId}/tick`),
  ];
  for (const attempt of attempts) {
    assert.strictEqual(attempt.status, 404);
    assert.doesNotMatch(JSON.stringify(attempt.body), /B goal|B task/);
  }
  // Learner A's dashboard shows nothing of B's.
  assert.strictEqual((await learnerA.browser.get('/api/dashboard')).body.state, 'none');
});

test('pages that need a login refuse anyone logged out', async () => {
  const browser = createBrowser(testApp.baseUrl);
  assert.strictEqual((await browser.get('/api/dashboard')).status, 401);
  assert.strictEqual((await browser.post('/api/goals', {})).status, 401);
});

test('the session survives a server restart (sessions live in the database)', async () => {
  const database = await createTestDatabase();
  const first = await startTestApp({ database });
  const learner = await signUp(first.baseUrl, { name: 'Restart' });
  await first.close();

  const second = await startTestApp({ database });
  const sameBrowserNewServer = learner.browser;
  // Point the same cookie at the new server.
  const response = await fetch(`${second.baseUrl}/api/me`, { headers: { cookie: await cookieOf(sameBrowserNewServer, first.baseUrl) } });
  assert.strictEqual(response.status, 200);
  assert.strictEqual((await response.json()).name, 'Restart');
  await second.close();
  await database.close();
});

// Reads the cookie a browser holds by watching one request it makes.
async function cookieOf(browser) {
  const originalFetch = global.fetch;
  let cookie = '';
  global.fetch = async (url, options) => {
    cookie = options.headers.cookie;
    return new Response('{}');
  };
  try { await browser.get('/api/me'); } finally { global.fetch = originalFetch; }
  return cookie;
}

test('R1: a reset link works once and then expires; asking never reveals whether an account exists', async () => {
  const { email } = await signUp(testApp.baseUrl);
  const browser = createBrowser(testApp.baseUrl);

  const forKnown = await browser.post('/api/password-reset/request', { email });
  const forUnknown = await browser.post('/api/password-reset/request', { email: 'nobody-here@example.test' });
  assert.deepStrictEqual(forKnown.body, forUnknown.body);
  assert.strictEqual(forKnown.status, forUnknown.status);

  const resetEmail = testApp.outbox.at(-1);
  assert.strictEqual(resetEmail.to.email, email);
  const linkValue = resetEmail.text.match(/reset=([\w-]+)/)[1];

  const used = await browser.post('/api/password-reset/complete', { linkValue, password: 'brand-new-password' });
  assert.strictEqual(used.status, 200);
  const usedAgain = await browser.post('/api/password-reset/complete', { linkValue, password: 'another-password' });
  assert.strictEqual(usedAgain.status, 400);

  // The new password logs in; the old one doesn't.
  const fresh = createBrowser(testApp.baseUrl);
  assert.strictEqual((await fresh.post('/api/log-in', { email, password: 'brand-new-password' })).status, 200);
  assert.strictEqual((await fresh.post('/api/log-in', { email, password: 'correct-horse' })).status, 401);
});

test('R1: a reset link stops working after an hour', async () => {
  const { email } = await signUp(testApp.baseUrl);
  const browser = createBrowser(testApp.baseUrl);
  await browser.post('/api/password-reset/request', { email });
  const linkValue = testApp.outbox.at(-1).text.match(/reset=([\w-]+)/)[1];
  testApp.clock.advanceHours(1.01);
  const late = await browser.post('/api/password-reset/complete', { linkValue, password: 'brand-new-password' });
  assert.strictEqual(late.status, 400);
  assert.match(late.body.message, /expired/);
});

test('a reset logs out every other session of that learner', async () => {
  const { email, browser: oldDevice } = await signUp(testApp.baseUrl);
  await createBrowser(testApp.baseUrl).post('/api/password-reset/request', { email });
  const linkValue = testApp.outbox.at(-1).text.match(/reset=([\w-]+)/)[1];
  await createBrowser(testApp.baseUrl).post('/api/password-reset/complete', { linkValue, password: 'brand-new-password' });
  assert.strictEqual((await oldDevice.get('/api/me')).status, 401);
});
