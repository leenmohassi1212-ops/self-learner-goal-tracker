// The hourly check: the riskiest piece, because it runs with nobody watching (architecture.md).
// Planning (who should get which email) is kept apart from sending, so the rules can be tested with faked times.

const emails = require('./emails');
const store = require('./goal-store');
const { calculateProgress, clockStart, warningPeriodNumber, isDone } = require('./progress');
const { deadlineMoment, calendarDateInZone, addDays } = require('./time');

// Missed-deadline emails that failed are retried, but not about goals that ended more than a week ago.
const missedDeadlineRetryDays = 7;

function recipientsFor({ learner, chosenPerson }) {
  const recipients = [{ kind: 'learner', email: learner.email, name: learner.name }];
  // N1: never a pending person. N7: never a person who stopped.
  if (chosenPerson && chosenPerson.status === 'confirmed') {
    recipients.push({ kind: 'chosen_person', email: chosenPerson.email, name: chosenPerson.name });
  }
  return recipients;
}

function sameRecord(record, wanted) {
  const sameStart = (record.periodStart === null && wanted.periodStart === null)
    || (record.periodStart !== null && wanted.periodStart !== null
      && new Date(record.periodStart).getTime() === new Date(wanted.periodStart).getTime());
  return record.recipientKind === wanted.recipientKind
    && record.recipientEmail === wanted.recipientEmail
    && record.emailKind === wanted.emailKind
    && sameStart
    && record.periodNumber === wanted.periodNumber;
}

// R9: after 48 hours with no task completed, the learner and a confirmed chosen person each get an email,
// and again every further 48 hours. A24: after an outage, only the latest 48-hour block is emailed.
// N5: nobody is emailed twice for the same goal and period.
function planWarningEmails({ goal, learner, chosenPerson, tasks, sentRecords, now }) {
  if (goal.status !== 'active' || !goal.startTime) return [];
  // A11: the clock stops once every task is done, and runs only until the deadline.
  if (tasks.length > 0 && tasks.every(isDone)) return [];
  if (now.getTime() >= deadlineMoment(goal.deadline, learner.timeZone).getTime()) return [];

  const start = clockStart(goal, tasks);
  const periodNumber = warningPeriodNumber(start, now);
  if (periodNumber < 1) return [];

  return recipientsFor({ learner, chosenPerson })
    .map((recipient) => ({
      recipient,
      recipientKind: recipient.kind,
      recipientEmail: recipient.email,
      emailKind: 'warning',
      periodStart: start,
      periodNumber,
    }))
    .filter((wanted) => !sentRecords.some((record) => sameRecord(record, wanted)));
}

// R13: a started goal whose deadline passed with tasks left sends each person one final email.
// A completed goal, or one that ended before it started, sends none.
function planMissedDeadlineEmails({ goal, learner, chosenPerson, sentRecords }) {
  if (goal.status !== 'ended' || !goal.startTime) return [];
  return recipientsFor({ learner, chosenPerson })
    .map((recipient) => ({
      recipient,
      recipientKind: recipient.kind,
      recipientEmail: recipient.email,
      emailKind: 'missed_deadline',
      periodStart: null,
      periodNumber: null,
    }))
    .filter((wanted) => !sentRecords.some((record) => sameRecord(record, wanted)));
}

function writeEmail(planned, { goal, learner, chosenPerson, tasks, now, linkTo }) {
  const progress = calculateProgress({ goal, tasks, timeZone: learner.timeZone, now });
  const dashboardUrl = linkTo('/dashboard.html');
  const stopUrl = chosenPerson ? linkTo(`/chosen-person.html?link=${chosenPerson.linkValue}`) : null;
  const toChosenPerson = planned.recipientKind === 'chosen_person';

  if (planned.emailKind === 'warning') {
    const clock = progress.clock;
    if (toChosenPerson) {
      return emails.warningToChosenPerson({
        learnerName: learner.name,
        goalTarget: goal.target,
        deadline: goal.deadline,
        hoursSinceLastTask: clock.hoursSinceLastTask,
        hasTickedTask: clock.hasTickedTask,
        riskLabel: progress.riskLabel,
        stopUrl,
      });
    }
    return emails.warningToLearner({
      learnerName: learner.name,
      goalTarget: goal.target,
      hoursSinceLastTask: clock.hoursSinceLastTask,
      hasTickedTask: clock.hasTickedTask,
      riskLabel: progress.riskLabel,
      chosenPersonName: chosenPerson && chosenPerson.status === 'confirmed' ? chosenPerson.name : null,
      dashboardUrl,
    });
  }
  if (toChosenPerson) {
    return emails.missedDeadlineToChosenPerson({ learnerName: learner.name, goalTarget: goal.target, deadline: goal.deadline, stopUrl });
  }
  return emails.missedDeadlineToLearner({
    learnerName: learner.name,
    goalTarget: goal.target,
    deadline: goal.deadline,
    doneTasks: progress.doneTasks,
    totalTasks: progress.totalTasks,
    dashboardUrl,
  });
}

