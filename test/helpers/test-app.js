// A real Postgres in memory (PGlite), a clock the tests can move, and an outbox instead of a real email service.
// Nothing here can email a real person (rules.md).

const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { createApp } = require('../../server/app');

const schema = fs.readFileSync(path.join(__dirname, '..', '..', 'server', 'schema.sql'), 'utf8');
const dateTypeId = 1082;

function wrap(executor) {
  return async (text, params) => {
    const result = await executor.query(text, params);
    return { rows: result.rows, rowCount: result.rows.length || result.affectedRows || 0 };
  };
}

async function createTestDatabase() {
  const pglite = new PGlite({ parsers: { [dateTypeId]: (value) => value } });
  await pglite.exec(schema);
  return {
    query: wrap(pglite),
    transaction: (work) => pglite.transaction((transaction) => work({ query: wrap(transaction) })),
    close: () => pglite.close(),
    pglite,
  };
}

function createClock(start = '2026-12-01T09:00:00Z') {
  let current = new Date(start);
  return {
    now: () => new Date(current),
    set: (when) => { current = new Date(when); },
    advanceHours: (hours) => { current = new Date(current.getTime() + hours * 60 * 60 * 1000); },
  };
}

async function startTestApp({ database, clock = createClock(), hourlyCheckKey = 'test-hourly-key', failEmails = false, suggestNextStep } = {}) {
  const ownDatabase = database || await createTestDatabase();
  const outbox = [];
  const emailBehaviour = { fail: failEmails };
  const sendEmail = async (email) => {
    if (emailBehaviour.fail) throw new Error('Fake email service is down');
    outbox.push(email);
  };
  const app = createApp({
    database: ownDatabase,
    sendEmail,
    suggestNextStep,
    clock: clock.now,
    sessionSecret: 'test-session-secret',
    hourlyCheckKey,
    appUrl: 'https://goal-tracker.test',
    pruneSessions: false,
  });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, () => resolve(listening));
  });
  const baseUrl = `http://localhost:${server.address().port}`;
  return {
    baseUrl,
    database: ownDatabase,
    clock,
    outbox,
    emailBehaviour,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

// A tiny browser: remembers its session cookie between requests.
function createBrowser(baseUrl) {
  let cookie = '';
  async function request(method, urlPath, body, headers = {}) {
    const response = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await response.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch { /* not JSON */ }
    return { status: response.status, body: parsed };
  }
  return {
    get: (urlPath, headers) => request('GET', urlPath, undefined, headers),
    post: (urlPath, body = {}, headers) => request('POST', urlPath, body, headers),
    put: (urlPath, body = {}) => request('PUT', urlPath, body),
    patch: (urlPath, body = {}) => request('PATCH', urlPath, body),
    delete: (urlPath) => request('DELETE', urlPath),
    forgetCookie: () => { cookie = ''; },
  };
}

let learnerCount = 0;

async function signUp(baseUrl, { name = 'Leen', email, password = 'correct-horse', timeZone = 'UTC' } = {}) {
  learnerCount += 1;
  const browser = createBrowser(baseUrl);
  const address = email || `learner${learnerCount}@example.test`;
  const response = await browser.post('/api/sign-up', { name, email: address, password, timeZone });
  if (response.status !== 201) throw new Error(`Sign-up failed: ${JSON.stringify(response.body)}`);
  return { browser, email: address, password };
}

// A learner with a goal, tasks and (optionally) a confirmed chosen person: the usual starting point.
async function createGoalWithTasks(testApp, {
  deadline = '2026-12-21', taskTitles = ['Task 1', 'Task 2', 'Task 3'], confirm = true, timeZone = 'UTC',
  personEmail = 'sara@example.test',
} = {}) {
  const learner = await signUp(testApp.baseUrl, { timeZone });
  const created = await learner.browser.post('/api/goals', { target: 'Pass AWS Cloud Practitioner', goalType: 'exam', deadline });
  if (created.status !== 201) throw new Error(`Goal failed: ${JSON.stringify(created.body)}`);
  const goalId = created.body.id;
  const taskIds = [];
  for (const title of taskTitles) {
    const added = await learner.browser.post(`/api/goals/${goalId}/tasks`, { title });
    taskIds.push(added.body.id);
  }
  let linkValue = null;
  if (taskTitles.length > 0 && personEmail) {
    const sent = await learner.browser.post(`/api/goals/${goalId}/chosen-person`, { name: 'Sara', email: personEmail });
    if (sent.status !== 200) throw new Error(`Request failed: ${JSON.stringify(sent.body)}`);
    const person = await testApp.database.query('select link_value from chosen_person where goal_id = $1', [goalId]);
    linkValue = person.rows[0].link_value;
    if (confirm) {
      const confirmed = await createBrowser(testApp.baseUrl).post(`/api/chosen-person/${linkValue}/confirm`);
      if (confirmed.body.state !== 'confirmed') throw new Error('Confirm failed');
    }
  }
  return { ...learner, goalId, taskIds, linkValue };
}

module.exports = { createTestDatabase, createClock, startTestApp, createBrowser, signUp, createGoalWithTasks };
