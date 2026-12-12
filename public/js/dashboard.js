// S4 · Dashboard: goal, progress, risk estimate and next step on one screen (R10), plus its states:
// no goal, waiting, active, person stopped, completed and ended (design.md).

import { icons } from './icons.js';
import {
  api, applyTheme, escapeHtml, formatDate, initialOf, plural, showErrorScreen, showToast, askToConfirm, whileBusy,
} from './page.js';

const root = document.getElementById('root');
let dashboard = null;

const riskBadges = { on_track: 'badge-success', at_risk: 'badge-warning', high_risk: 'badge-danger' };
const personBadges = {
  confirmed: ['badge-success', 'Confirmed'],
  pending: ['badge-neutral', 'Pending'],
  stopped: ['badge-danger', 'Stopped'],
};

function daysLeftText(daysLeft) {
  if (daysLeft <= 0) return 'Last day';
  return `${plural(daysLeft, 'day')} left`;
}

function renderSkeleton() {
  root.innerHTML = `
    <div class="screen screen-tight dashboard-skeleton" aria-busy="true" role="status" aria-label="Loading your goal">
      <div class="skeleton-header"></div>
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
      <p class="footnote" style="text-align:center">The first visit can take up to a minute.</p>
    </div>`;
}

function accountMenu() {
  return `
    <div class="account-menu">
      <button type="button" class="avatar" data-account aria-label="Account" aria-expanded="false" aria-haspopup="true">${initialOf(dashboard.learner.name)}</button>
      <div class="account-menu-panel" data-account-panel hidden>
        <p>Logged in as ${escapeHtml(dashboard.learner.name)}</p>
        <a href="/settings.html">${icons.gear(18)}Settings</a>
        <button type="button" data-log-out>Log out</button>
      </div>
    </div>`;
}

function topStrip() {
  const goal = dashboard.goal;
  const isOpen = goal && (goal.status === 'waiting' || goal.status === 'active');
  return `
    <div class="top-strip">
      <div class="brand"><span class="brand-tile">${icons.target(17, 2.2)}</span>Goal Tracker</div>
      <nav class="desktop-nav" aria-label="Main">
        <a href="/dashboard.html" aria-current="page">Dashboard</a>
        ${isOpen ? `<a href="/tasks.html?goal=${goal.id}">Tasks</a>` : ''}
        <a href="/goal.html">Goal</a>
      </nav>
      ${accountMenu()}
    </div>`;
}

function header({ small, title, pills = '' }) {
  return `
    <header class="dashboard-header">
      <div class="grow stack gap-4" style="min-width:0">
        <span class="greeting">${escapeHtml(small)}</span>
        <h1 class="title-2">${escapeHtml(title)}</h1>
      </div>
      ${pills}
      ${accountMenu()}
    </header>`;
}

function stoppedBanner(person) {
  return `
    <section class="stopped-banner" role="alert">
      <div class="row" style="align-items:flex-start">
        <div class="alert-tile">${icons.alert(18)}</div>
        <div class="stack gap-4">
          <strong>${escapeHtml(person.name)} stopped emails</strong>
          <span>Warnings go only to you until someone else confirms.</span>
        </div>
      </div>
      <a href="/goal.html?change=person">Choose someone else</a>
    </section>`;
}

function personRow(person, orderClass = '') {
  const [badgeClass, badgeText] = personBadges[person.status];
  return `
    <section class="card person-row ${orderClass}">
      <div class="avatar ${person.status === 'stopped' ? 'avatar-muted' : 'avatar-soft'}" aria-hidden="true">${initialOf(person.name)}</div>
      <div class="grow stack gap-4" style="min-width:0">
        <span style="font-size:15px;font-weight:700">${escapeHtml(person.name)}</span>
        <span class="footnote">Your chosen person</span>
      </div>
      <span class="badge ${badgeClass}">${badgeText}</span>
    </section>`;
}

// ---------- No goal ----------

