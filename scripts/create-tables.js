// Ticket 02: creates every table in server/schema.sql. Safe to run more than once.
// Run with: npm run create-tables

const fs = require('node:fs');
const path = require('node:path');
const { createDatabase } = require('../server/db');

async function main() {
  const database = createDatabase(process.env.DATABASE_URL);
  const schema = fs.readFileSync(path.join(__dirname, '..', 'server', 'schema.sql'), 'utf8');
  try {
    await database.query(schema);
    console.log('Tables are ready: learner, goal, task, chosen_person, email_record, login_session.');
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  console.error('Creating the tables failed:', error.message);
  process.exit(1);
});
