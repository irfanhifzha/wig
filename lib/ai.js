const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';

export function config() {
  const apiKey = process.env.AI_API_KEY || process.env.OPENAI_API_KEY || '';
  const baseUrl = (process.env.AI_BASE_URL || process.env.OPENAI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const model = process.env.AI_MODEL || DEFAULT_MODEL;
  return { apiKey, baseUrl, model };
}

export function requireConfig() {
  const settings = config();
  if (!settings.apiKey) {
    throw new Error(
      'No AI credentials found. Set AI_API_KEY (optionally AI_BASE_URL and AI_MODEL). '
      + 'OPENAI_API_KEY is also accepted.',
    );
  }
  return settings;
}

/**
 * Chat against any OpenAI-compatible endpoint.
 * Uses the built-in fetch, so the project keeps its zero-dependency promise.
 */
export async function chat(messages, { model, temperature = 0.4, maxTokens = 1600 } = {}) {
  const settings = requireConfig();
  const chosenModel = model || settings.model;

  let response;
  try {
    response = await fetch(`${settings.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: chosenModel,
        messages,
        temperature,
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(120000),
    });
  } catch (error) {
    throw new Error(`Could not reach the AI endpoint at ${settings.baseUrl}: ${error.message}`);
  }

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`AI request failed (${response.status}): ${text.slice(0, 400)}`);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('The AI endpoint returned invalid JSON.');
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('The AI response contained no text.');

  return {
    content: String(content),
    usage: data.usage ?? null,
    model: data.model || chosenModel,
  };
}
