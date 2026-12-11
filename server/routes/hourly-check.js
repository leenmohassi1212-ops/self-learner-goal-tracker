const crypto = require('node:crypto');
const express = require('express');
const { runHourlyCheck } = require('../hourly-check');

function sameSecret(given, expected) {
  // Hashing first gives equal lengths, which timingSafeEqual needs.
  const givenHash = crypto.createHash('sha256').update(String(given)).digest();
  const expectedHash = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(givenHash, expectedHash);
}

function createHourlyCheckRouter({ database, sendEmail, clock, linkTo, hourlyCheckKey }) {
  const router = express.Router();

  router.post('/hourly-check', async (request, response) => {
    const header = request.get('authorization') || '';
    const given = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    // N12: without the secret key, nothing runs and nothing is sent.
    if (!hourlyCheckKey || !given || !sameSecret(given, hourlyCheckKey)) {
      response.status(401).json({ message: 'Not allowed.' });
      return;
    }
    const summary = await runHourlyCheck({
      database,
      sendEmail,
      now: clock(),
      linkTo: (path) => linkTo(request, path),
    });
    console.log('Hourly check finished:', JSON.stringify(summary));
    response.json(summary);
  });

  return router;
}

module.exports = { createHourlyCheckRouter };
