const express = require('express');
const store = require('../goal-store');
const { UserFacingError } = require('../user-facing-error');
const { requireLearner } = require('./auth');

const taskNotFound = () => new UserFacingError(404, "We couldn't find that task. Refresh the page and try again.");

function readTitle(body) {
  const title = String(body.title || '').trim();
  if (!title) throw new UserFacingError(400, 'Write the task in a few words.', { field: 'title' });
  if (title.length > 200) throw new UserFacingError(400, 'Keep a task under 200 characters — something you can finish in a day.', { field: 'title' });
  return title;
}

function publicTask(task) {
  return { id: task.id, title: task.title, position: task.position, completedAt: task.completedAt };
}

function createTasksRouter({ database, clock }) {
  const router = express.Router();
  router.use(requireLearner);

  async function loadOwnedGoal(request, goalId) {
    const learner = await store.findLearner(database, request.session.learnerId);
    const goal = await store.findOwnedGoal(database, goalId, learner.id);
    return store.endGoalIfDeadlinePassed(database, goal, learner.timeZone, clock());
  }

  // N2: a task is found only through a goal the logged-in learner owns.
  async function loadOwnedTask(request) {
    const taskId = Number(request.params.taskId);
    if (!Number.isInteger(taskId)) throw taskNotFound();
    const result = await database.query(
      `select t.id, t.goal_id as "goalId", t.title, t.position, t.completed_at as "completedAt"
       from task t join goal g on g.id = t.goal_id where t.id = $1 and g.learner_id = $2`,
      [taskId, request.session.learnerId],
    );
    if (!result.rows[0]) throw taskNotFound();
    const task = result.rows[0];
    return { task, goal: await loadOwnedGoal(request, task.goalId) };
  }

  function refuseIfFinished(goal) {
    if (goal.status === 'completed' || goal.status === 'ended') {
      throw new UserFacingError(409, 'This goal has finished. Start a new goal to plan new tasks.');
    }
  }

  // S3: the goal chip and the task list.
  router.get('/goals/:goalId/tasks', async (request, response) => {
    const goal = await loadOwnedGoal(request, request.params.goalId);
    const tasks = await store.findTasks(database, goal.id);
    const person = await store.findChosenPerson(database, goal.id);
    response.json({
      goal: { id: goal.id, target: goal.target, deadline: goal.deadline, status: goal.status },
      chosenPerson: person ? { name: person.name, status: person.status } : null,
      tasks: tasks.map(publicTask),
    });
  });

  // R3: adding a task later recalculates the plan from the new total (the plan is never stored).
  router.post('/goals/:goalId/tasks', async (request, response) => {
    const goal = await loadOwnedGoal(request, request.params.goalId);
    refuseIfFinished(goal);
    const title = readTitle(request.body);
    const result = await database.query(
      `insert into task (goal_id, title, position)
       values ($1, $2, (select coalesce(max(position), 0) + 1 from task where goal_id = $1))
       returning id, title, position, completed_at as "completedAt"`,
      [goal.id, title],
    );
    response.status(201).json(publicTask(result.rows[0]));
  });

  router.patch('/tasks/:taskId', async (request, response) => {
    const { task, goal } = await loadOwnedTask(request);
    refuseIfFinished(goal);
    const title = readTitle(request.body);
    await database.query('update task set title = $1 where id = $2', [title, task.id]);
    response.json({ ok: true });
  });

  // R3, R8: deleting only before the start, and never the last task while a request is out.
  router.delete('/tasks/:taskId', async (request, response) => {
    const { task, goal } = await loadOwnedTask(request);
    if (goal.status !== 'waiting') {
      throw new UserFacingError(409, "Tasks are locked once the goal starts — that's the deal.");
    }
    const person = await store.findChosenPerson(database, goal.id);
    if (person) {
      const count = await database.query('select count(*)::int as count from task where goal_id = $1', [goal.id]);
      if (count.rows[0].count <= 1) {
        throw new UserFacingError(409, `The request ${person.name} got promised at least one task.`);
      }
    }
    await database.query('delete from task where id = $1', [task.id]);
    response.json({ ok: true });
  });

  // The learner reorders their to-do tasks. Done tasks keep their stored places, so unticking one
  // puts it back where it was (design.md).
  router.put('/goals/:goalId/task-order', async (request, response) => {
    const goal = await loadOwnedGoal(request, request.params.goalId);
    refuseIfFinished(goal);
    const orderedIds = Array.isArray(request.body.taskIds) ? request.body.taskIds.map(Number) : [];
    const tasks = await store.findTasks(database, goal.id);
    const toDo = tasks.filter((task) => task.completedAt === null);
    const toDoIds = new Set(toDo.map((task) => task.id));
    const sameTasks = orderedIds.length === toDo.length && orderedIds.every((id) => toDoIds.has(id))
      && new Set(orderedIds).size === orderedIds.length;
    if (!sameTasks) throw new UserFacingError(409, 'Your task list changed somewhere else. Refresh the page and try again.');

    const freePositions = toDo.map((task) => task.position).sort((first, second) => first - second);
    await database.transaction(async (transaction) => {
      for (const [index, taskId] of orderedIds.entries()) {
        await transaction.query('update task set position = $1 where id = $2', [freePositions[index], taskId]);
      }
    });
    response.json({ ok: true });
  });

  // R4: ticking records the exact time (N4: never typed in). A20: refused while waiting.
  // R13: the last tick asks for confirmation first, then completes the goal.
  router.post('/tasks/:taskId/tick', async (request, response) => {
    const { task, goal } = await loadOwnedTask(request);
    if (goal.status === 'waiting') {
      const person = await store.findChosenPerson(database, goal.id);
      const who = person ? person.name : 'your chosen person';
      throw new UserFacingError(409, `You can tick tasks once ${who} confirms and your goal starts.`);
    }
    if (goal.status !== 'active') throw new UserFacingError(409, 'This goal has finished.');
    if (task.completedAt) {
      response.json({ goalCompleted: false });
      return;
    }
    const remaining = await database.query(
      'select count(*)::int as count from task where goal_id = $1 and completed_at is null',
      [goal.id],
    );
    const isLastTask = remaining.rows[0].count === 1;
    if (isLastTask && request.body.confirmCompletion !== true) {
      throw new UserFacingError(409, 'This completes your goal — sure?', { needsConfirmation: true });
    }
    const now = clock();
    const goalCompleted = await database.transaction(async (transaction) => {
      await transaction.query('update task set completed_at = $1 where id = $2 and completed_at is null', [now, task.id]);
      await transaction.query('update goal set picked_task_id = null where id = $1 and picked_task_id = $2', [goal.id, task.id]);
      const left = await transaction.query(
        'select count(*)::int as count from task where goal_id = $1 and completed_at is null',
        [goal.id],
      );
      if (left.rows[0].count === 0) {
        await transaction.query(`update goal set status = 'completed' where id = $1 and status = 'active'`, [goal.id]);
        return true;
      }
      return false;
    });
    response.json({ goalCompleted });
  });

  // R4: unticking clears the time, which takes the 48-hour clock back. R13: a completed goal is final.
  router.post('/tasks/:taskId/untick', async (request, response) => {
    const { task, goal } = await loadOwnedTask(request);
    if (goal.status === 'completed') throw new UserFacingError(409, "A completed goal is final — its tasks can't be unticked.");
    if (goal.status !== 'active') throw new UserFacingError(409, 'This goal has finished.');
    await database.query('update task set completed_at = null where id = $1', [task.id]);
    response.json({ ok: true });
  });

  return router;
}

module.exports = { createTasksRouter };