function renderNoGoal() {
  root.innerHTML = `
    <div class="screen screen-tight">
      ${topStrip()}
      <div class="dashboard-single stack gap-16">
        ${header({ small: 'Welcome', title: `Hi ${dashboard.learner.name}` })}
        <section class="card" style="border-radius:24px;padding:32px 24px 24px;gap:24px">
          <div class="stack gap-16" style="align-items:center;text-align:center">
            <div class="icon-tile icon-tile-large icon-tile-ink">${icons.target(30)}</div>
            <div class="stack gap-8">
              <h2 style="font-size:26px;line-height:32px;font-weight:700;letter-spacing:-0.02em">No goal yet</h2>
              <p class="body-muted">One goal, a real deadline, someone who'll notice.</p>
            </div>
          </div>
          <ol class="steps-list">
            <li><span>1</span><span>Set a goal and its deadline</span></li>
            <li><span>2</span><span>Break it into daily tasks</span></li>
            <li><span>3</span><span>Pick someone who'll notice</span></li>
          </ol>
          <a href="/goal.html" class="button">Set your goal</a>
        </section>
      </div>
    </div>`;
}

// ---------- Waiting ----------

function renderWaiting() {
  const { goal, chosenPerson: person, progress } = dashboard;
  let main;
  if (!person) {
    main = `
      <section class="card card-centered" style="padding:32px 24px 24px;gap:16px">
        <div class="icon-tile icon-tile-large">${icons.people(28)}</div>
        <div class="stack gap-8">
          <h2 class="title-2">Pick someone who'll notice</h2>
          <p class="body-muted">Your goal and its 48-hour clock start the moment your chosen person confirms.</p>
        </div>
        <a href="/goal.html" class="button">Send confirmation request</a>
      </section>`;
  } else if (person.status === 'stopped') {
    main = stoppedBanner(person);
  } else {
    main = `
      <section class="card card-centered" style="padding:32px 24px 24px;gap:16px">
        <div class="icon-tile icon-tile-large">${icons.mail(28)}</div>
        <span class="badge badge-neutral">Pending</span>
        <div class="stack gap-8">
          <h2 class="title-2">Waiting for ${escapeHtml(person.name)} to confirm</h2>
          <p class="body-muted">We emailed ${escapeHtml(person.email)}. Your goal and its 48-hour clock start the moment ${escapeHtml(person.name)} confirms.</p>
        </div>
        <a href="/goal.html?change=person" class="tertiary tertiary-bold" style="padding:10px">Choose someone else</a>
      </section>`;
  }

  root.innerHTML = `
    <div class="screen screen-tight">
      ${topStrip()}
      <div class="dashboard-single stack gap-16 grow">
        ${header({ small: `Hi ${dashboard.learner.name}`, title: goal.target })}
        ${main}
        <section class="card summary-list">
          <div class="summary-row"><span>Deadline</span><span>${formatDate(goal.deadline)}</span></div>
          <div class="summary-row"><span>Tasks written</span><span>${progress.totalTasks}</span></div>
        </section>
        <div class="grow"></div>
        <a href="/tasks.html?goal=${goal.id}" class="button button-secondary">${icons.plus(18, 2)}Add more tasks</a>
      </div>
    </div>`;
}

// ---------- Active ----------

function statusCard({ showLegend = true } = {}) {
  const { progress } = dashboard;
  const total = Math.max(progress.totalTasks, 1);
  const donePercent = (progress.doneTasks / total) * 100;
  const plannedPercent = (progress.plannedTasks / total) * 100;
  return `
    <section class="card order-status" style="gap:16px">
      <div class="row-between">
        <span class="badge badge-large ${riskBadges[progress.risk]}">${progress.riskLabel}</span>
        <span class="estimate-label">ESTIMATE</span>
      </div>
      <div class="row" style="align-items:baseline;gap:10px;flex-wrap:wrap">
        <span class="behind-number">${progress.behindBy}</span>
        <span class="behind-text">${progress.behindBy === 1 ? 'task' : 'tasks'} behind plan</span>
      </div>
      <div class="stack gap-10">
        <div class="progress-track" role="img" aria-label="${progress.doneTasks} done, ${progress.plannedTasks} planned by today, of ${progress.totalTasks}">
          <div class="progress-done" style="width:${donePercent}%"></div>
          <div class="progress-planned" style="left:${plannedPercent}%"></div>
        </div>
        ${showLegend ? `<div class="progress-legend">
          <span class="legend-item"><span class="legend-done"></span>Done ${progress.doneTasks}</span>
          <span class="legend-item"><span class="legend-planned"></span>Planned by today ${progress.plannedTasks}</span>
          <span class="muted mobile-only">of ${progress.totalTasks}</span>
          <span class="muted desktop-only">${progress.totalTasks} ${progress.totalTasks === 1 ? "task" : "tasks"} in total</span>
        </div>` : ""}
      </div>
    </section>`;
}

