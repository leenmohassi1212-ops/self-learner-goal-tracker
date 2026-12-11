// S2 · Goal: set the target, type, deadline, career note and chosen person; edit or abandon a waiting goal;
// replace a chosen person (R2, R8, R13, N11).

import { icons } from './icons.js';
import {
  api, RequestFailed, escapeHtml, showLoadingScreen, showErrorScreen, showFieldError, clearFieldError,
  whileBusy, showToast, askToConfirm,
} from './page.js';

const root = document.getElementById('root');
const wantsNewPerson = new URLSearchParams(window.location.search).get('change') === 'person';

// The chosen person's name and email wait here while the learner adds tasks, because the request
// can only go out once the goal has at least one task (R8). Nothing is emailed until they press Send.
const draftKey = (goalId) => `chosen-person-draft:${goalId}`;

const fieldIds = {
  target: 'goal-target', goalType: 'type-exam', deadline: 'deadline', careerNote: 'career-note',
  personName: 'person-name', personEmail: 'person-email',
};

function todayInBrowser() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function render({ goal, careerNote, chosenPerson, taskCount }) {
  const isNew = !goal;
  const isActive = goal?.status === 'active';
  const locked = isActive ? 'disabled' : '';
  const goalType = goal?.goalType || 'exam';

  const draft = goal ? JSON.parse(sessionStorage.getItem(draftKey(goal.id)) || 'null') : null;
  // After the start, a person can be replaced only if they stopped (R8).
  const personLocked = isActive && chosenPerson && chosenPerson.status !== 'stopped';
  const showCurrentPerson = chosenPerson && !wantsNewPerson && chosenPerson.status !== 'stopped';
  const personName = showCurrentPerson ? chosenPerson.name : (draft?.name || '');
  const personEmail = showCurrentPerson ? chosenPerson.email : (draft?.email || '');
  const needsTasks = taskCount === 0;

  let personFootnote = '';
  if (needsTasks) {
    personFootnote = `<p class="footnote" style="text-align:center">
      <button type="button" class="tertiary" data-add-tasks style="padding:6px;min-height:0;font-size:13px">Add at least one task first</button></p>`;
  } else if (personLocked) {
    personFootnote = `<p class="footnote" style="text-align:center">You can choose someone else only if ${escapeHtml(chosenPerson.name)} stops emails.</p>`;
  } else if (chosenPerson && chosenPerson.status === 'pending' && !wantsNewPerson) {
    personFootnote = `<p class="footnote" style="text-align:center">Waiting for ${escapeHtml(chosenPerson.name)} to confirm. Sending again replaces the first request.</p>`;
  }

  root.innerHTML = `
    <div class="screen">
      <div class="top-bar">
        <a href="/dashboard.html" class="icon-link" aria-label="Back to dashboard">${icons.back(22)}</a>
        ${isActive ? '' : '<span class="step-count">Step 1 of 2</span>'}
      </div>
      <div class="stack gap-6">
        <h1 class="title">${isActive ? 'Your goal' : 'Set your goal'}</h1>
        <p class="muted" style="font-size:15px;line-height:22px">${isActive ? "The goal and deadline are locked once it starts — that's the deal." : 'One goal at a time, with a real deadline.'}</p>
      </div>

      <form class="card" id="goal-form" novalidate>
        <div class="field">
          <label for="goal-target">Goal</label>
          <input id="goal-target" class="input" type="text" maxlength="120" placeholder="e.g. Pass AWS Cloud Practitioner" value="${escapeHtml(goal?.target || '')}" ${locked}>
        </div>
        <div class="field">
          <span class="field-label" id="type-label">Type</span>
          <div class="choice-grid" role="group" aria-labelledby="type-label">
            <button type="button" class="choice" id="type-exam" data-type="exam" aria-pressed="${goalType === 'exam'}" ${locked}>${icons.calendar(18)}Exam date</button>
            <button type="button" class="choice" data-type="self_set" aria-pressed="${goalType === 'self_set'}" ${locked}>${icons.flag(18)}Self-set</button>
          </div>
        </div>
        <div class="field">
          <label for="deadline">Deadline</label>
          <input id="deadline" class="input" type="date" min="${todayInBrowser()}" value="${escapeHtml(goal?.deadline || '')}" ${locked}>
        </div>
        <div class="field">
          <label for="career-note">Career note <span class="field-optional">— optional</span></label>
          <input id="career-note" class="input" type="text" maxlength="300" placeholder="e.g. moving into cloud engineering" value="${escapeHtml(careerNote || '')}">
        </div>
        ${isNew ? '' : '<button type="submit" class="button button-secondary" data-save>Save changes</button>'}
      </form>

      <form class="card" id="person-form" novalidate>
        <div class="row" style="align-items:flex-start;gap:14px">
          <div class="icon-tile">${icons.people(20)}</div>
          <div class="stack gap-4">
            <h2 class="headline">Your chosen person</h2>
            <p class="muted" style="font-size:14px;line-height:21px">They're emailed only after 48 hours with no task done. Your goal starts when they confirm.</p>
          </div>
        </div>
        <div class="field">
          <label for="person-name">Their name</label>
          <input id="person-name" class="input" type="text" maxlength="80" autocomplete="off" placeholder="e.g. Sara" value="${escapeHtml(personName)}" ${personLocked ? 'disabled' : ''}>
        </div>
        <div class="field">
          <label for="person-email">Their email</label>
          <input id="person-email" class="input" type="email" autocomplete="off" placeholder="sara@example.com" value="${escapeHtml(personEmail)}" ${personLocked ? 'disabled' : ''}>
        </div>
        <div class="stack gap-10">
          <button type="submit" class="button" data-send ${needsTasks || personLocked ? 'disabled' : ''}>Send confirmation request</button>
          ${personFootnote}
          <p class="field-error" data-send-error hidden></p>
        </div>
      </form>

      ${goal && goal.status === 'waiting' ? '<button type="button" class="tertiary tertiary-danger" data-abandon>Abandon this goal</button>' : ''}
      ${goal && !needsTasks ? `<a href="/tasks.html?goal=${goal.id}" class="tertiary" style="text-align:center">${isActive ? 'See your tasks' : 'Edit your tasks'}</a>` : ''}
    </div>`;

  wireUp({ goal, isNew, isActive });
  if (wantsNewPerson) root.querySelector('#person-name')?.focus();
}

