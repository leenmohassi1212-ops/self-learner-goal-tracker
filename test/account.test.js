const test = require('node:test');
const assert = require('node:assert');
const { startTestApp, createBrowser, signUp } = require('./helpers/test-app');

let testApp;
test.before(async () => { testApp = await startTestApp(); });
test.after(async () => { await testApp.close(); await testApp.database.close(); });

test('settings: a new account starts light with no phone number', async () => {
  const { browser, email } = await signUp(testApp.baseUrl, { name: 'Leen' });
  const account = await browser.get('/api/account');
  assert.deepStrictEqual(account.body, { name: 'Leen', email, phoneNumber: null, theme: 'light' });
  assert.strictEqual((await browser.get('/api/dashboard')).body.learner.theme, 'light');
});

test('settings: the theme choice is saved to the account and shows on the dashboard', async () => {
  const { browser, email, password } = await signUp(testApp.baseUrl);
  assert.strictEqual((await browser.put('/api/account/theme', { theme: 'dark' })).status, 200);

  // A second device logging in gets the same choice.
  const other = createBrowser(testApp.baseUrl);
  await other.post('/api/log-in', { email, password });
  assert.strictEqual((await other.get('/api/dashboard')).body.learner.theme, 'dark');

  const wrong = await browser.put('/api/account/theme', { theme: 'purple' });
  assert.strictEqual(wrong.status, 400);
  assert.strictEqual((await browser.get('/api/account')).body.theme, 'dark');
});

test('settings: a phone number is optional, tidied, checked and can be removed', async () => {
  const { browser } = await signUp(testApp.baseUrl);
  const saved = await browser.put('/api/account/phone', { phoneNumber: ' +962 (79) 123-4567 ' });
  assert.strictEqual(saved.status, 200);
  assert.strictEqual((await browser.get('/api/account')).body.phoneNumber, '+962791234567');

  for (const bad of ['12345', 'call me', '+1234567890123456', '079-ABC-4567']) {
    const refused = await browser.put('/api/account/phone', { phoneNumber: bad });
    assert.strictEqual(refused.status, 400, bad);
    assert.strictEqual(refused.body.field, 'phoneNumber');
  }
  assert.strictEqual((await browser.get('/api/account')).body.phoneNumber, '+962791234567');

  await browser.put('/api/account/phone', { phoneNumber: '' });
  assert.strictEqual((await browser.get('/api/account')).body.phoneNumber, null);
});

test('settings: changing the email needs the current password, then the new email logs in', async () => {
  const { browser, email, password } = await signUp(testApp.baseUrl);

  const noPassword = await browser.put('/api/account/email', { email: 'new-leen@example.test', password: 'wrong-password' });
  assert.strictEqual(noPassword.status, 400);
  assert.strictEqual(noPassword.body.field, 'password');
  assert.strictEqual((await browser.get('/api/account')).body.email, email);

  const changed = await browser.put('/api/account/email', { email: ' New-Leen@Example.test ', password });
  assert.strictEqual(changed.status, 200);
  assert.strictEqual((await browser.get('/api/account')).body.email, 'new-leen@example.test');

  await browser.post('/api/log-out');
  assert.strictEqual((await browser.post('/api/log-in', { email, password })).status, 401);
  assert.strictEqual((await browser.post('/api/log-in', { email: 'new-leen@example.test', password })).status, 200);
});

test('settings: an email change refuses a bad, unchanged or taken address', async () => {
  const first = await signUp(testApp.baseUrl);
  const second = await signUp(testApp.baseUrl);

  const bad = await second.browser.put('/api/account/email', { email: 'not-an-email', password: second.password });
  assert.strictEqual(bad.body.field, 'email');
  const same = await second.browser.put('/api/account/email', { email: second.email, password: second.password });
  assert.strictEqual(same.status, 400);
  assert.match(same.body.message, /already your email/);
  const taken = await second.browser.put('/api/account/email', { email: first.email.toUpperCase(), password: second.password });
  assert.strictEqual(taken.status, 409);
  assert.strictEqual(taken.body.field, 'email');
  assert.strictEqual((await second.browser.get('/api/account')).body.email, second.email);
});

test('settings: an email change logs out other devices but keeps this one logged in', async () => {
  const { browser, email, password } = await signUp(testApp.baseUrl);
  const otherDevice = createBrowser(testApp.baseUrl);
  await otherDevice.post('/api/log-in', { email, password });
  assert.strictEqual((await otherDevice.get('/api/account')).status, 200);

  await browser.put('/api/account/email', { email: `moved-${Date.now()}@example.test`, password });
  assert.strictEqual((await browser.get('/api/account')).status, 200);
  assert.strictEqual((await otherDevice.get('/api/account')).status, 401);
});

test('settings: every account address refuses anyone logged out', async () => {
  const stranger = createBrowser(testApp.baseUrl);
  assert.strictEqual((await stranger.get('/api/account')).status, 401);
  assert.strictEqual((await stranger.put('/api/account/theme', { theme: 'dark' })).status, 401);
  assert.strictEqual((await stranger.put('/api/account/phone', { phoneNumber: '+962791234567' })).status, 401);
  assert.strictEqual((await stranger.put('/api/account/email', { email: 'x@example.test', password: 'whatever1' })).status, 401);
});