function nextStepCard() {
  const { nextStep, toDoTasks } = dashboard;
  if (!nextStep) return '';
  const others = toDoTasks.filter((task) => task.id !== nextStep.id);
  return `
    <section class="card card-ink order-next" data-next-step>
      <span class="label-caps">NEXT STEP</span>
      <h2 class="next-step-title">${escapeHtml(nextStep.title)}</h2>
      <button type="button" class="button" data-mark-done>${icons.check(18)}Mark as done</button>
      ${others.length > 0 ? '<button type="button" class="on-ink-link" data-choose-other aria-expanded="false">Choose a different task</button>' : ''}
      <ul class="pick-list" data-pick-list hidden>
        ${others.map((task) => `<li><button type="button" data-pick="${task.id}">${escapeHtml(task.title)}</button></li>`).join('')}
      </ul>
    </section>`;
}

function clockCard() {
  const { progress, chosenPerson: person } = dashboard;
  const clock = progress.clock;
  if (!clock) return '';
  const who = person && person.status === 'confirmed' ? `you and ${escapeHtml(person.name)} get` : 'you get';
  const heading = clock.hasTickedTask
    ? `Last task done ${clock.hoursSinceLastTask} h ago`
    : `Goal started ${clock.hoursSinceLastTask} h ago`;
  const sentence = clock.periodNumber >= 1
    ? `An email went out at ${clock.periodNumber * 48} h. At ${(clock.periodNumber + 1) * 48} h, ${who} another.`
    : `At 48 h, ${who} an email.`;
  const fill = ((48 - clock.hoursUntilEmail) / 48) * 100;
  return `
    <section class="card order-clock" style="gap:14px">
      <div class="row">
        <div class="icon-tile icon-tile-warning">${icons.clock(20)}</div>
        <div class="grow stack gap-4" style="min-width:0">
          <span style="font-size:16px;font-weight:700">${heading}</span>
          <span class="footnote">${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}</span>
        </div>
        <span class="clock-left">${clock.hoursUntilEmail} h left</span>
      </div>
      <div class="clock-bar" role="img" aria-label="${clock.hoursUntilEmail} hours until the next email"><div style="width:${fill}%"></div></div>
    </section>`;
}

function aiCard() {
  if (!dashboard.nextStep) return '';
  return `
    <section class="card order-ai" style="padding:18px 20px;gap:10px" data-ai-card aria-live="polite">
      <span class="label-caps ai-label">${icons.sparkle(14)}AI SUGGESTION</span>
      <p class="muted" data-ai-text style="font-size:15px;line-height:22px">Thinking of a next step…</p>
    </section>`;
}

function upNextCard() {
  const { toDoTasks, recentlyDoneTasks = [], nextStep, goal } = dashboard;
  const upcoming = toDoTasks.filter((task) => task.id !== nextStep?.id).slice(0, 3);
  if (upcoming.length === 0 && recentlyDoneTasks.length === 0) return '';
  const toDoRows = upcoming.map((task) => `
        <li class="task-row" style="padding:0"><span class="checkbox-empty"></span><span class="task-title">${escapeHtml(task.title)}</span></li>`);
  const doneRows = recentlyDoneTasks.map((task) => `
        <li class="task-row is-done" style="padding:0"><span class="check-done" aria-hidden="true"><span>${icons.check(14, 3)}</span></span><span class="task-title">${escapeHtml(task.title)}</span><span class="footnote">Done</span></li>`);
  return `
    <section class="card up-next" style="gap:12px;padding:20px 24px">
      <div class="row-between">
        <h2 class="headline">Up next</h2>
        <a href="/tasks.html?goal=${goal.id}" style="font-size:14px;font-weight:700;padding:8px 0">All tasks</a>
      </div>
      <ul class="task-list" style="border:0">${[...toDoRows, ...doneRows].join('')}
      </ul>
    </section>`;
}

