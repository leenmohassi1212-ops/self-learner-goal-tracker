const test = require('node:test');
const assert = require('node:assert');
const { createMailjetSender, createBrevoSender } = require('../server/email-sender');

const email = { to: { email: 'person@example.test', name: 'Sara' }, subject: 'Hello', text: 'Plain', html: '<p>Rich</p>' };

function fakeFetch(status, answer) {
  const calls = [];
  const fetchImplementation = async (url, options) => {
    calls.push({ url, options });
    return { ok: status >= 200 && status < 300, status, json: async () => answer };
  };
  return { calls, fetchImplementation };
}

const keys = { apiKey: 'public-key', secretKey: 'secret-key', senderAddress: 'owner@example.test' };

test('Mailjet: sends one message with both text and HTML, signed with the two keys', async () => {
  const fake = fakeFetch(200, { Messages: [{ Status: 'success' }] });
  await createMailjetSender({ ...keys, fetchImplementation: fake.fetchImplementation })(email);

  assert.strictEqual(fake.calls.length, 1);
  const { url, options } = fake.calls[0];
  assert.strictEqual(url, 'https://api.mailjet.com/v3.1/send');
  assert.strictEqual(options.headers.authorization, `Basic ${Buffer.from('public-key:secret-key').toString('base64')}`);
  const message = JSON.parse(options.body).Messages[0];
  assert.deepStrictEqual(message.From, { Email: 'owner@example.test', Name: 'Goal Tracker' });
  assert.deepStrictEqual(message.To, [{ Email: 'person@example.test', Name: 'Sara' }]);
  assert.strictEqual(message.Subject, 'Hello');
  assert.strictEqual(message.TextPart, 'Plain');
  assert.strictEqual(message.HTMLPart, '<p>Rich</p>');
});

test('Mailjet: a refused email throws, without echoing the address', async () => {
  const fake = fakeFetch(400, { Messages: [{ Status: 'error', Errors: [{ ErrorCode: 'mj-0013', ErrorMessage: 'person@example.test is invalid' }] }] });
  const sendEmail = createMailjetSender({ ...keys, fetchImplementation: fake.fetchImplementation });
  await assert.rejects(sendEmail(email), (error) => {
    assert.match(error.message, /status 400 \(mj-0013\)/);
    assert.doesNotMatch(error.message, /person@example\.test/);
    return true;
  });
});

test('Mailjet: a 200 answer that marks the message as an error still throws', async () => {
  const fake = fakeFetch(200, { Messages: [{ Status: 'error' }] });
  await assert.rejects(createMailjetSender({ ...keys, fetchImplementation: fake.fetchImplementation })(email));
});

test('Mailjet: missing keys stop the app at start-up', () => {
  assert.throws(() => createMailjetSender({ apiKey: 'a', senderAddress: 'b' }), /MAILJET_SECRET_KEY/);
});

test('Brevo fallback: sends one message with both text and HTML, signed with the API key', async () => {
  const fake = fakeFetch(201, { messageId: 'abc' });
  await createBrevoSender({ apiKey: 'brevo-key', senderAddress: 'owner@example.test', fetchImplementation: fake.fetchImplementation })(email);

  assert.strictEqual(fake.calls.length, 1);
  const { url, options } = fake.calls[0];
  assert.strictEqual(url, 'https://api.brevo.com/v3/smtp/email');
  assert.strictEqual(options.headers['api-key'], 'brevo-key');
  const body = JSON.parse(options.body);
  assert.deepStrictEqual(body.sender, { name: 'Goal Tracker', email: 'owner@example.test' });
  assert.deepStrictEqual(body.to, [{ email: 'person@example.test', name: 'Sara' }]);
  assert.strictEqual(body.textContent, 'Plain');
  assert.strictEqual(body.htmlContent, '<p>Rich</p>');
});

test('Brevo fallback: a refused email throws with the status only', async () => {
  const fake = fakeFetch(401, { message: 'person@example.test unauthorised' });
  const sendEmail = createBrevoSender({ apiKey: 'brevo-key', senderAddress: 'owner@example.test', fetchImplementation: fake.fetchImplementation });
  await assert.rejects(sendEmail(email), (error) => {
    assert.strictEqual(error.message, 'Brevo refused the email with status 401');
    return true;
  });
});
