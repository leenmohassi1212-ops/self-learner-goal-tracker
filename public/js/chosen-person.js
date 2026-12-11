// S5 · Chosen person page: confirm, or stop future emails. No login; the link is the key (R8, N1, N7).

import { icons } from './icons.js';
import { api, escapeHtml, formatDate, showLoadingScreen, showErrorScreen, whileBusy, showToast, askToConfirm } from './page.js';

const root = document.getElementById('root');
const linkValue = new URLSearchParams(window.location.search).get('link') || '';

const brand = `<div class="brand"><span class="brand-tile">${icons.target(17, 2.2)}</span>Goal Tracker</div>`;

const recordFailed = {
  heading: "That didn't go through",
  sentence: "Your answer wasn't recorded — try the link again.",
  showBackToLogIn: false,
};

function stopButton() {
  return '<button type="button" class="tertiary tertiary-danger" data-stop style="height:48px;align-self:stretch">Stop all emails about this goal</button>';
}

function resultScreen({ ring, heading, sentence, footer = '' }) {
  root.innerHTML = `
    <div class="state-screen">
      ${brand}
      <main class="state-center" style="gap:24px">
        ${ring}
        <div class="stack gap-10">
          <h1 class="title-large">${escapeHtml(heading)}</h1>
          <p class="body-large-muted">${escapeHtml(sentence)}</p>
        </div>
      </main>
      ${footer}
    </div>`;
  root.querySelector('[data-stop]')?.addEventListener('click', stop);
}

function renderRequest(answer) {
  const name = escapeHtml(answer.learnerName);
  root.innerHTML = `
    <div class="screen" style="padding-top:24px">
      ${brand}
      <div class="stack gap-10" style="padding-top:8px">
        <h1 class="title-large">${name} picked you</h1>
        <p class="body-large-muted">${name} wants someone who'll notice if they fall behind. No account, no app — just an occasional email.</p>
      </div>
      <section class="card card-ink">
        <span class="label-caps">THE GOAL</span>
        <span style="font-size:20px;line-height:26px;font-weight:700;overflow-wrap:anywhere">${escapeHtml(answer.goalTarget)}</span>
        <span class="row" style="gap:8px;font-size:14px;color:var(--text-on-ink-muted)">${icons.calendar(16)}Deadline · ${formatDate(answer.deadline, { long: true })}</span>
      </section>
      <section class="card what-list">
        <div><span class="icon-tile">${icons.mail(18)}</span><span style="font-size:15px;line-height:21px">An email only after 48 hours with no task done</span></div>
        <div><span class="icon-tile">${icons.lock(18)}</span><span style="font-size:15px;line-height:21px">The delay and a risk estimate — never task details</span></div>
        <div><span class="icon-tile">${icons.flag(18)}</span><span style="font-size:15px;line-height:21px">One final email if the deadline is missed</span></div>
      </section>
      <div class="grow"></div>
      <div class="stack gap-6">
        <button type="button" class="button" data-confirm>Confirm — I'm in</button>
        ${stopButton()}
      </div>
    </div>`;
  root.querySelector('[data-confirm]').addEventListener('click', (event) => confirm(event.currentTarget));
  root.querySelector('[data-stop]').addEventListener('click', stop);
}

function render(answer, { justConfirmed = false } = {}) {
  const name = answer.learnerName;
  if (answer.state === 'request') {
    renderRequest(answer);
  } else if (answer.state === 'confirmed') {
    // Right after confirming, the screen is exactly the v2 canvas "You're in". Every warning email links back
    // here, so when the page is opened again later the stop button is shown, or the email's stop link would do nothing (N7).
    resultScreen({
      ring: `<div class="result-ring result-ring-success"><div>${icons.check(30, 2.6)}</div></div>`,
      heading: "You're in",
      sentence: `${name}'s goal starts now. You'll hear from us only after 48 hours without a finished task — and once if the deadline is missed.`,
      footer: justConfirmed ? '' : stopButton(),
    });
  } else if (answer.state === 'stopped') {
    resultScreen({
      ring: `<div class="result-ring"><div>${icons.mailOff(28)}</div></div>`,
      heading: 'Emails stopped',
      sentence: `You won't get any more emails about this goal. ${name} can see that you stopped and may choose someone else.`,
    });
  } else {
    resultScreen({
      ring: `<div class="result-ring"><div>${icons.linkOff(28)}</div></div>`,
      heading: "This link isn't active anymore",
      sentence: 'Nothing more will be sent to you.',
    });
  }
}

async function confirm(button) {
  try {
    const answer = await whileBusy(button, 'Confirming…', () => api('POST', `/chosen-person/${encodeURIComponent(linkValue)}/confirm`));
    render(answer, { justConfirmed: true });
  } catch {
    showErrorScreen(root, { ...recordFailed, onRetry: start });
  }
}

async function stop() {
  const sure = await askToConfirm({
    heading: 'Stop all emails about this goal?',
    sentence: "You won't hear about it again, and they'll see that you stopped.",
    confirmLabel: 'Stop emails',
    cancelLabel: 'Keep them',
    danger: true,
  });
  if (!sure) return;
  try {
    render(await api('POST', `/chosen-person/${encodeURIComponent(linkValue)}/stop`));
  } catch (error) {
    if (error.status === 0) {
      showToast(error.message);
      return;
    }
    showErrorScreen(root, { ...recordFailed, onRetry: start });
  }
}

async function start() {
  showLoadingScreen(root, 'Checking your link…');
  try {
    render(await api('GET', `/chosen-person/${encodeURIComponent(linkValue)}`));
  } catch {
    showErrorScreen(root, { ...recordFailed, onRetry: start });
  }
}

start();
