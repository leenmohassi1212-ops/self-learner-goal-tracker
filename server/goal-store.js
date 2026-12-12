// Database reads and writes shared by the routes and the hourly check.

const { deadlineMoment } = require('./time');
const { UserFacingError } = require('./user-facing-error');

const learnerColumns = `
  id, email, name, time_zone as "timeZone", career_note as "careerNote", theme`;

const goalColumns = `
  g.id, g.learner_id as "learnerId", g.target, g.goal_type as "goalType", g.deadline,
  g.start_time as "startTime", g.status, g.picked_task_id as "pickedTaskId"`;

const taskColumns = `
  id, goal_id as "goalId", title, position, completed_at as "completedAt"`;

const chosenPersonColumns = `
  id, goal_id as "goalId", name, email, status, link_value as "linkValue"`;

const goalNotFound = () => new UserFacingError(404, "We couldn't find that goal. Go back to your dashboard and try again.");

async function findLearner(database, learnerId) {
  const result = await database.query(`select ${learnerColumns} from learner where id = $1`, [learnerId]);
  return result.rows[0] || null;
}

// N2: a goal is only ever loaded together with its owner's id, so another learner's goal is never found.
async function findOwnedGoal(database, goalId, learnerId) {
  if (!Number.isInteger(Number(goalId))) throw goalNotFound();
  const result = await database.query(
    `select ${goalColumns} from goal g where g.id = $1 and g.learner_id = $2`,
    [Number(goalId), learnerId],
  );
  if (!result.rows[0]) throw goalNotFound();
  return result.rows[0];
}

// The old goal stops being shown once a new one exists (R10), so "current" is simply the newest.
async function findNewestGoal(database, learnerId) {
  const result = await database.query(
    `select ${goalColumns} from goal g where g.learner_id = $1 order by g.id desc limit 1`,
    [learnerId],
  );
  return result.rows[0] || null;
}

async function findTasks(database, goalId) {
  const result = await database.query(`select ${taskColumns} from task where goal_id = $1 order by position, id`, [goalId]);
  return result.rows;
}

async function findChosenPerson(database, goalId) {
  const result = await database.query(`select ${chosenPersonColumns} from chosen_person where goal_id = $1`, [goalId]);
  return result.rows[0] || null;
}

// R13: once the deadline passes, a waiting or active goal ends by itself. The hourly check does this for everyone;
// pages do it too, so nobody sees a goal that should already have ended. The missed-deadline email is the
// hourly check's job either way, because it looks for ended goals with no email record yet.
async function endGoalIfDeadlinePassed(database, goal, timeZone, now) {
  const isOpen = goal.status === 'waiting' || goal.status === 'active';
  if (!isOpen || now.getTime() < deadlineMoment(goal.deadline, timeZone).getTime()) return goal;
  await database.query(
    `update goal set status = 'ended' where id = $1 and status in ('waiting', 'active')`,
    [goal.id],
  );
  return { ...goal, status: 'ended' };
}

module.exports = {
  goalColumns,
  taskColumns,
  chosenPersonColumns,
  findLearner,
  findOwnedGoal,
  findNewestGoal,
  findTasks,
  findChosenPerson,
  endGoalIfDeadlinePassed,
};
