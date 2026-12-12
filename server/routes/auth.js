const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const emails = require('../emails');
const { isValidTimeZone } = require('../time');
const { UserFacingError } = require('../user-facing-error');

const minimumPasswordLength = 8;
const passwordHashRounds = 11;
const resetLinkMinutes = 60;
// Compared against when no account matches, so a wrong email takes as long as a wrong password.
const dummyPasswordHash = bcrypt.hashSync('not-a-real-password', passwordHashRounds);

const wrongLogInMessage = "That email and password didn't match. Try again or reset your password.";
const resetAnswer = 'If that account exists, the email is on its way.';

function normaliseEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function looksLikeEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function hashLinkValue(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < minimumPasswordLength) {
    throw new UserFacingError(400, `Use at least ${minimumPasswordLength} characters for your password.`, { field: 'password' });
  }
  if (password.length > 72) {
    // bcrypt only reads the first 72 bytes.
    throw new UserFacingError(400, 'Use a password of 72 characters or fewer.', { field: 'password' });
  }
}

function regenerateSession(request) {
  return new Promise((resolve, reject) => request.session.regenerate((error) => (error ? reject(error) : resolve())));
}

function saveSession(request) {
  return new Promise((resolve, reject) => request.session.save((error) => (error ? reject(error) : resolve())));
}

// A fresh session id on every log-in stops an old, possibly leaked id from being reused.
async function logInAs(request, learnerId) {
  await regenerateSession(request);
  request.session.learnerId = learnerId;
  await saveSession(request);
}

function requireLearner(request, response, next) {
  if (!request.session || !request.session.learnerId) {
    response.status(401).json({ message: 'Please log in to continue.' });
    return;
  }
  next();
}

