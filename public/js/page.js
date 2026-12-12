// Shared by every screen: talking to the server, the shared loading and error states (design.md),
// field errors, busy buttons and small dialogs.

import { icons, spinnerRing } from './icons.js';

export function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// A server answer that wasn't OK. Its message is always a plain sentence (rules.md).
export class RequestFailed extends Error {
  constructor(status, body) {
    super(body.message || "That didn't go through. Try again.");
    this.status = status;
    this.body = body;
  }
}

export async function api(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new RequestFailed(0, { message: "We couldn't reach the server. Check your connection and try again." });
  }
  let parsed = {};
  try { parsed = await response.json(); } catch { /* an empty or non-JSON answer */ }
  const onLogInScreen = window.location.pathname === '/' || window.location.pathname === '/index.html';
  if (response.status === 401 && !onLogInScreen && !path.startsWith('/chosen-person')) {
    window.location.href = '/';
    // Never resolves: the page is leaving.
    return new Promise(() => {});
  }
  if (!response.ok) throw new RequestFailed(response.status, parsed);
  return parsed;
}

// Light or dark, as chosen in Settings. Kept in this browser too so theme.js can apply it before the page draws.
export function applyTheme(theme) {
  const dark = theme === 'dark';
  if (dark) document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', dark ? 'dark' : 'light');
  try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* storage blocked */ }
}

// 'YYYY-MM-DD' → '31 Dec 2026' (or '31 December 2026' with long: true).
export function formatDate(dateText, { long = false } = {}) {
  const [year, month, day] = dateText.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: long ? 'long' : 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

export function initialOf(name) {
  return escapeHtml((name || '?').trim().charAt(0).toUpperCase());
}

export function plural(count, word, pluralWord = `${word}s`) {
  return `${count} ${count === 1 ? word : pluralWord}`;
}

// The shared loading state: logo inside a spinning arc, and the server-wake note (Render sleeps, stack.md).
export function showLoadingScreen(root, heading = 'Loading your goal…') {
  root.innerHTML = `
    <div class="state-screen" role="status" aria-live="polite">
      <div class="state-center">
        <div class="loading-mark">${spinnerRing}<div class="logo-tile">${icons.target(28)}</div></div>
        <div class="stack gap-8">
          <h1 style="font-size:20px;line-height:26px;font-weight:700">${escapeHtml(heading)}</h1>
          <p class="footnote" style="font-size:14px;line-height:21px">The first visit can take up to a minute.</p>
        </div>
      </div>
    </div>`;
}

// The shared error screen (v2): what failed, that nothing is lost, Try again, Back to log in.
export function showErrorScreen(root, {
  heading = "We couldn't load your goal",
  sentence = 'Nothing is lost — your tasks and the 48-hour clock are safe on the server.',
  onRetry = () => window.location.reload(),
  showBackToLogIn = true,
} = {}) {
  root.innerHTML = `
    <div class="state-screen">
      <div class="brand"><span class="brand-tile">${icons.target(17, 2.2)}</span>Goal Tracker</div>
      <main role="alert" class="state-center">
        <div class="error-mark"><div>${icons.cloudOff(30)}</div></div>
        <div class="stack gap-10">
          <h1 style="font-size:26px;line-height:32px;font-weight:700;letter-spacing:-0.02em">${escapeHtml(heading)}</h1>
          <p class="body-large-muted">${escapeHtml(sentence)}</p>
        </div>
        <div class="hint-box">${icons.clock(18)}<span>If the app was idle, the first try can take up to a minute.</span></div>
      </main>
      <div class="stack gap-8">
        <button type="button" class="button" data-retry>${icons.refresh(18)}Try again</button>
        ${showBackToLogIn ? '<a href="/" class="tertiary tertiary-muted" style="height:48px;display:flex;align-items:center;justify-content:center">Back to log in</a>' : ''}
      </div>
    </div>`;
  root.querySelector('[data-retry]').addEventListener('click', onRetry);
}

// Field-level error: red border and a sentence under the field (design.md, Input · Error).
export function showFieldError(input, message) {
  clearFieldError(input);
  input.classList.add('is-invalid');
  input.setAttribute('aria-invalid', 'true');
  const errorId = `${input.id}-error`;
  input.setAttribute('aria-describedby', errorId);
  const error = document.createElement('div');
  error.className = 'field-error';
  error.id = errorId;
  error.setAttribute('role', 'alert');
  error.innerHTML = `${icons.errorCircle(16)}<span>${escapeHtml(message)}</span>`;
  input.insertAdjacentElement('afterend', error);
  input.focus();
}

export function clearFieldError(input) {
  input.classList.remove('is-invalid');
  input.removeAttribute('aria-invalid');
  input.removeAttribute('aria-describedby');
  const next = input.nextElementSibling;
  if (next && next.classList.contains('field-error')) next.remove();
}

// A single action that waits: its button disables and its label becomes "…ing" with the small spinner.
export async function whileBusy(button, busyLabel, work) {
  const original = button.innerHTML;
  button.disabled = true;
  button.classList.add('is-busy');
  button.innerHTML = `<span class="inline-spinner" aria-hidden="true"></span>${escapeHtml(busyLabel)}`;
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.classList.remove('is-busy');
    button.innerHTML = original;
  }
}

export function showToast(message) {
  document.querySelector('.toast')?.remove();
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'alert');
  toast.innerHTML = `${icons.errorCircle(18)}<span>${escapeHtml(message)}</span>`;
  document.body.append(toast);
  setTimeout(() => toast.remove(), 6000);
}

// A small yes/no question in a native dialog. Resolves true when confirmed.
export function askToConfirm({ heading, sentence = '', confirmLabel, cancelLabel = 'Not yet', danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.innerHTML = `
      <h2>${escapeHtml(heading)}</h2>
      ${sentence ? `<p class="body-muted" style="margin-top:8px">${escapeHtml(sentence)}</p>` : ''}
      <div class="dialog-actions">
        <button type="button" class="button" data-answer="yes" ${danger ? 'style="background:var(--danger)"' : ''}>${escapeHtml(confirmLabel)}</button>
        <button type="button" class="tertiary tertiary-muted" data-answer="no">${escapeHtml(cancelLabel)}</button>
      </div>`;
    document.body.append(dialog);
    const finish = (answer) => { dialog.close(); dialog.remove(); resolve(answer); };
    dialog.querySelector('[data-answer="yes"]').addEventListener('click', () => finish(true));
    dialog.querySelector('[data-answer="no"]').addEventListener('click', () => finish(false));
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(false); });
    dialog.showModal();
  });
}
