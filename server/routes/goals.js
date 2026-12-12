const crypto = require('node:crypto');
const express = require('express');
const emails = require('../emails');
const store = require('../goal-store');
const { calculateProgress, nextStep, isDone } = require('../progress');
const { isCalendarDate, calendarDateInZone } = require('../time');
const { UserFacingError } = require('../user-facing-error');
const { requireLearner, normaliseEmail, looksLikeEmail } = require('./auth');

const goalTypes = ['exam', 'self_set'];

function readGoalInput(body, { timeZone, now }) {
  const target = String(body.target || '').trim();
  const goalType = body.goalType;
  const deadline = String(body.deadline || '');
  const careerNote = String(body.careerNote || '').trim();

  if (!target || target.length > 120) throw new UserFacingError(400, 'Name your goal in a few words.', { field: 'target' });
  if (!goalTypes.includes(goalType)) throw new UserFacingError(400, 'Choose Exam date or Self-set.', { field: 'goalType' });
  if (!isCalendarDate(deadline)) throw new UserFacingError(400, 'Pick a deadline date.', { field: 'deadline' });
  if (deadline < calendarDateInZone(now, timeZone)) {
    throw new UserFacingError(400, 'Pick a deadline from today onward.', { field: 'deadline' });
  }
  if (careerNote.length > 300) throw new UserFacingError(400, 'Keep the career note under 300 characters.', { field: 'careerNote' });
  return { target, goalType, deadline, careerNote: careerNote || null };
}

function publicGoal(goal) {
  return {
    id: goal.id,
    target: goal.target,
    goalType: goal.goalType,
    deadline: goal.deadline,
    startTime: goal.startTime,
    status: goal.status,
  };
}

function publicChosenPerson(person) {
  return person ? { name: person.name, email: person.email, status: person.status } : null;
}

