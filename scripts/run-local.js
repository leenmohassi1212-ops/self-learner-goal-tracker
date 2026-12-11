// Runs the whole app on your own computer with no accounts: an in-process Postgres (PGlite, kept in
// .local-database/) and emails printed here instead of sent. For trying the app only — never the live app.
//
//   npm run local                      start at http://localhost:3000
//   npm run local -- --hours-ahead=50  pretend 50 hours have passed, to see the 48-hour warning
//
// Then, in a second terminal:  npm run local-check   (runs the hourly check once)

const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { createApp } = require('../server/app');
const { createConsoleSender } = require('../server/email-sender');
const { createAiSuggester } = require('../server/ai');

const dataDirectory = path.join(__dirname, '..', '.local-database');
const hoursArgument = process.argv.find((argument) => argument.startsWith('--hours-ahead='));
const hoursAhead = hoursArgument ? Number(hoursArgument.split('=')[1]) : 0;

function wrap(executor) {
  return async (text, params) => {
    const result = await executor.query(text, params);
    return { rows: result.rows, rowCount: result.rows.length || result.affectedRows || 0 };
  };
}

async function main() {
  const pglite = new PGlite(dataDirectory, { parsers: { 1082: (value) => value } });
  await pglite.exec(fs.readFileSync(path.join(__dirname, '..', 'server', 'schema.sql'), 'utf8'));
  const database = {
    query: wrap(pglite),
    transaction: (work) => pglite.transaction((transaction) => work({ query: wrap(transaction) })),
  };

  const app = createApp({
    database,
    sendEmail: createConsoleSender(),
    suggestNextStep: createAiSuggester({ geminiApiKey: process.env.GEMINI_API_KEY, groqApiKey: process.env.GROQ_API_KEY }),
    clock: () => new Date(Date.now() + hoursAhead * 60 * 60 * 1000),
    sessionSecret: 'local-only-session-secret',
    hourlyCheckKey: 'local-hourly-key',
    appUrl: 'http://localhost:3000',
  });
  app.listen(3000, () => {
    console.log('Local app running at http://localhost:3000');
    if (hoursAhead) console.log(`The clock is ${hoursAhead} hours ahead of real time.`);
    console.log('Emails are printed here, not sent. Press Ctrl+C to stop.');
  });

  // Closing the database properly keeps .local-database/ usable next time.
  process.on('SIGINT', async () => {
    await pglite.close();
    process.exit(0);
  });
}

main().catch((error) => {
  console.error('The local app could not start:', error.message);
  console.error('If the local database was damaged (for example the app was force-closed), delete the .local-database folder and try again. It only holds test data.');
  process.exit(1);
});
