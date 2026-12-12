const { createApp } = require('./app');
const { createDatabase } = require('./db');
const { createMailjetSender, createBrevoSender, createEmailJsSender, createConsoleSender } = require('./email-sender');
const { createAiSuggester } = require('./ai');

// Every secret comes from environment settings, never the repo (rules.md). See .env.example for the names.
const environment = process.env;
const isProduction = environment.NODE_ENV === 'production';

function required(name) {
  if (!environment[name]) {
    console.error(`Missing environment setting ${name}. See .env.example.`);
    process.exit(1);
  }
  return environment[name];
}

const database = createDatabase(required('DATABASE_URL'));

// EMAIL_MODE=console prints emails instead of sending them: on your own computer, or as a temporary
// preview on Render while no email service can send. Nobody gets an email in this mode, so warnings,
// confirmations and password resets only appear in the server log. Remove it before real use.
if (environment.EMAIL_MODE === 'console' && isProduction) {
  console.warn('PREVIEW MODE: EMAIL_MODE=console — no emails are sent; they are printed in this log.');
}
// EMAIL_SERVICE picks the sender: mailjet (the default), brevo or emailjs.
function createEmailSender() {
  if (environment.EMAIL_MODE === 'console') return createConsoleSender();
  if (environment.EMAIL_SERVICE === 'emailjs') {
    return createEmailJsSender({
      serviceId: required('EMAILJS_SERVICE_ID'),
      templateId: required('EMAILJS_TEMPLATE_ID'),
      publicKey: required('EMAILJS_PUBLIC_KEY'),
      privateKey: required('EMAILJS_PRIVATE_KEY'),
    });
  }
  if (environment.EMAIL_SERVICE === 'brevo') {
    return createBrevoSender({ apiKey: required('BREVO_API_KEY'), senderAddress: required('EMAIL_SENDER_ADDRESS') });
  }
  return createMailjetSender({
    apiKey: required('MAILJET_API_KEY'),
    secretKey: required('MAILJET_SECRET_KEY'),
    senderAddress: required('EMAIL_SENDER_ADDRESS'),
  });
}
const sendEmail = createEmailSender();

const app = createApp({
  database,
  sendEmail,
  suggestNextStep: createAiSuggester({
    geminiApiKey: environment.GEMINI_API_KEY,
    geminiModel: environment.GEMINI_MODEL,
    groqApiKey: environment.GROQ_API_KEY,
    groqModel: environment.GROQ_MODEL,
  }),
  sessionSecret: required('SESSION_SECRET'),
  hourlyCheckKey: environment.HOURLY_CHECK_KEY,
  appUrl: isProduction ? required('APP_URL') : environment.APP_URL,
  secureCookies: isProduction,
});

// Render sets PORT itself; 3000 is for running on your own computer.
const port = environment.PORT || 3000;
app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
