// Sends email through Mailjet's Send API v3.1 with Node's built-in fetch. No email library needed.
// Mailjet replaced Brevo at the owner's request (December 2026).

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

// For running on your own computer without Mailjet: prints the email instead of sending it.
function createConsoleSender() {
  return async function sendEmail({ to, subject, text }) {
    console.log(`\n--- Email (not sent) to ${to.email}\nSubject: ${subject}\n\n${text}\n---\n`);
  };
}

module.exports = { createMailjetSender, createConsoleSender };
