// S3 · Tasks: add, edit and reorder the goal's tasks; delete only before the goal starts (R3, R8).
// Ticking happens on the dashboard; unticking happens here, from the "Completed" group (R4).

import { icons } from './icons.js';
import {
  api, escapeHtml, formatDate, plural, showErrorScreen, showFieldError, clearFieldError,
  showToast, askToConfirm,
} from './page.js';

const root = document.getElementById('root');
let goalId = Number(new URLSearchParams(window.location.search).get('goal'));
let state = null;

function isDone(task) {
  return task.completedAt !== null;
}

function skeletonRows() {
  return Array.from({ length: 3 }, () => `
    <div class="skeleton-row"><span class="checkbox-empty"></span><span class="skeleton-bar" style="width:60%"></span></div>`).join('');
}

function renderSkeleton() {
  root.innerHTML = `
    <div class="screen" aria-busy="true">
      <div class="top-bar"><a href="/dashboard.html" class="icon-link" aria-label="Back to dashboard">${icons.back(22)}</a></div>
      <h1 class="title">Break it into daily tasks</h1>
      <div class="task-list" role="status" aria-label="Loading your tasks">${skeletonRows()}</div>
    </div>`;
}

function toDoRow(task, { canDelete, canEdit }) {
  return `
    <li class="task-row" data-task-id="${task.id}">
      <span class="checkbox-empty" aria-hidden="true"></span>
      ${canEdit
        ? `<button type="button" class="task-title" data-edit aria-label="Edit task: ${escapeHtml(task.title)}">${escapeHtml(task.title)}</button>`
        : `<span class="task-title">${escapeHtml(task.title)}</span>`}
      ${canDelete ? `<button type="button" class="row-action delete" data-delete aria-label="Delete task: ${escapeHtml(task.title)}">${icons.trash(18)}</button>` : ''}
      ${canEdit ? `<button type="button" class="row-action drag-handle" data-drag aria-label="Move task: ${escapeHtml(task.title)}. Use the up and down arrow keys.">${icons.grip(18)}</button>` : ''}
    </li>`;
}

function doneRow(task, { canUntick }) {
  const check = `<span>${icons.check(14, 3)}</span>`;
  return `
    <li class="task-row" data-task-id="${task.id}">
      ${canUntick
        ? `<button type="button" class="check-done" data-untick aria-label="Untick: ${escapeHtml(task.title)}">${check}</button>`
        : `<span class="check-done" aria-hidden="true">${check}</span>`}
      <span class="task-title">${escapeHtml(task.title)}</span>
    </li>`;
}

function render() {
  const { goal, tasks, chosenPerson } = state;
  const isWaiting = goal.status === 'waiting';
  const isOpen = goal.status === 'waiting' || goal.status === 'active';
  const toDo = tasks.filter((task) => !isDone(task));
  const done = tasks.filter(isDone);
  const continueHref = isWaiting && !chosenPerson ? '/goal.html' : '/dashboard.html';

  const list = tasks.length === 0
    ? `
      <div class="empty-card">
        <div class="icon-tile icon-tile-large">${icons.list(28)}</div>
        <div class="stack gap-6">
          <h2 style="font-size:19px;line-height:26px;font-weight:700">No tasks yet</h2>
          <p class="body-muted">Add the first small step — something you can finish today.</p>
        </div>
      </div>`
    : `
      ${toDo.length > 0 ? `
      <div class="stack gap-10">
        <div class="list-heading"><span>To do · ${toDo.length}</span><span>${plural(tasks.length, 'task')} in total</span></div>
        <ul class="task-list" data-to-do-list>
          ${toDo.map((task) => toDoRow(task, { canDelete: isWaiting, canEdit: isOpen })).join('')}
        </ul>
      </div>` : ''}
      ${done.length > 0 ? `
      <div class="stack gap-10">
        <span class="list-heading">Completed</span>
        <ul class="task-list task-list-done">
          ${done.map((task) => doneRow(task, { canUntick: goal.status === 'active' })).join('')}
        </ul>
      </div>` : ''}`;

  root.innerHTML = `
    <div class="screen">
      <div class="top-bar">
        <a href="${isOpen ? '/goal.html' : '/dashboard.html'}" class="icon-link" aria-label="${isOpen ? 'Back to goal' : 'Back to dashboard'}">${icons.back(22)}</a>
        ${isWaiting ? '<span class="step-count">Step 2 of 2</span>' : ''}
      </div>
      <div class="stack gap-12">
        <h1 class="title">Break it into daily tasks</h1>
        <div class="chip">${icons.target(15)}${escapeHtml(goal.target)} · ${formatDate(goal.deadline)}</div>
      </div>
      ${isOpen ? `
      <form class="stack gap-8" data-add-form novalidate>
        <div class="row add-task-row" style="gap:10px">
          <label for="new-task" class="visually-hidden">New task</label>
          <input id="new-task" class="input input-large" type="text" maxlength="200" placeholder="Add a task you can finish in a day" autocomplete="off" style="flex-grow:1;min-width:0">
          <button type="submit" class="button button-square" aria-label="Add task">${icons.plus(22)}</button>
        </div>
      </form>` : ''}
      ${list}
      <div class="grow"></div>
      <div class="stack gap-10">
        ${tasks.length === 0
          ? '<button type="button" class="button" disabled>Continue</button><p class="footnote" style="text-align:center">Add at least one task to continue.</p>'
          : `<a href="${continueHref}" class="button">Continue</a>`}
      </div>
    </div>`;

  wireUp();
}