function readGoalForm() {
  return {
    target: root.querySelector('#goal-target').value,
    goalType: root.querySelector('[data-type][aria-pressed="true"]').dataset.type,
    deadline: root.querySelector('#deadline').value,
    careerNote: root.querySelector('#career-note').value,
  };
}

function showError(error) {
  if (error instanceof RequestFailed && error.body.field && fieldIds[error.body.field]) {
    showFieldError(root.querySelector(`#${fieldIds[error.body.field]}`), error.message);
    return true;
  }
  return false;
}

// Saves the goal: creates it the first time, edits it while it waits. Returns its id.
async function saveGoal(goal) {
  if (!goal) {
    const created = await api('POST', '/goals', readGoalForm());
    return created.id;
  }
  await api('PUT', `/goals/${goal.id}`, readGoalForm());
  return goal.id;
}

function wireUp({ goal, isNew, isActive }) {
  root.querySelectorAll('.input').forEach((input) => input.addEventListener('input', () => clearFieldError(input)));

  root.querySelectorAll('[data-type]').forEach((button) => {
    button.addEventListener('click', () => {
      root.querySelectorAll('[data-type]').forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
    });
  });

  root.querySelector('#goal-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isNew) return;
    const button = root.querySelector('[data-save]');
    try {
      await whileBusy(button, 'Saving…', () => saveGoal(goal));
      button.textContent = 'Saved';
      setTimeout(() => { button.textContent = 'Save changes'; }, 2000);
    } catch (error) {
      if (!showError(error)) showToast(error.message);
    }
  });

  // "Add at least one task first": save the goal (no email), keep the person's details for later, go to S3.
  root.querySelector('[data-add-tasks]')?.addEventListener('click', async (event) => {
    const link = event.currentTarget;
    try {
      const goalId = await whileBusy(link, 'Saving…', () => saveGoal(goal));
      sessionStorage.setItem(draftKey(goalId), JSON.stringify({
        name: root.querySelector('#person-name').value,
        email: root.querySelector('#person-email').value,
      }));
      window.location.href = `/tasks.html?goal=${goalId}`;
    } catch (error) {
      if (!showError(error)) showToast(error.message);
    }
  });

  root.querySelector('#person-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = root.querySelector('[data-send]');
    if (button.disabled) return;
    const sendError = root.querySelector('[data-send-error]');
    sendError.hidden = true;
    try {
      await whileBusy(button, 'Sending…', async () => {
        if (!isActive) await saveGoal(goal);
        await api('POST', `/goals/${goal.id}/chosen-person`, {
          name: root.querySelector('#person-name').value,
          email: root.querySelector('#person-email').value,
        });
      });
      sessionStorage.removeItem(draftKey(goal.id));
      window.location.href = '/dashboard.html';
    } catch (error) {
      if (showError(error)) return;
      sendError.innerHTML = `${icons.errorCircle(16)}<span>${escapeHtml(error.message)}</span>`;
      sendError.hidden = false;
    }
  });

  root.querySelector('[data-abandon]')?.addEventListener('click', async (event) => {
    const confirmed = await askToConfirm({
      heading: 'Abandon this goal?',
      sentence: 'It hasn\'t started yet, so nothing is at stake. Your chosen person\'s link will stop working.',
      confirmLabel: 'Abandon goal',
      cancelLabel: 'Keep it',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await whileBusy(event.currentTarget, 'Abandoning…', () => api('POST', `/goals/${goal.id}/abandon`));
      sessionStorage.removeItem(draftKey(goal.id));
      window.location.href = '/dashboard.html';
    } catch (error) {
      showToast(error.message);
    }
  });
}

async function start() {
  showLoadingScreen(root);
  try {
    render(await api('GET', '/goals/current'));
  } catch {
    showErrorScreen(root, { onRetry: start });
  }
}

start();