function createGoalsRouter({ database, sendEmail, clock, linkTo, suggestNextStep }) {
  const router = express.Router();
  router.use(requireLearner);

  async function loadOwnedGoal(request) {
    const learner = await store.findLearner(database, request.session.learnerId);
    const goal = await store.findOwnedGoal(database, request.params.goalId, learner.id);
    return { learner, goal: await store.endGoalIfDeadlinePassed(database, goal, learner.timeZone, clock()) };
  }

  // S4: everything the dashboard shows, in one answer (R10).
  router.get('/dashboard', async (request, response) => {
    const now = clock();
    const learner = await store.findLearner(database, request.session.learnerId);
    let goal = await store.findNewestGoal(database, learner.id);
    if (!goal) {
      response.json({ learner: { name: learner.name, theme: learner.theme }, state: 'none' });
      return;
    }
    goal = await store.endGoalIfDeadlinePassed(database, goal, learner.timeZone, now);
    const tasks = await store.findTasks(database, goal.id);
    const person = await store.findChosenPerson(database, goal.id);
    const progress = calculateProgress({ goal, tasks, timeZone: learner.timeZone, now });
    const step = nextStep(tasks, goal.pickedTaskId);

    response.json({
      learner: { name: learner.name, theme: learner.theme },
      state: goal.status,
      goal: publicGoal(goal),
      chosenPerson: publicChosenPerson(person),
      progress,
      nextStep: step ? { id: step.id, title: step.title, isLastTask: progress.tasksLeft === 1 } : null,
      toDoTasks: tasks.filter((task) => !isDone(task)).map((task) => ({ id: task.id, title: task.title })),
      // The desktop "Up next" card ends with the most recently done task, struck through (design v2).
      recentlyDoneTasks: tasks.filter(isDone)
        .sort((first, second) => new Date(second.completedAt) - new Date(first.completedAt))
        .slice(0, 1)
        .map((task) => ({ id: task.id, title: task.title })),
      // An ended goal that had started sent the missed-deadline email to the learner and a confirmed person (R13).
      finalEmailSent: goal.status === 'ended' && Boolean(goal.startTime),
    });
  });

  // S2: the goal the form edits, if one is still open.
  router.get('/goals/current', async (request, response) => {
    const learner = await store.findLearner(database, request.session.learnerId);
    let goal = await store.findNewestGoal(database, learner.id);
    if (goal) goal = await store.endGoalIfDeadlinePassed(database, goal, learner.timeZone, clock());
    const isOpen = goal && (goal.status === 'waiting' || goal.status === 'active');
    if (!isOpen) {
      response.json({ goal: null, careerNote: learner.careerNote, chosenPerson: null, taskCount: 0 });
      return;
    }
    const tasks = await store.findTasks(database, goal.id);
    const person = await store.findChosenPerson(database, goal.id);
    response.json({
      goal: publicGoal(goal),
      careerNote: learner.careerNote,
      chosenPerson: publicChosenPerson(person),
      taskCount: tasks.length,
    });
  });

  // R2: a new goal starts as waiting; a second active or waiting goal is refused.
  router.post('/goals', async (request, response) => {
    const now = clock();
    const learner = await store.findLearner(database, request.session.learnerId);
    const newest = await store.findNewestGoal(database, learner.id);
    if (newest) await store.endGoalIfDeadlinePassed(database, newest, learner.timeZone, now);
    const input = readGoalInput(request.body, { timeZone: learner.timeZone, now });
    let result;
    try {
      result = await database.query(
        `insert into goal (learner_id, target, goal_type, deadline) values ($1, $2, $3, $4) returning id`,
        [learner.id, input.target, input.goalType, input.deadline],
      );
    } catch (error) {
      if (error.code === '23505') {
        throw new UserFacingError(409, 'You already have a goal. Finish it before starting another.');
      }
      throw error;
    }
    await database.query('update learner set career_note = $1 where id = $2', [input.careerNote, learner.id]);
    response.status(201).json({ id: result.rows[0].id });
  });

  // R13: a waiting goal can be edited. N11: once started, the goal and deadline are locked.
  router.put('/goals/:goalId', async (request, response) => {
    const now = clock();
    const { learner, goal } = await loadOwnedGoal(request);
    if (goal.status === 'completed' || goal.status === 'ended') {
      throw new UserFacingError(409, 'This goal has finished. Start a new goal instead.');
    }
    if (goal.status === 'active') {
      const changesLockedFields = (request.body.target !== undefined && String(request.body.target).trim() !== goal.target)
        || (request.body.deadline !== undefined && request.body.deadline !== goal.deadline)
        || (request.body.goalType !== undefined && request.body.goalType !== goal.goalType);
      if (changesLockedFields) {
        throw new UserFacingError(409, "The goal and its deadline are locked once the goal starts — that's the deal.", { field: 'deadline' });
      }
      const careerNote = String(request.body.careerNote || '').trim();
      if (careerNote.length > 300) throw new UserFacingError(400, 'Keep the career note under 300 characters.', { field: 'careerNote' });
      await database.query('update learner set career_note = $1 where id = $2', [careerNote || null, learner.id]);
      response.json({ ok: true });
      return;
    }
    const input = readGoalInput(request.body, { timeZone: learner.timeZone, now });
    await database.query(
      `update goal set target = $1, goal_type = $2, deadline = $3 where id = $4 and status = 'waiting'`,
      [input.target, input.goalType, input.deadline, goal.id],
    );
    await database.query('update learner set career_note = $1 where id = $2', [input.careerNote, learner.id]);
    response.json({ ok: true });
  });

  // R13: a waiting goal can be abandoned (marked ended); a started goal can't be ended early.
  router.post('/goals/:goalId/abandon', async (request, response) => {
    const { goal } = await loadOwnedGoal(request);
    if (goal.status === 'active') {
      throw new UserFacingError(409, "A started goal can't be ended early — that's the deal.");
    }
    if (goal.status !== 'waiting') throw new UserFacingError(409, 'This goal has already finished.');
    await database.query(`update goal set status = 'ended' where id = $1 and status = 'waiting'`, [goal.id]);
    response.json({ ok: true });
  });

  // R8: name a chosen person and send the confirmation request.
  router.post('/goals/:goalId/chosen-person', async (request, response) => {
    const { learner, goal } = await loadOwnedGoal(request);
    const name = String(request.body.name || '').trim();
    const email = normaliseEmail(request.body.email);

    if (goal.status !== 'waiting' && goal.status !== 'active') {
      throw new UserFacingError(409, 'This goal has finished. Start a new goal instead.');
    }
    if (!name || name.length > 80) throw new UserFacingError(400, 'Enter their name.', { field: 'personName' });
    if (!looksLikeEmail(email)) throw new UserFacingError(400, 'Enter an email address like sara@example.com.', { field: 'personEmail' });
    if (email === learner.email) {
      throw new UserFacingError(400, "Your chosen person can't be you — pick someone who'll notice.", { field: 'personEmail' });
    }
    const tasks = await store.findTasks(database, goal.id);
    if (tasks.length === 0) {
      throw new UserFacingError(409, 'Add at least one task first.', { needsTasks: true });
    }
    const current = await store.findChosenPerson(database, goal.id);
    if (goal.status === 'active' && current && current.status !== 'stopped') {
      throw new UserFacingError(409, `You can choose someone else only if ${current.name} stops emails.`);
    }

    // A new value every time, so a replaced person's old link stops working.
    const linkValue = crypto.randomBytes(24).toString('base64url');
    await database.transaction(async (transaction) => {
      await transaction.query(
        `insert into chosen_person (goal_id, name, email, status, link_value) values ($1, $2, $3, 'pending', $4)
         on conflict (goal_id) do update set name = excluded.name, email = excluded.email, status = 'pending', link_value = excluded.link_value`,
        [goal.id, name, email, linkValue],
      );
      try {
        // N1: a pending person receives nothing but this email.
        await sendEmail({
          to: { email, name },
          ...emails.confirmationRequest({
            personName: name,
            learnerName: learner.name,
            goalTarget: goal.target,
            deadline: goal.deadline,
            pageUrl: linkTo(request, `/chosen-person.html?link=${linkValue}`),
          }),
        });
      } catch (error) {
        console.error('Confirmation request email failed:', error.message);
        // Rolling back keeps the previous person as they were.
        throw new UserFacingError(502, "The email didn't go out. Nothing was lost — try again.");
      }
    });
    response.json({ ok: true });
  });

  // R7: the learner's own pick sticks until it is ticked or changed.
  router.post('/goals/:goalId/next-step', async (request, response) => {
    const { goal } = await loadOwnedGoal(request);
    if (goal.status !== 'active') throw new UserFacingError(409, 'You can pick a next step once your goal has started.');
    const taskId = Number(request.body.taskId);
    const result = await database.query(
      'select id from task where id = $1 and goal_id = $2 and completed_at is null',
      [taskId, goal.id],
    );
    if (!result.rows[0]) throw new UserFacingError(400, 'That task is already done or no longer exists. Pick another.');
    await database.query('update goal set picked_task_id = $1 where id = $2', [taskId, goal.id]);
    response.json({ ok: true });
  });

  // R12: a suggestion, text only. If the AI fails, the dashboard simply shows the next unticked task.
  router.get('/goals/:goalId/ai-suggestion', async (request, response) => {
    const { learner, goal } = await loadOwnedGoal(request);
    if (goal.status !== 'active') {
      response.json({ suggestion: null });
      return;
    }
    const tasks = await store.findTasks(database, goal.id);
    // N9: only the goal, the remaining tasks and the career note — never a name or an email address.
    const suggestion = await suggestNextStep({
      goalTarget: goal.target,
      remainingTasks: tasks.filter((task) => !isDone(task)).map((task) => task.title),
      careerNote: learner.careerNote,
    });
    response.json({ suggestion });
  });

  return router;
}

module.exports = { createGoalsRouter };