function renderActive() {
  const { goal, chosenPerson: person, progress } = dashboard;
  // The person-stopped design drops the legend and the AI card (v2 canvas, S4 person stopped).
  const isStopped = person?.status === "stopped";
  const pills = `
    <span class="pill desktop-only">Deadline ${formatDate(goal.deadline)}</span>
    <span class="pill pill-days-left">${daysLeftText(progress.daysLeft)}</span>`;
  root.innerHTML = `
    <div class="screen screen-tight">
      ${topStrip()}
      ${header({ small: `Hi ${dashboard.learner.name}`, title: goal.target, pills })}
      ${person && person.status === 'stopped' ? stoppedBanner(person) : ''}
      <div class="dashboard-columns">
        <div>${statusCard({ showLegend: !isStopped })}${clockCard()}${upNextCard()}</div>
        <div>${nextStepCard()}${isStopped ? "" : aiCard()}${person ? personRow(person, 'order-person') : ''}</div>
      </div>
    </div>`;
  wireActive();
  loadAiSuggestion();
}

function wireActive() {
  root.querySelector('[data-mark-done]')?.addEventListener('click', (event) => markDone(event.currentTarget));
  const chooseOther = root.querySelector('[data-choose-other]');
  chooseOther?.addEventListener('click', () => {
    const list = root.querySelector('[data-pick-list]');
    list.hidden = !list.hidden;
    chooseOther.setAttribute('aria-expanded', String(!list.hidden));
    chooseOther.textContent = list.hidden ? 'Choose a different task' : 'Keep this one';
  });
  root.querySelectorAll('[data-pick]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        await api('POST', `/goals/${dashboard.goal.id}/next-step`, { taskId: Number(button.dataset.pick) });
        await reload();
      } catch (error) {
        showToast(error.message);
      }
    });
  });
}

// R4: the exact time is recorded by the server. R13: the last tick asks first.
async function markDone(button) {
  const taskId = dashboard.nextStep.id;
  try {
    await whileBusy(button, 'Saving…', async () => {
      try {
        await api('POST', `/tasks/${taskId}/tick`);
      } catch (error) {
        if (!error.body?.needsConfirmation) throw error;
        const sure = await askToConfirm({
          heading: 'This completes your goal — sure?',
          sentence: "A completed goal is final: its tasks can't be unticked afterwards.",
          confirmLabel: 'Yes, complete my goal',
          cancelLabel: 'Not yet',
        });
        if (!sure) return;
        await api('POST', `/tasks/${taskId}/tick`, { confirmCompletion: true });
      }
    });
    await reload();
  } catch (error) {
    showToast(error.message);
  }
}

// R12: if the AI fails, the card simply shows the next unticked task and nothing breaks.
async function loadAiSuggestion() {
  const card = root.querySelector('[data-ai-card]');
  if (!card) return;
  const text = card.querySelector('[data-ai-text]');
  const goalId = dashboard.goal.id;
  let suggestion = null;
  try {
    suggestion = (await api('GET', `/goals/${goalId}/ai-suggestion`)).suggestion;
  } catch {
    suggestion = null;
  }
  if (!root.contains(card)) return;
  if (!suggestion) {
    text.className = '';
    text.style.cssText = 'font-size:15px;line-height:22px';
    text.textContent = `Your next unticked task: ${dashboard.nextStep.title}`;
    return;
  }
  text.className = '';
  text.style.cssText = 'font-size:15px;line-height:22px';
  text.textContent = suggestion;
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'tertiary tertiary-bold';
  add.style.cssText = 'align-self:flex-start;font-size:14px;padding:6px 0';
  add.textContent = '+ Add as a task';
  add.addEventListener('click', async () => {
    try {
      // Text only: the learner adds it themselves, and it is not saved otherwise (decisions.md).
      await whileBusy(add, 'Adding…', () => api('POST', `/goals/${goalId}/tasks`, { title: suggestion.slice(0, 200) }));
      add.replaceWith(Object.assign(document.createElement('span'), { className: 'footnote', textContent: 'Added to your tasks.' }));
    } catch (error) {
      showToast(error.message);
    }
  });
  card.append(add);
}