function createAuthRouter({ database, sendEmail, clock, linkTo }) {
  const router = express.Router();

  router.post('/sign-up', async (request, response) => {
    const name = String(request.body.name || '').trim();
    const email = normaliseEmail(request.body.email);
    const { password } = request.body;
    // A19: the timezone comes from the browser once; fall back to UTC if it sent something unusable.
    const timeZone = isValidTimeZone(request.body.timeZone) ? request.body.timeZone : 'UTC';

    if (!name || name.length > 80) throw new UserFacingError(400, 'Enter your name.', { field: 'name' });
    if (!looksLikeEmail(email)) throw new UserFacingError(400, 'Enter an email address like you@example.com.', { field: 'email' });
    checkPassword(password);

    // N8: only the bcrypt hash is stored.
    const passwordHash = await bcrypt.hash(password, passwordHashRounds);
    const result = await database.query(
      `insert into learner (email, password_hash, name, time_zone) values ($1, $2, $3, $4)
       on conflict (email) do nothing returning id`,
      [email, passwordHash, name, timeZone],
    );
    if (!result.rows[0]) {
      throw new UserFacingError(409, 'An account with that email already exists. Log in instead.', { field: 'email' });
    }
    await logInAs(request, result.rows[0].id);
    response.status(201).json({ ok: true });
  });

  router.post('/log-in', async (request, response) => {
    const email = normaliseEmail(request.body.email);
    const password = String(request.body.password || '');
    const result = await database.query('select id, password_hash from learner where email = $1', [email]);
    const learner = result.rows[0];
    const matches = await bcrypt.compare(password, learner ? learner.password_hash : dummyPasswordHash);
    if (!learner || !matches) throw new UserFacingError(401, wrongLogInMessage, { field: 'password' });
    await logInAs(request, learner.id);
    response.json({ ok: true });
  });

  router.post('/log-out', (request, response) => {
    request.session.destroy(() => {
      response.clearCookie('goal_tracker_session');
      response.json({ ok: true });
    });
  });

  router.get('/me', requireLearner, async (request, response) => {
    const result = await database.query('select name, email from learner where id = $1', [request.session.learnerId]);
    if (!result.rows[0]) {
      request.session.destroy(() => response.status(401).json({ message: 'Please log in to continue.' }));
      return;
    }
    response.json(result.rows[0]);
  });

  // ---------- Account settings ----------

  router.get('/account', requireLearner, async (request, response) => {
    const result = await database.query(
      'select name, email, phone_number as "phoneNumber", theme from learner where id = $1',
      [request.session.learnerId],
    );
    response.json(result.rows[0]);
  });

  // A new email needs the current password, so someone at an unlocked computer can't take the account.
  router.put('/account/email', requireLearner, async (request, response) => {
    const email = normaliseEmail(request.body.email);
    const password = String(request.body.password || '');
    if (!looksLikeEmail(email)) throw new UserFacingError(400, 'Enter an email address like you@example.com.', { field: 'email' });

    const result = await database.query('select email, password_hash from learner where id = $1', [request.session.learnerId]);
    const learner = result.rows[0];
    if (email === learner.email) throw new UserFacingError(400, "That's already your email.", { field: 'email' });
    // 400, not 401: a 401 would send the browser back to the log-in screen.
    if (!(await bcrypt.compare(password, learner.password_hash))) {
      throw new UserFacingError(400, "That password isn't right. Try again.", { field: 'password' });
    }
    const updated = await database.query(
      `update learner set email = $1, password_reset_hash = null, password_reset_expires_at = null
       where id = $2 and not exists (select 1 from learner where email = $1) returning id`,
      [email, request.session.learnerId],
    );
    if (!updated.rows[0]) throw new UserFacingError(409, 'Another account already uses that email.', { field: 'email' });
    // Other devices logged in to this account are logged out; this one stays in.
    await database.query(
      `delete from login_session where (sess::jsonb ->> 'learnerId')::int = $1 and sid <> $2`,
      [request.session.learnerId, request.sessionID],
    );
    response.json({ email });
  });

  // Optional. Kept as digits with an optional leading +; nothing is ever sent to it.
  router.put('/account/phone', requireLearner, async (request, response) => {
    const typed = String(request.body.phoneNumber ?? '').trim();
    let phoneNumber = null;
    if (typed) {
      const cleaned = typed.replace(/[\s().-]/g, '');
      if (!/^\+?\d{7,15}$/.test(cleaned)) {
        throw new UserFacingError(400, 'Enter a phone number like +962 79 123 4567.', { field: 'phoneNumber' });
      }
      phoneNumber = cleaned;
    }
    await database.query('update learner set phone_number = $1 where id = $2', [phoneNumber, request.session.learnerId]);
    response.json({ phoneNumber });
  });

  router.put('/account/theme', requireLearner, async (request, response) => {
    const { theme } = request.body;
    if (theme !== 'light' && theme !== 'dark') throw new UserFacingError(400, 'Pick Light or Dark.', { field: 'theme' });
    await database.query('update learner set theme = $1 where id = $2', [theme, request.session.learnerId]);
    response.json({ theme });
  });

  // R1: the answer is the same whether or not the account exists.
  router.post('/password-reset/request', async (request, response) => {
    const email = normaliseEmail(request.body.email);
    if (!looksLikeEmail(email)) throw new UserFacingError(400, 'Enter an email address like you@example.com.', { field: 'email' });

    const result = await database.query('select id from learner where email = $1', [email]);
    const learner = result.rows[0];
    if (learner) {
      const linkValue = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(clock().getTime() + resetLinkMinutes * 60 * 1000);
      await database.query(
        'update learner set password_reset_hash = $1, password_reset_expires_at = $2 where id = $3',
        [hashLinkValue(linkValue), expiresAt, learner.id],
      );
      try {
        await sendEmail({
          to: { email },
          ...emails.passwordReset({ resetUrl: linkTo(request, `/?reset=${linkValue}`), minutesValid: resetLinkMinutes }),
        });
      } catch (error) {
        // Telling the person it failed would reveal that the account exists, so it is only logged.
        console.error('Password reset email failed:', error.message);
      }
    }
    response.json({ message: resetAnswer });
  });

  // R1: the link works once and then expires.
  router.post('/password-reset/complete', async (request, response) => {
    const linkValue = String(request.body.linkValue || '');
    checkPassword(request.body.password);
    const result = await database.query(
      'select id from learner where password_reset_hash = $1 and password_reset_expires_at > $2',
      [hashLinkValue(linkValue), clock()],
    );
    const learner = result.rows[0];
    if (!linkValue || !learner) {
      throw new UserFacingError(400, 'That reset link has expired or was already used. Ask for a new one below.', { field: 'password' });
    }
    const passwordHash = await bcrypt.hash(request.body.password, passwordHashRounds);
    await database.query(
      `update learner set password_hash = $1, password_reset_hash = null, password_reset_expires_at = null where id = $2`,
      [passwordHash, learner.id],
    );
    // Anyone still logged in with the old password is logged out.
    await database.query(`delete from login_session where (sess::jsonb ->> 'learnerId')::int = $1`, [learner.id]);
    await logInAs(request, learner.id);
    response.json({ ok: true });
  });

  return router;
}

module.exports = { createAuthRouter, requireLearner, normaliseEmail, looksLikeEmail };
