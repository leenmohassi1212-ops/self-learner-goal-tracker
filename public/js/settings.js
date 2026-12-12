// Settings: Light or Dark, change the account email (needs the current password), and an optional phone number.
// Built from the same pieces as the goal screen (cards, fields, choice buttons) so it matches the design.

import { icons } from './icons.js';
import {
  api, RequestFailed, escapeHtml, showLoadingScreen, showErrorScreen, showFieldError, clearFieldError,
  whileBusy, showToast, applyTheme,
} from './page.js';

const root = document.getElementById('root');

function savedNote(name) {
  return `<p class="footnote saved-note" data-saved="${name}" role="status" hidden>${icons.check(16)}<span></span></p>`;
}

function showSaved(name, message) {
  const note = root.querySelector(`[data-saved="${name}"]`);
  note.querySelector('span').textContent = message;
  note.hidden = false;
}

function render(account) {
  const theme = account.theme === 'dark' ? 'dark' : 'light';
  root.innerHTML = `
    <div class="screen">
      <div class="top-bar">
        <a href="/dashboard.html" class="icon-link" aria-label="Back to dashboard">${icons.back(22)}</a>
      </div>
      <div class="stack gap-6">
        <h1 class="title">Settings</h1>
        <p class="muted" style="font-size:15px;line-height:22px">Logged in as ${escapeHtml(account.name)}.</p>
      </div>

      <section class="card" aria-labelledby="theme-heading">
        <div class="stack gap-4">
          <h2 class="headline" id="theme-heading">Appearance</h2>
          <p class="muted" style="font-size:14px;line-height:21px">Saved to your account, so it follows you to any device.</p>
        </div>
        <div class="choice-grid" role="group" aria-labelledby="theme-heading">
          <button type="button" class="choice" data-theme-choice="light" aria-pressed="${theme === 'light'}">${icons.sun(18)}Light</button>
          <button type="button" class="choice" data-theme-choice="dark" aria-pressed="${theme === 'dark'}">${icons.moon(18)}Dark</button>
        </div>
      </section>

      <form class="card" id="email-form" novalidate>
        <div class="row" style="align-items:flex-start;gap:14px">
          <div class="icon-tile">${icons.mail(20)}</div>
          <div class="stack gap-4">
            <h2 class="headline">Email</h2>
            <p class="muted" style="font-size:14px;line-height:21px">You log in with this, and warnings come here. Now: <strong class="current-email">${escapeHtml(account.email)}</strong></p>
          </div>
        </div>
        <div class="field">
          <label for="new-email">New email</label>
          <input id="new-email" class="input" type="email" autocomplete="email" placeholder="you@example.com">
        </div>
        <div class="field">
          <label for="current-password">Your current password</label>
          <input id="current-password" class="input" type="password" autocomplete="current-password">
        </div>
        <button type="submit" class="button button-secondary">Change email</button>
        ${savedNote('email')}
      </form>

      <form class="card" id="phone-form" novalidate>
        <div class="row" style="align-items:flex-start;gap:14px">
          <div class="icon-tile">${icons.phone(20)}</div>
          <div class="stack gap-4">
            <h2 class="headline">Phone number <span class="field-optional">— optional</span></h2>
            <p class="muted" style="font-size:14px;line-height:21px">Kept on your account only. We don't text or call it.</p>
          </div>
        </div>
        <div class="field">
          <label for="phone-number">Phone number</label>
          <input id="phone-number" class="input" type="tel" autocomplete="tel" maxlength="24" placeholder="+962 79 123 4567" value="${escapeHtml(account.phoneNumber || '')}">
        </div>
        <button type="submit" class="button button-secondary">Save phone number</button>
        ${savedNote('phone')}
      </form>
    </div>`;

  wireUp();
}

const fieldIds = { email: 'new-email', password: 'current-password', phoneNumber: 'phone-number' };

function showError(error) {
  if (error instanceof RequestFailed && error.body.field && fieldIds[error.body.field]) {
    showFieldError(root.querySelector(`#${fieldIds[error.body.field]}`), error.message);
  } else {
    showToast(error.message);
  }
}

function wireUp() {
  root.querySelectorAll('[data-theme-choice]').forEach((button) => {
    button.addEventListener('click', async () => {
      const chosen = button.dataset.themeChoice;
      const previous = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
      if (chosen === previous) return;
      const pressAll = (theme) => root.querySelectorAll('[data-theme-choice]').forEach((choice) => {
        choice.setAttribute('aria-pressed', String(choice.dataset.themeChoice === theme));
      });
      // Changes at once; goes back if the server didn't keep it.
      applyTheme(chosen);
      pressAll(chosen);
      try {
        await api('PUT', '/account/theme', { theme: chosen });
      } catch (error) {
        applyTheme(previous);
        pressAll(previous);
        showToast(error.message);
      }
    });
  });

  const emailForm = root.querySelector('#email-form');
  const newEmail = root.querySelector('#new-email');
  const password = root.querySelector('#current-password');
  [newEmail, password].forEach((input) => input.addEventListener('input', () => clearFieldError(input)));
  emailForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    root.querySelector('[data-saved="email"]').hidden = true;
    await whileBusy(emailForm.querySelector('button[type=submit]'), 'Changing…', async () => {
      try {
        const answer = await api('PUT', '/account/email', { email: newEmail.value, password: password.value });
        root.querySelector('.current-email').textContent = answer.email;
        newEmail.value = '';
        password.value = '';
        showSaved('email', `Done. Log in with ${answer.email} from now on.`);
      } catch (error) {
        showError(error);
      }
    });
  });

  const phoneForm = root.querySelector('#phone-form');
  const phone = root.querySelector('#phone-number');
  phone.addEventListener('input', () => {
    clearFieldError(phone);
    root.querySelector('[data-saved="phone"]').hidden = true;
  });
  phoneForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    await whileBusy(phoneForm.querySelector('button[type=submit]'), 'Saving…', async () => {
      try {
        const answer = await api('PUT', '/account/phone', { phoneNumber: phone.value });
        phone.value = answer.phoneNumber || '';
        showSaved('phone', answer.phoneNumber ? 'Phone number saved.' : 'Phone number removed.');
      } catch (error) {
        showError(error);
      }
    });
  });
}

async function start() {
  showLoadingScreen(root, 'Loading your settings…');
  try {
    const account = await api('GET', '/account');
    applyTheme(account.theme);
    render(account);
  } catch {
    showErrorScreen(root, { heading: "We couldn't load your settings", sentence: 'Nothing is lost — your account is safe on the server.', onRetry: start });
  }
}

start();
