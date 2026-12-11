const path = require('node:path');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const { UserFacingError } = require('./user-facing-error');
const { createAuthRouter } = require('./routes/auth');
const { createGoalsRouter } = require('./routes/goals');
const { createTasksRouter } = require('./routes/tasks');
const { createChosenPersonRouter } = require('./routes/chosen-person');
const { createHourlyCheckRouter } = require('./routes/hourly-check');

const sessionDays = 30;

// Everything outside the app (database, email, AI, the clock) is passed in, so tests can replace each one.
function createApp({
  database,
  sendEmail,
  suggestNextStep = async () => null,
  clock = () => new Date(),
  sessionSecret,
  hourlyCheckKey,
  appUrl,
  secureCookies = false,
  pruneSessions = true,
}) {
  if (!sessionSecret) throw new Error('A session secret is required');

  // Links in emails use the configured address, so a forged Host header can't redirect them (password reset).
  const linkTo = (request, linkPath) => `${appUrl || `${request.protocol}://${request.get('host')}`}${linkPath}`;
  const context = { database, sendEmail, suggestNextStep, clock, linkTo, hourlyCheckKey };

  const app = express();
  // Render sits in front of the app; trusting one proxy lets secure cookies work behind it.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.json({ limit: '20kb' }));
  // Express 5 leaves the body undefined when a request sends none (such as "Mark as done"), so routes can always read it.
  app.use((request, response, next) => {
    if (request.body === undefined) request.body = {};
    next();
  });
  app.use('/api', session({
    name: 'goal_tracker_session',
    // Sessions live in the database so a learner stays logged in when the server restarts or sleeps (stack.md).
    store: new PgSession({
      pool: database,
      tableName: 'login_session',
      createTableIfMissing: false,
      pruneSessionInterval: pruneSessions ? 60 * 15 : false,
    }),
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: sessionDays * 24 * 60 * 60 * 1000 },
  }));

  app.use('/api', createAuthRouter(context));
  app.use('/api', createChosenPersonRouter(context));
  app.use('/api', createHourlyCheckRouter(context));
  app.use('/api', createGoalsRouter(context));
  app.use('/api', createTasksRouter(context));

  app.use('/api', (request, response) => {
    response.status(404).json({ message: "That page doesn't exist." });
  });

  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

  // A plain sentence for the person, never a raw error (rules.md).
  app.use((error, request, response, next) => {
    if (error instanceof UserFacingError) {
      response.status(error.status).json({ message: error.message, ...error.details });
      return;
    }
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
      response.status(400).json({ message: "That didn't go through. Please try again." });
      return;
    }
    console.error('Unexpected error:', error);
    response.status(500).json({ message: 'Something went wrong on our side. Nothing was lost — please try again.' });
  });

  return app;
}

module.exports = { createApp };
