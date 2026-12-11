// R12: an AI next-step suggestion from Gemini, with Groq as backup. Built last, cut first.
// If both fail, the answer is null and the dashboard simply shows the next unticked task.

const geminiAddress = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
const groqAddress = 'https://api.groq.com/openai/v1/chat/completions';
const timeoutMilliseconds = 8000;
const longestSuggestion = 280;

// N9: the prompt holds only the goal, the remaining tasks and the career note — never a name or an email address.
function buildPrompt({ goalTarget, remainingTasks, careerNote }) {
  const taskLines = remainingTasks.length > 0
    ? remainingTasks.slice(0, 30).map((title) => `- ${title}`).join('\n')
    : '- (none written yet)';
  return [
    'You help a self-learner who keeps postponing a goal decide on one small next step.',
    `Goal: ${goalTarget}`,
    `Career plans: ${careerNote || 'not given'}`,
    'Tasks still to do:',
    taskLines,
    'Suggest exactly one concrete task they could finish today, in one sentence of at most 25 words.',
    'It may be one of the tasks above or a new one that fits the goal and career plans. Reply with the sentence only.',
  ].join('\n');
}

function cleanSuggestion(text) {
  if (typeof text !== 'string') return null;
  const cleaned = text.replace(/\s+/g, ' ').replace(/^["'\s]+|["'\s]+$/g, '').trim();
  if (!cleaned) return null;
  return cleaned.length > longestSuggestion ? `${cleaned.slice(0, longestSuggestion - 1)}…` : cleaned;
}

async function askGemini(prompt, { apiKey, model, fetchImplementation }) {
  const response = await fetchImplementation(geminiAddress(model), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    signal: AbortSignal.timeout(timeoutMilliseconds),
  });
  if (!response.ok) throw new Error(`Gemini answered ${response.status}`);
  const body = await response.json();
  const parts = body?.candidates?.[0]?.content?.parts || [];
  return parts.map((part) => part.text || '').join('');
}

async function askGroq(prompt, { apiKey, model, fetchImplementation }) {
  const response = await fetchImplementation(groqAddress, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], max_tokens: 100 }),
    signal: AbortSignal.timeout(timeoutMilliseconds),
  });
  if (!response.ok) throw new Error(`Groq answered ${response.status}`);
  const body = await response.json();
  return body?.choices?.[0]?.message?.content;
}

function createAiSuggester({
  geminiApiKey,
  geminiModel = 'gemini-3.5-flash-lite',
  groqApiKey,
  groqModel = 'llama-3.1-8b-instant',
  fetchImplementation = fetch,
}) {
  const services = [];
  if (geminiApiKey) services.push({ name: 'Gemini', ask: (prompt) => askGemini(prompt, { apiKey: geminiApiKey, model: geminiModel, fetchImplementation }) });
  if (groqApiKey) services.push({ name: 'Groq', ask: (prompt) => askGroq(prompt, { apiKey: groqApiKey, model: groqModel, fetchImplementation }) });

  return async function suggestNextStep(input) {
    const prompt = buildPrompt(input);
    for (const service of services) {
      try {
        const suggestion = cleanSuggestion(await service.ask(prompt));
        if (suggestion) return suggestion;
      } catch (error) {
        console.error(`${service.name} suggestion failed:`, error.message);
      }
    }
    return null;
  };
}

module.exports = { buildPrompt, createAiSuggester };
