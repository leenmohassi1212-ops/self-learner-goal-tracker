const test = require('node:test');
const assert = require('node:assert');
const { createAiSuggester, buildPrompt } = require('../server/ai');

const input = { goalTarget: 'Pass AWS Cloud Practitioner', remainingTasks: ['Read chapter 3'], careerNote: 'cloud engineering' };

function quietly(work) {
  const original = console.error;
  console.error = () => {};
  return work().finally(() => { console.error = original; });
}

function answer(body, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body };
}

test('R12: a suggestion comes from Gemini when it works', async () => {
  const calls = [];
  const suggest = createAiSuggester({
    geminiApiKey: 'g', groqApiKey: 'q',
    fetchImplementation: async (url) => {
      calls.push(url);
      return answer({ candidates: [{ content: { parts: [{ text: 'Do a 20-question IAM quiz.' }] } }] });
    },
  });
  assert.strictEqual(await suggest(input), 'Do a 20-question IAM quiz.');
  assert.strictEqual(calls.length, 1);
});

test('R12: if Gemini fails, Groq is tried', async () => {
  const suggest = createAiSuggester({
    geminiApiKey: 'g', groqApiKey: 'q',
    fetchImplementation: async (url) => (url.includes('groq')
      ? answer({ choices: [{ message: { content: 'Build the demo VPC.' } }] })
      : answer({}, false)),
  });
  assert.strictEqual(await quietly(() => suggest(input)), 'Build the demo VPC.');
});

test('R12: if both fail, the answer is null and nothing throws', async () => {
  const suggest = createAiSuggester({
    geminiApiKey: 'g', groqApiKey: 'q',
    fetchImplementation: async () => { throw new Error('network down'); },
  });
  assert.strictEqual(await quietly(() => suggest(input)), null);
});

test('R12: with no keys set, there is simply no suggestion', async () => {
  assert.strictEqual(await createAiSuggester({})(input), null);
});

test('N9: the request holds only the goal, the remaining tasks and the career note', async () => {
  let sentBody = '';
  const suggest = createAiSuggester({
    geminiApiKey: 'g',
    fetchImplementation: async (url, options) => {
      sentBody = options.body;
      return answer({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    },
  });
  await suggest({ ...input, learnerName: 'Leen', learnerEmail: 'leen@example.test' });
  assert.match(sentBody, /Pass AWS Cloud Practitioner/);
  assert.match(sentBody, /Read chapter 3/);
  assert.match(sentBody, /cloud engineering/);
  assert.doesNotMatch(sentBody, /Leen|leen@example/);
  assert.doesNotMatch(buildPrompt({ ...input, careerNote: null }), /null/);
});
