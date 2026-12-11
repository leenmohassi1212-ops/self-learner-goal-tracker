// Ticket 13 / R11: prepares the demo goal, whose last tick is over 48 hours old, so triggering the real
// hourly check live sends both warning emails. Emails go only to addresses the project owner owns (rules.md):
// both come from environment settings, never from this file.
// Run with: npm run seed-demo

const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const { createDatabase } = require('../server/db');

const hour = 60 * 60 * 1000;
const day = 24 * hour;

function required(name) {
  if (!process.env[name]) {
    console.error(`Set ${name} in .env first. Use an address you own — never someone else's.`);
    process.exit(1);
  }
  return process.env[name].trim().toLowerCase();
}

async function main() {
  const learnerEmail = required('DEMO_LEARNER_EMAIL');
  const chosenPersonEmail = required('DEMO_CHOSEN_PERSON_EMAIL');
  const password = process.env.DEMO_LEARNER_PASSWORD || crypto.randomBytes(9).toString('base64url');
  if (learnerEmail === chosenPersonEmail) {
    console.error('The demo learner and chosen person need two different addresses (R8).');
    process.exit(1);
  }

  const database = createDatabase(process.env.DATABASE_URL);
  const now = Date.now();
  const startTime = new Date(now - 10 * day);
  const lastTick = new Date(now - 50 * hour);
  const deadline = new Date(now + 20 * day).toISOString().slice(0, 10);

  try {
    await database.transaction(async (transaction) => {
      // Start clean: remove an earlier demo learner with this address (their goals, tasks and records go too).
      await transaction.query('delete from learner where email = $1', [learnerEmail]);
      const learner = await transaction.query(
        `insert into learner (email, password_hash, name, time_zone, career_note)
         values ($1, $2, 'Leen', 'Asia/Amman', 'moving into cloud engineering') returning id`,
        [learnerEmail, await bcrypt.hash(password, 11)],
      );
      const goal = await transaction.query(
        `insert into goal (learner_id, target, goal_type, deadline, start_time, status)
         values ($1, 'Pass AWS Cloud Practitioner', 'exam', $2, $3, 'active') returning id`,
        [learner.rows[0].id, deadline, startTime],
      );
      const goalId = goal.rows[0].id;
      const titles = [
        'Watch the intro module', 'Set up an AWS free-tier account', 'Read chapter 3 · IAM basics',
        'Practice quiz · EC2 and S3', 'Build the demo VPC', 'Read chapter 4 · Storage', 'Practice quiz · IAM',
        'Read chapter 5 · Networking', 'Full mock exam', 'Review weak areas',
      ];
      for (const [index, title] of titles.entries()) {
        // Two tasks done; the most recent tick is 50 hours ago, past the 48-hour line.
        const completedAt = index === 0 ? new Date(now - 7 * day) : index === 1 ? lastTick : null;
        await transaction.query(
          'insert into task (goal_id, title, position, completed_at) values ($1, $2, $3, $4)',
          [goalId, title, index + 1, completedAt],
        );
      }
      await transaction.query(
        `insert into chosen_person (goal_id, name, email, status, link_value) values ($1, 'Sara', $2, 'confirmed', $3)`,
        [goalId, chosenPersonEmail, crypto.randomBytes(24).toString('base64url')],
      );
    });
    console.log('Demo goal ready: last task done 50 hours ago, chosen person confirmed.');
    console.log(`Log in as ${learnerEmail}${process.env.DEMO_LEARNER_PASSWORD ? ' with DEMO_LEARNER_PASSWORD' : ` with password: ${password}`}`);
    console.log('Then run: npm run trigger-check');
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  console.error('Preparing the demo failed:', error.message);
  process.exit(1);
});