function wireUp() {
  const addForm = root.querySelector('[data-add-form]');
  const newTask = root.querySelector('#new-task');
  newTask?.addEventListener('input', () => clearFieldError(newTask));
  addForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const addButton = addForm.querySelector('button');
    const title = newTask.value;
    if (!title.trim()) {
      showFieldError(newTask, 'Write the task in a few words.');
      return;
    }
    addButton.disabled = true;
    try {
      const task = await api('POST', `/goals/${goalId}/tasks`, { title });
      state.tasks.push(task);
      render();
      root.querySelector('#new-task').focus();
    } catch (error) {
      addButton.disabled = false;
      // The typed text stays in the field (design.md, S3 error).
      showFieldError(newTask, error.status === 400 ? error.message : "That didn't save. Try again.");
    }
  });

  root.querySelectorAll('[data-edit]').forEach((button) => button.addEventListener('click', () => startEditing(button)));
  root.querySelectorAll('[data-delete]').forEach((button) => button.addEventListener('click', () => deleteTask(button)));
  root.querySelectorAll('[data-untick]').forEach((button) => button.addEventListener('click', () => untickTask(button)));
  root.querySelectorAll('[data-drag]').forEach((handle) => {
    handle.addEventListener('pointerdown', (event) => startDragging(event, handle));
    handle.addEventListener('keydown', (event) => moveWithKeys(event, handle));
  });
}

function taskIdOf(element) {
  return Number(element.closest('[data-task-id]').dataset.taskId);
}

function startEditing(button) {
  const taskId = taskIdOf(button);
  const task = state.tasks.find((candidate) => candidate.id === taskId);
  const input = document.createElement('input');
  input.className = 'input task-edit';
  input.id = `edit-${taskId}`;
  input.maxLength = 200;
  input.value = task.title;
  input.setAttribute('aria-label', 'Task title');
  button.replaceWith(input);
  input.focus();
  input.select();

  let finished = false;
  async function finish(save) {
    if (finished) return;
    finished = true;
    const title = input.value.trim();
    if (!save || !title || title === task.title) {
      render();
      return;
    }
    input.disabled = true;
    try {
      await api('PATCH', `/tasks/${taskId}`, { title });
      task.title = title;
      render();
    } catch (error) {
      finished = false;
      input.disabled = false;
      showFieldError(input, error.status === 400 ? error.message : "That didn't save. Try again.");
    }
  }
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); finish(true); }
    if (event.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

async function deleteTask(button) {
  const taskId = taskIdOf(button);
  button.disabled = true;
  try {
    await api('DELETE', `/tasks/${taskId}`);
    state.tasks = state.tasks.filter((task) => task.id !== taskId);
    render();
  } catch (error) {
    button.disabled = false;
    // "Tasks are locked once the goal starts — that's the deal" / "The request Sara got promised at least one task".
    showToast(error.message);
  }
}

async function untickTask(button) {
  const confirmed = await askToConfirm({
    heading: 'Untick this task?',
    sentence: 'The 48-hour clock goes back to your last task that is still ticked.',
    confirmLabel: 'Untick',
    cancelLabel: 'Keep it done',
  });
  if (!confirmed) return;
  const taskId = taskIdOf(button);
  try {
    await api('POST', `/tasks/${taskId}/untick`);
    state.tasks.find((task) => task.id === taskId).completedAt = null;
    render();
  } catch (error) {
    showToast(error.message);
  }
}

// Saves the to-do order shown on screen. Ticked tasks keep their stored places.
async function saveOrder() {
  const list = root.querySelector('[data-to-do-list]');
  const orderedIds = [...list.querySelectorAll('[data-task-id]')].map((row) => Number(row.dataset.taskId));
  try {
    await api('PUT', `/goals/${goalId}/task-order`, { taskIds: orderedIds });
    await reload();
  } catch (error) {
    showToast(error.message);
    await reload();
  }
}

function startDragging(event, handle) {
  const row = handle.closest('.task-row');
  const list = row.parentElement;
  const startOrder = [...list.children].map((child) => child.dataset.taskId).join(',');
  row.classList.add('is-dragging');
  handle.setPointerCapture(event.pointerId);

  function onMove(moveEvent) {
    const siblings = [...list.children].filter((child) => child !== row);
    const below = siblings.find((sibling) => {
      const box = sibling.getBoundingClientRect();
      return moveEvent.clientY < box.top + box.height / 2;
    });
    if (below) list.insertBefore(row, below);
    else list.append(row);
  }
  function onUp() {
    row.classList.remove('is-dragging');
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onUp);
    handle.removeEventListener('pointercancel', onUp);
    const endOrder = [...list.children].map((child) => child.dataset.taskId).join(',');
    if (endOrder !== startOrder) saveOrder();
  }
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp);
  handle.addEventListener('pointercancel', onUp);
}

function moveWithKeys(event, handle) {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  event.preventDefault();
  const row = handle.closest('.task-row');
  const target = event.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
  if (!target) return;
  if (event.key === 'ArrowUp') target.before(row);
  else target.after(row);
  handle.focus();
  saveOrder();
}

async function reload() {
  state = await api('GET', `/goals/${goalId}/tasks`);
  render();
}

async function start() {
  renderSkeleton();
  try {
    if (!goalId) {
      const current = await api('GET', '/goals/current');
      if (!current.goal) {
        window.location.replace('/dashboard.html');
        return;
      }
      goalId = current.goal.id;
    }
    await reload();
  } catch {
    showErrorScreen(root, {
      heading: "We couldn't load your tasks",
      sentence: 'Nothing is lost — your tasks and the 48-hour clock are safe on the server.',
      onRetry: start,
    });
  }
}

start();