async function loadGoalsWithLearners(database, whereClause, params) {
  const result = await database.query(
    `select ${store.goalColumns},
            l.email as "learnerEmail", l.name as "learnerName", l.time_zone as "learnerTimeZone"
     from goal g join learner l on l.id = g.learner_id
     where ${whereClause}
     order by g.id`,
    params,
  );
  return result.rows.map((row) => ({
    goal: row,
    learner: { id: row.learnerId, email: row.learnerEmail, name: row.learnerName, timeZone: row.learnerTimeZone },
  }));
}

async function loadSentRecords(database, goalId, emailKind) {
  const result = await database.query(
    `select recipient_kind as "recipientKind", recipient_email as "recipientEmail", email_kind as "emailKind",
            period_start as "periodStart", period_number as "periodNumber"
     from email_record where goal_id = $1 and email_kind = $2`,
    [goalId, emailKind],
  );
  return result.rows;
}

// The record is written first and claims the email, so two runs at once still send it only once (N5).
// If sending fails, the record is removed again, so the next hourly run retries (rules.md).
async function sendPlannedEmail({ database, sendEmail, planned, context, summary }) {
  const claimed = await database.query(
    `insert into email_record (goal_id, recipient_kind, recipient_email, email_kind, period_start, period_number, sent_at)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict on constraint email_record_once do nothing
     returning id`,
    [context.goal.id, planned.recipientKind, planned.recipientEmail, planned.emailKind, planned.periodStart, planned.periodNumber, context.now],
  );
  if (!claimed.rows[0]) return;
  try {
    const message = writeEmail(planned, context);
    await sendEmail({ to: { email: planned.recipient.email, name: planned.recipient.name }, ...message });
    summary[planned.emailKind === 'warning' ? 'warningsSent' : 'missedDeadlineEmailsSent'] += 1;
  } catch (error) {
    await database.query('delete from email_record where id = $1', [claimed.rows[0].id]);
    summary.failures += 1;
    console.error(`Hourly check: ${planned.emailKind} email for goal ${context.goal.id} failed:`, error.message);
  }
}

async function runHourlyCheck({ database, sendEmail, now, linkTo }) {
  const summary = { goalsEnded: 0, warningsSent: 0, missedDeadlineEmailsSent: 0, failures: 0 };

  // 1. End every open goal whose deadline has passed (R13). Waiting goals end with no email.
  for (const { goal, learner } of await loadGoalsWithLearners(database, `g.status in ('waiting', 'active')`, [])) {
    try {
      const updated = await store.endGoalIfDeadlinePassed(database, goal, learner.timeZone, now);
      if (updated.status === 'ended') summary.goalsEnded += 1;
    } catch (error) {
      summary.failures += 1;
      console.error(`Hourly check: ending goal ${goal.id} failed:`, error.message);
    }
  }

  // 2. Warnings for active goals. One learner's failure must not stop the others (rules.md).
  for (const { goal, learner } of await loadGoalsWithLearners(database, `g.status = 'active'`, [])) {
    try {
      const tasks = await store.findTasks(database, goal.id);
      const chosenPerson = await store.findChosenPerson(database, goal.id);
      const sentRecords = await loadSentRecords(database, goal.id, 'warning');
      const context = { goal, learner, chosenPerson, tasks, now, linkTo };
      for (const planned of planWarningEmails({ goal, learner, chosenPerson, tasks, sentRecords, now })) {
        await sendPlannedEmail({ database, sendEmail, planned, context, summary });
      }
    } catch (error) {
      summary.failures += 1;
      console.error(`Hourly check: warnings for goal ${goal.id} failed:`, error.message);
    }
  }

  // 3. The missed-deadline email for started goals that ended (R13), sent once and retried if it failed.
  const oldestDeadline = addDays(calendarDateInZone(now, 'UTC'), -missedDeadlineRetryDays);
  const endedGoals = await loadGoalsWithLearners(
    database,
    `g.status = 'ended' and g.start_time is not null and g.deadline >= $1`,
    [oldestDeadline],
  );
  for (const { goal, learner } of endedGoals) {
    try {
      const tasks = await store.findTasks(database, goal.id);
      const chosenPerson = await store.findChosenPerson(database, goal.id);
      const sentRecords = await loadSentRecords(database, goal.id, 'missed_deadline');
      const context = { goal, learner, chosenPerson, tasks, now, linkTo };
      for (const planned of planMissedDeadlineEmails({ goal, learner, chosenPerson, sentRecords })) {
        await sendPlannedEmail({ database, sendEmail, planned, context, summary });
      }
    } catch (error) {
      summary.failures += 1;
      console.error(`Hourly check: missed-deadline email for goal ${goal.id} failed:`, error.message);
    }
  }

  return summary;
}

module.exports = { planWarningEmails, planMissedDeadlineEmails, runHourlyCheck };
