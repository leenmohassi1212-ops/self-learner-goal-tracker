// S1 · Sign up / log in, password reset request, and the new-password view from the emailed link (R1).

import { icons } from './icons.js';
import { api, RequestFailed, escapeHtml, showLoadingScreen, showErrorScreen, showFieldError, clearFieldError, whileBusy, showToast } from './page.js';

const root = document.getElementById('root');
const resetLinkValue = new URLSearchParams(window.location.search).get('reset');

const headings = {
  signUp: { title: 'Self-Learner Goal Tracker', line: 'Reach the goal you set — by its deadline.' },
  logIn: { title: 'Welcome back', line: 'Log in to see your goal and next step.' },
  resetRequest: { title: 'Reset your password', line: "We'll email you a link to set a new one." },
  newPassword: { title: 'Set a new password', line: 'Choose a password with at least 8 characters.' },
};

function header(view) {
  return `
    <div class="sign-in-header">
      <div class="logo-tile">${icons.target(26)}</div>
      <div class="stack gap-6">
        <h1>${headings[view].title}</h1>
        <p class="muted" style="font-size:15px;line-height:22px">${headings[view].line}</p>
      </div>
    </div>`;
}

function field({ id, label, type, placeholder, autocomplete }) {
  return `
    <div class="field">
      <label for="${id}">${label}</label>
      <input id="${id}" name="${id}" class="input" type="${type}" placeholder="${placeholder}" autocomplete="${autocomplete}" required>
    </div>`;
}

function render(view, { email = '', notice = '' } = {}) {
  const isSignUp = view === 'signUp';
  const isAccountForm = view === 'signUp' || view === 'logIn';
  let formBody = '';

  if (isAccountForm) {
    formBody = `
      <div class="segmented" role="group" aria-label="Sign up or log in">
        <button type="button" data-view="signUp" aria-pressed="${isSignUp}">Sign up</button>
        <button type="button" data-view="logIn" aria-pressed="${!isSignUp}">Log in</button>
      </div>
      ${isSignUp ? field({ id: 'name', label: 'Name', type: 'text', placeholder: 'Your name', autocomplete: 'name' }) : ''}
      ${field({ id: 'email', label: 'Email', type: 'email', placeholder: 'you@example.com', autocomplete: 'email' })}
      ${field({ id: 'password', label: 'Password', type: 'password', placeholder: 'At least 8 characters', autocomplete: isSignUp ? 'new-password' : 'current-password' })}
      <button type="submit" class="button" style="margin-top:4px">${isSignUp ? 'Create account' : 'Log in'}</button>`;
  } else if (view === 'resetRequest') {
    formBody = `
      ${field({ id: 'email', label: 'Email', type: 'email', placeholder: 'you@example.com', autocomplete: 'email' })}
      ${notice ? `<p class="footnote" role="status" style="color:var(--success);font-weight:600">${escapeHtml(notice)}</p>` : ''}
      <button type="submit" class="button">Send reset link</button>`;
  } else {
    formBody = `
      ${field({ id: 'password', label: 'New password', type: 'password', placeholder: 'At least 8 characters', autocomplete: 'new-password' })}
      <button type="submit" class="button">Save new password</button>`;
  }

  const footerLink = isAccountForm
    ? '<button type="button" class="tertiary" data-view="resetRequest">Forgot your password?</button>'
    : '<button type="button" class="tertiary" data-view="logIn">Back to log in</button>';

  root.innerHTML = `
    <div class="screen screen-sign-in">
      ${header(view)}
      <form class="card card-raised" novalidate>${formBody}</form>
      ${footerLink}
    </div>`;

  const emailInput = root.querySelector('#email');
  if (emailInput && email) emailInput.value = email;

  root.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      const currentEmail = root.querySelector('#email')?.value || email;
      if (button.dataset.view === 'logIn' && resetLinkValue) window.history.replaceState(null, '', '/');
      render(button.dataset.view, { email: currentEmail });
    });
  });
  root.querySelectorAll('.input').forEach((input) => input.addEventListener('input', () => clearFieldError(input)));
  root.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    submit(view, event.submitter || root.querySelector('button[type="submit"]'));
  });
}

function inputFor(fieldName) {
  return root.querySelector(`#${fieldName}`) || root.querySelector('#password') || root.querySelector('#email');
}

async function submit(view, button) {
  const value = (id) => root.querySelector(`#${id}`)?.value ?? '';
  const busyLabels = { signUp: 'Creating account…', logIn: 'Logging in…', resetRequest: 'Sending…', newPassword: 'Saving…' };
  const fields = [...root.querySelectorAll('.input')];
  fields.forEach((input) => { input.readOnly = true; });
  try {
    await whileBusy(button, busyLabels[view], async () => {
      if (view === 'signUp') {
        // A19: the timezone is read from the browser once.
        await api('POST', '/sign-up', {
          name: value('name'), email: value('email'), password: value('password'),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
        window.location.href = '/dashboard.html';
      } else if (view === 'logIn') {
        await api('POST', '/log-in', { email: value('email'), password: value('password') });
        window.location.href = '/dashboard.html';
      } else if (view === 'resetRequest') {
        const answer = await api('POST', '/password-reset/request', { email: value('email') });
        render('resetRequest', { email: value('email'), notice: answer.message });
      } else {
        await api('POST', '/password-reset/complete', { linkValue: resetLinkValue, password: value('password') });
        window.location.href = '/dashboard.html';
      }
    });
  } catch (error) {
    fields.forEach((input) => { input.readOnly = false; });
    if (error instanceof RequestFailed && error.body.field) {
      showFieldError(inputFor(error.body.field), error.message);
    } else {
      showToast(error.message);
    }
  }
}

async function start() {
  if (resetLinkValue) {
    render('newPassword');
    return;
  }
  showLoadingScreen(root, 'Loading…');
  try {
    // A logged-in learner who opens S1 goes straight to the dashboard.
    await api('GET', '/me');
    window.location.replace('/dashboard.html');
  } catch (error) {
    if (error.status === 401) {
      render('signUp');
      return;
    }
    showErrorScreen(root, {
      heading: "We couldn't reach the app",
      sentence: 'Nothing is lost — your goal and the 48-hour clock are safe on the server.',
      showBackToLogIn: false,
    });
  }
}

start();
