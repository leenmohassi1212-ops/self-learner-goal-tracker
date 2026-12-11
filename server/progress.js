// The one place progress, risk, the next step and the 48-hour clock are calculated.
// The dashboard and the emails both use it, so they can never disagree (rules.md).

const { calendarDateInZone, daysBetween, deadlineMoment } = require('./time');

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;
const WARNING_AFTER_HOURS = 48;

const riskLabels = {
  on_track: 'On track',
  at_risk: 'At risk',
  high_risk: 'High risk',
};

function isDone(task) {
  return task.completedAt !== null && task.completedAt !== undefined;
}

function byPosition(first, second) {
  return first.position - second.position;
}

// R5: a straight line from the start date (day 0) to the deadline, rounded down to a whole task.
function plannedTasksByToday({ totalTasks, startDate, deadline, today }) {
  const totalDays = daysBetween(startDate, deadline);
  if (totalDays <= 0) return totalTasks;
  const elapsedDays = Math.min(Math.max(daysBetween(startDate, today), 0), totalDays);
  return Math.floor((totalTasks * elapsedDays) / totalDays);
}

// R6: On track when not behind; At risk when behind by under 20% of all tasks;
// High risk at 20% or more, or once the deadline has passed with tasks left.
function riskLevel({ behindBy, totalTasks, deadlinePassed, tasksLeft }) {
  if (deadlinePassed && tasksLeft > 0) return 'high_risk';
  if (behindBy <= 0) return 'on_track';
  // behindBy / totalTasks >= 20%, without floating-point rounding.
  return behindBy * 5 >= totalTasks ? 'high_risk' : 'at_risk';
}

// R9 and R4: the clock counts from the most recent task still ticked, or the goal's start if none are.
function clockStart(goal, tasks) {
  const tickTimes = tasks.filter(isDone).map((task) => new Date(task.completedAt).getTime());
  if (tickTimes.length > 0) return new Date(Math.max(...tickTimes));
  return goal.startTime ? new Date(goal.startTime) : null;
}

// Which 48-hour block the learner is in: 0 = under 48 hours, 1 = 48 to 96 hours, and so on (A22, A24).
function warningPeriodNumber(start, now) {
  return Math.floor((now.getTime() - start.getTime()) / (WARNING_AFTER_HOURS * MILLISECONDS_PER_HOUR));
}

// R7: the learner's own pick while it is still unticked, otherwise the next unticked task in order.
function nextStep(tasks, pickedTaskId) {
  const toDo = tasks.filter((task) => !isDone(task)).sort(byPosition);
  const picked = toDo.find((task) => task.id === pickedTaskId);
  return picked || toDo[0] || null;
}

function calculateProgress({ goal, tasks, timeZone, now }) {
  const totalTasks = tasks.length;
  const doneTasks = tasks.filter(isDone).length;
  const tasksLeft = totalTasks - doneTasks;
  const today = calendarDateInZone(now, timeZone);
  const deadlinePassed = now.getTime() >= deadlineMoment(goal.deadline, timeZone).getTime();
  const daysLeft = Math.max(0, daysBetween(today, goal.deadline));

  let plannedTasks = 0;
  if (goal.startTime) {
    plannedTasks = deadlinePassed
      ? totalTasks
      : plannedTasksByToday({ totalTasks, startDate: calendarDateInZone(new Date(goal.startTime), timeZone), deadline: goal.deadline, today });
  }
  const behindBy = Math.max(0, plannedTasks - doneTasks);
  const risk = riskLevel({ behindBy, totalTasks, deadlinePassed, tasksLeft });

  const start = clockStart(goal, tasks);
  let clock = null;
  if (start) {
    const hoursSinceLastTask = Math.floor((now.getTime() - start.getTime()) / MILLISECONDS_PER_HOUR);
    clock = {
      startedAt: start.toISOString(),
      hasTickedTask: doneTasks > 0,
      hoursSinceLastTask,
      // After 48 hours, the next email comes at 96, then 144 (A22).
      hoursUntilEmail: WARNING_AFTER_HOURS - (hoursSinceLastTask % WARNING_AFTER_HOURS),
      periodNumber: warningPeriodNumber(start, now),
    };
  }

  return {
    totalTasks,
    doneTasks,
    tasksLeft,
    plannedTasks,
    behindBy,
    risk,
    riskLabel: riskLabels[risk],
    daysLeft,
    deadlinePassed,
    clock,
  };
}

module.exports = {
  WARNING_AFTER_HOURS,
  riskLabels,
  isDone,
  byPosition,
  plannedTasksByToday,
  riskLevel,
  clockStart,
  warningPeriodNumber,
  nextStep,
  calculateProgress,
};
