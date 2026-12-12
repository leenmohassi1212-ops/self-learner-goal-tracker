// Sends email through Mailjet's Send API v3.1 or Brevo's web API, with Node's built-in fetch. No email library needed.
// Mailjet replaced Brevo at the owner's request (December 2026); Brevo stays available as a fallback,
// picked with EMAIL_SERVICE=brevo, in case one account can't send on launch day.

const mailjetAddress = 'https://api.mailjet.com/v3.1/send';

function createMailjetSender({ apiKey, secretKey, senderAddress, senderName = 'Goal Tracker', fetchImplementation = fetch }) {
  if (!apiKey || !secretKey || !senderAddress) {
    throw new Error('MAILJET_API_KEY, MAILJET_SECRET_KEY and EMAIL_SENDER_ADDRESS must all be set');
  }
  const authorization = `Basic ${Buffer.from(`${apiKey}:${secretKey}`).toString('base64')}`;

  return async function sendEmail({ to, subject, text, html }) {
    const response = await fetchImplementation(mailjetAddress, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        Messages: [{
          From: { Email: senderAddress, Name: senderName },
          To: [{ Email: to.email, ...(to.name ? { Name: to.name } : {}) }],
          Subject: subject,
          TextPart: text,
          HTMLPart: html,
        }],
      }),
      signal: AbortSignal.timeout(15000),
    });

    // Mailjet can answer 200 overall but still mark the message as an error, so check both.
    const answer = await response.json().catch(() => null);
    const status = answer?.Messages?.[0]?.Status;
    if (!response.ok || status !== 'success') {
      // The answer can echo addresses, so log only the status and Mailjet's error codes.
      const codes = (answer?.Messages?.[0]?.Errors ?? []).map((error) => error.ErrorCode).filter(Boolean);
      throw new Error(`Mailjet refused the email with status ${response.status}${codes.length ? ` (${codes.join(', ')})` : ''}`);
    }
  };
}

const brevoAddress = 'https://api.brevo.com/v3/smtp/email';

function createBrevoSender({ apiKey, senderAddress, senderName = 'Goal Tracker', fetchImplementation = fetch }) {
  if (!apiKey || !senderAddress) {
    throw new Error('BREVO_API_KEY and EMAIL_SENDER_ADDRESS must both be set');
  }
  return async function sendEmail({ to, subject, text, html }) {
    const response = await fetchImplementation(brevoAddress, {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: senderName, email: senderAddress },
        to: [{ email: to.email, ...(to.name ? { name: to.name } : {}) }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      // Brevo's answer can echo addresses, so log only the status.
      throw new Error(`Brevo refused the email with status ${response.status}`);
    }
  };
}

const emailJsAddress = 'https://api.emailjs.com/api/v1.0/email/send';

// EmailJS sends through the owner's own Gmail account, connected in the EmailJS dashboard: no phone check,
// no domain. Its template must use {{to_email}} as "To", {{subject}} as the subject and {{{html}}} as the body.
function createEmailJsSender({ serviceId, templateId, publicKey, privateKey, fetchImplementation = fetch }) {
  if (!serviceId || !templateId || !publicKey || !privateKey) {
    throw new Error('EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY and EMAILJS_PRIVATE_KEY must all be set');
  }
  return async function sendEmail({ to, subject, text, html }) {
    const response = await fetchImplementation(emailJsAddress, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        accessToken: privateKey,
        template_params: { to_email: to.email, to_name: to.name || '', subject, html, text },
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      // The answer is a short sentence from EmailJS without addresses, which helps when setting it up.
      const reason = (await response.text().catch(() => '')).slice(0, 120);
      throw new Error(`EmailJS refused the email with status ${response.status}${reason ? `: ${reason}` : ""}`);
    }
  };
}

// For running on your own computer without an email service: prints the email instead of sending it.
function createConsoleSender() {
  return async function sendEmail({ to, subject, text }) {
    console.log(`\n--- Email (not sent) to ${to.email}\nSubject: ${subject}\n\n${text}\n---\n`);
  };
}

module.exports = { createMailjetSender, createBrevoSender, createEmailJsSender, createConsoleSender };
