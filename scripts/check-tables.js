// Ticket 02: inserts and reads back one row of each table, then undoes everything, so the real database is unchanged.
// Run with: npm run check-tables

const { createDatabase } = require('../server/db');

async function main() {
  const database = createDatabase(process.env.DATABASE_URL);
  const undo = new Error('undo the check rows');
  try {
    await database.transaction(async (transaction) => {
      const learner = await transaction.query(
        `insert into learner (email, password_hash, name, time_zone) values ('table-check@example.invalid', 'not-a-hash', 'Table check', 'UTC') returning id`,
      );
      const goal = await transaction.query(
        `insert into goal (learner_id, target, goal_type, deadline) values ($1, 'Table check goal', 'exam', current_date + 30) returning id`,
        [learner.rows[0].id],
      );
      const goalId = goal.rows[0].id;
      await transaction.query(`insert into task (goal_id, title, position, completed_at) values ($1, 'Table check task', 1, now())`, [goalId]);
      await transaction.query(
        `insert into chosen_person (goal_id, name, email, link_value) values ($1, 'Check', 'person-check@example.invalid', 'table-check-link-value')`,
        [goalId],
      );
      await transaction.query(
        `insert into email_record (goal_id, recipient_kind, recipient_email, email_kind, period_start, period_number, sent_at)
         values ($1, 'learner', 'table-check@example.invalid', 'warning', now(), 1, now())`,
        [goalId],
      );
      await transaction.query(`insert into login_session (sid, sess, expire) values ('table-check', '{}', now() + interval '1 hour')`);

      for (const table of ['learner', 'goal', 'task', 'chosen_person', 'email_record', 'login_session']) {
        const result = await transaction.query(`select count(*)::int as count from ${table}`);
        console.log(`${table.padEnd(14)} read back OK (${result.rows[0].count} row${result.rows[0].count === 1 ? '' : 's'} visible)`);
      }
      const completed = await transaction.query(`select completed_at from task where goal_id = $1`, [goalId]);
      console.log(`task.completed_at keeps the time, not only the date: ${completed.rows[0].completed_at.toISOString()}`);
      throw undo;
    });
  } catch (error) {
    if (error !== undo) throw error;
    console.log('All six tables work. The check rows were removed again.');
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  console.error('The table check failed:', error.message);
  process.exit(1);
});
