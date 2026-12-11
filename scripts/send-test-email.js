// Sends one test email through the configured service (Mailjet, or Brevo with EMAIL_SERVICE=brevo)
// to EMAIL_SENDER_ADDRESS itself — the owner's own address, never anyone else's (rules.md).
// Run: npm run test-email
const { createMailjetSender, createBrevoSender } = require('../server/email-sender');

const environment = process.env;
const service = environment.EMAIL_SERVICE === 'brevo' ? 'Brevo' : 'Mailjet';
const to = environment.EMAIL_SENDER_ADDRESS;

if (!to) {
  console.error('EMAIL_SENDER_ADDRESS is empty in .env.');
  process.exit(1);
}

const sendEmail = service === 'Brevo'
  ? createBrevoSender({ apiKey: environment.BREVO_API_KEY, senderAddress: to })
  : createMailjetSender({ apiKey: environment.MAILJET_API_KEY, secretKey: environment.MAILJET_SECRET_KEY, senderAddress: to });

sendEmail({
  to: { email: to },
  subject: 'Goal Tracker test email',
  text: `If you can read this, ${service} is sending for Goal Tracker.\n\n— Goal Tracker`,
  html: `<p>If you can read this, ${service} is sending for Goal Tracker.</p><p>— Goal Tracker</p>`,
}).then(
  () => console.log(`${service} accepted the email. Check your inbox — and the spam folder.`),
  (error) => {
    console.error(`${service} did not send: ${error.message}`);
    process.exitCode = 1;
  },
);