// ---------- Completed and ended ----------

function renderOutcome() {
  const { goal, progress, chosenPerson: person, finalEmailSent } = dashboard;
  const completed = goal.status === 'completed';
  const percent = progress.totalTasks ? (progress.doneTasks / progress.totalTasks) * 100 : 0;
  const tasksLeft = progress.totalTasks - progress.doneTasks;

  let heading;
  let sentence;
  let mark;
  if (completed) {
    heading = 'Goal completed';
    sentence = `${goal.target} — every task done before the deadline.`;
    mark = `<div class="outcome-ring outcome-ring-success"><div>${icons.check(28, 2.6)}</div></div>`;
  } else {
    mark = `<div class="outcome-ring outcome-ring-danger">${icons.flag(32)}</div>`;
    if (finalEmailSent) {
      heading = 'Deadline passed';
      const who = person && person.status === 'confirmed' ? `You and ${person.name} each got one final email.` : 'You got one final email.';
      sentence = `The goal ended on ${formatDate(goal.deadline)} with ${plural(tasksLeft, 'task')} left. ${who}`;
    } else if (progress.deadlinePassed) {
      heading = 'Deadline passed';
      sentence = `The deadline passed on ${formatDate(goal.deadline)} before anyone confirmed, so the goal never started.`;
    } else {
      heading = 'Goal abandoned';
      sentence = 'You abandoned this goal before it started. Nothing was sent to anyone.';
    }
  }

  root.innerHTML = `
    <div class="screen screen-tight">
      ${topStrip()}
      <div class="dashboard-single stack gap-16 grow">
        ${header({ small: `Hi ${dashboard.learner.name}`, title: completed ? 'Well done' : goal.target })}
        <div class="grow stack" style="justify-content:center">
          <section class="card outcome-card">
            ${mark}
            <div class="stack gap-8">
              <h2 style="font-size:28px;line-height:34px;font-weight:700;letter-spacing:-0.02em">${heading}</h2>
              <p class="body-muted">${escapeHtml(sentence)}</p>
            </div>
            <div class="final-count">
              <div class="row-between" style="align-items:baseline">
                <span style="font-size:14px;font-weight:600" class="muted">Tasks done</span>
                <span class="final-count-number">${progress.doneTasks} <small>of ${progress.totalTasks}</small></span>
              </div>
              <div class="final-track ${completed ? 'final-track-complete' : ''}"><div style="width:${completed ? 100 : percent}%"></div></div>
            </div>
            <a href="/goal.html" class="button">Start a new goal</a>
          </section>
        </div>
      </div>
    </div>`;
}

// ---------- Shared ----------

function wireAccountMenus() {
  root.querySelectorAll('.account-menu').forEach((menu) => {
    const button = menu.querySelector('[data-account]');
    const panel = menu.querySelector('[data-account-panel]');
    button.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      button.setAttribute('aria-expanded', String(!panel.hidden));
    });
    menu.querySelector('[data-log-out]').addEventListener('click', async () => {
      try {
        await api('POST', '/log-out');
      } finally {
        window.location.href = '/';
      }
    });
  });
}

document.addEventListener('click', (event) => {
  if (!event.target.closest('.account-menu')) {
    root.querySelectorAll('[data-account-panel]').forEach((panel) => { panel.hidden = true; });
  }
});

function render() {
  const views = { none: renderNoGoal, waiting: renderWaiting, active: renderActive, completed: renderOutcome, ended: renderOutcome };
  views[dashboard.state]();
  wireAccountMenus();
}

async function reload() {
  dashboard = await api('GET', '/dashboard');
  // The account's choice wins, so a new device picks it up after log-in.
  applyTheme(dashboard.learner.theme);
  render();
}

async function start() {
  renderSkeleton();
  try {
    await reload();
  } catch {
    showErrorScreen(root, { onRetry: start });
  }
}

start();
