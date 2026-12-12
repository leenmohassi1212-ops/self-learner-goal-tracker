// All email wording lives here (rules.md). Layout: plain, the app's name, one sentence of fact, one link (design.md).

const appName = 'Self-Learner Goal Tracker';

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDeadline(deadline) {
  const [year, month, day] = deadline.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

// A24: the email states the real time since the last task.
function formatHours(totalHours) {
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const dayText = days === 1 ? '1 day' : `${days} days`;
  const hourText = hours === 1 ? '1 hour' : `${hours} hours`;
  if (days === 0) return hourText;
  if (hours === 0) return dayText;
  return `${dayText} and ${hourText}`;
}

// Builds one email from paragraphs, a link and optional small print, as both text and HTML.
// Each small-print line has a text form and an HTML form.
function composeEmail({ subject, paragraphs, link, smallPrint = [], signOff }) {
  const textParts = [...paragraphs];
  if (link) textParts.push(`${link.label}: ${link.url}`);
  textParts.push(...smallPrint.map((line) => line.text));
  textParts.push(signOff || `— ${appName}`);

  const htmlParagraphs = paragraphs
    .map((paragraph) => `<p style="margin:0 0 16px;font-size:16px;line-height:24px">${escapeHtml(paragraph)}</p>`)
    .join('');
  const htmlLink = link
    ? `<p style="margin:0 0 24px"><a href="${escapeHtml(link.url)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#2F54EB;color:#FFFFFF;font-weight:600;text-decoration:none">${escapeHtml(link.label)}</a></p>`
    : '';
  const htmlSignOff = signOff
    ? `<p style="margin:0 0 16px;font-size:16px;line-height:24px">${escapeHtml(signOff).replace(/\n/g, '<br>')}</p>`
    : '';
  const htmlSmallPrint = smallPrint
    .map((line) => `<p style="margin:0 0 8px;font-size:13px;line-height:19px;color:#5A6478">${line.html}</p>`)
    .join('');

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#F4F6FA;font-family:'Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',sans-serif;color:#0B1324">
<div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E3E7EF;border-radius:20px;padding:24px">
<p style="margin:0 0 20px;font-size:14px;font-weight:700">${appName}</p>
${htmlParagraphs}${htmlLink}${htmlSignOff}${htmlSmallPrint}
</div></body></html>`;

  return { subject, text: textParts.join('\n\n'), html };
}

// N7: every email to the chosen person carries this.
function stopLine(stopUrl) {
  return {
    text: `Don't want these emails? Stop all emails about this goal: ${stopUrl}`,
    html: `Don't want these emails? <a href="${escapeHtml(stopUrl)}" style="color:#2446D8">Stop all emails about this goal</a>.`,
  };
}

// R8: the request states the deadline, so the chosen person agrees knowing it.
// The owner's own wording (2026-12-12). Two additions keep the rules: the goal and its deadline (R8),
// and the exact rule for when reminders come (48 hours without a task, one final email; N6).
function confirmationRequest({ personName, learnerName, goalTarget, deadline, pageUrl }) {
  return composeEmail({
    subject: `${learnerName} picked you to keep them on track`,
    paragraphs: [
      `Hi ${personName},`,
      `You've been selected by ${learnerName} to be their accountability partner on Goal Tracker!`,
      `Their goal: "${goalTarget}", with a deadline of ${formatDeadline(deadline)}.`,
      `If you accept this invitation, you'll receive a reminder whenever ${learnerName} goes 48 hours without finishing a task, and one final email if they miss the deadline.`,
      'Your support can help them stay motivated and on track!',
    ],
    link: { label: 'See the invitation', url: pageUrl },
    signOff: 'Best regards,\nGoal Tracker Team',
  });
}

function warningToLearner({ learnerName, goalTarget, hoursSinceLastTask, hasTickedTask, riskLabel, chosenPersonName, dashboardUrl }) {
  const since = hasTickedTask
    ? `It's been ${formatHours(hoursSinceLastTask)} since you last finished a task`
    : `It's been ${formatHours(hoursSinceLastTask)} since your goal started, and no task is done yet`;
  const toldWho = chosenPersonName ? ` ${chosenPersonName} got an email too.` : '';
  return composeEmail({
    subject: `${formatHours(hoursSinceLastTask)} without a task on "${goalTarget}"`,
    paragraphs: [
      `Hi ${learnerName}. ${since} on "${goalTarget}".${toldWho}`,
      `Risk of missing the deadline: ${riskLabel} (estimate). One small task now restarts the clock.`,
    ],
    link: { label: 'Open your next step', url: dashboardUrl },
  });
}

// N6: only the learner's name, the goal's name and deadline, the time since the last task and the risk level.
// N7: every email to the chosen person carries a stop link. N3: the risk level is always called an estimate.
function warningToChosenPerson({ learnerName, goalTarget, deadline, hoursSinceLastTask, hasTickedTask, riskLabel, stopUrl }) {
  const since = hasTickedTask
    ? `${learnerName} hasn't finished a task in ${formatHours(hoursSinceLastTask)}`
    : `${learnerName} hasn't finished a task in the ${formatHours(hoursSinceLastTask)} since their goal started`;
  return composeEmail({
    subject: `${learnerName} has gone ${formatHours(hoursSinceLastTask)} without a task`,
    paragraphs: [
      `${since}. Their goal is "${goalTarget}", due ${formatDeadline(deadline)}.`,
      `Risk of missing the deadline: ${riskLabel} (estimate). A quick message from you might help.`,
    ],
    smallPrint: [stopLine(stopUrl)],
  });
}

function missedDeadlineToLearner({ learnerName, goalTarget, deadline, doneTasks, totalTasks, dashboardUrl }) {
  return composeEmail({
    subject: `The deadline for "${goalTarget}" has passed`,
    paragraphs: [
      `Hi ${learnerName}. The deadline for "${goalTarget}" (${formatDeadline(deadline)}) passed with ${totalTasks - doneTasks} of ${totalTasks} tasks left, so the goal has ended.`,
      'You can start a new goal whenever you are ready.',
    ],
    link: { label: 'Start a new goal', url: dashboardUrl },
  });
}

// N6 allows saying the deadline passed with tasks left, once it has (R13).
function missedDeadlineToChosenPerson({ learnerName, goalTarget, deadline, stopUrl }) {
  return composeEmail({
    subject: `${learnerName}'s deadline has passed`,
    paragraphs: [
      `The deadline for ${learnerName}'s goal "${goalTarget}" (${formatDeadline(deadline)}) passed with tasks left, so the goal has ended.`,
      "This is the last email you'll get about it. Thank you for being there.",
    ],
    smallPrint: [stopLine(stopUrl)],
  });
}

function passwordReset({ resetUrl, minutesValid }) {
  return composeEmail({
    subject: 'Set a new password',
    paragraphs: [
      `Someone asked to reset the password for your ${appName} account. The link works once and for ${minutesValid} minutes.`,
      "If it wasn't you, ignore this email and nothing changes.",
    ],
    link: { label: 'Set a new password', url: resetUrl },
  });
}

module.exports = {
  formatDeadline,
  formatHours,
  confirmationRequest,
  warningToLearner,
  warningToChosenPerson,
  missedDeadlineToLearner,
  missedDeadlineToChosenPerson,
  passwordReset,
};
