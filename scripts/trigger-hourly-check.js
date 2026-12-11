// Triggers the real hourly check on the live app, with the secret key (N12). Used on demo night (R11).
// Run with: npm run trigger-check

// With --local it calls the app started by `npm run local` instead.
const isLocal = process.argv.includes('--local');

async function main() {
  const appUrl = isLocal ? 'http://localhost:3000' : process.env.APP_URL;
  const key = isLocal ? 'local-hourly-key' : process.env.HOURLY_CHECK_KEY;
  if (!appUrl || !key) {
    console.error('Set APP_URL and HOURLY_CHECK_KEY in .env first.');
    process.exit(1);
  }
  console.log(`Calling the hourly check at ${appUrl} … (a sleeping free server can take up to a minute to wake)`);
  const response = await fetch(`${appUrl.replace(/\/$/, '')}/api/hourly-check`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(120000),
  });
  const body = await response.text();
  if (!response.ok) {
    console.error(`The check answered ${response.status}: ${body}`);
    process.exit(1);
  }
  const summary = JSON.parse(body);
  console.log(`Done. Warnings sent: ${summary.warningsSent}. Missed-deadline emails sent: ${summary.missedDeadlineEmailsSent}. Goals ended: ${summary.goalsEnded}. Failures: ${summary.failures}.`);
}

main().catch((error) => {
  console.error('The check could not be reached:', error.message);
  process.exit(1);
});
