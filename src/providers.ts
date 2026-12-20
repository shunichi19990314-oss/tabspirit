import type {
  ChatMessage,
  ModelClient,
  ModelRequest,
  ModelResponse,
  Settings,
  ToolCall,
} from './types';

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  needsKey: boolean;
  hint: { en: string; ja: string };
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    defaultModel: 'gemini-2.5-flash',
    needsKey: true,
    hint: {
      en: 'Free tier available from Google AI Studio.',
      ja: 'Google AI Studioで無料枠のキーが取得できます。',
    },
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    needsKey: true,
    hint: { en: 'Uses your OpenAI API key.', ja: 'OpenAIのAPIキーを使います。' },
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    needsKey: true,
    hint: { en: 'Many models behind one key.', ja: '1つのキーで多くのモデルが使えます。' },
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.1',
    needsKey: false,
    hint: {
      en: 'Runs on your machine. Start Ollama with OLLAMA_ORIGINS=* for CORS.',
      ja: 'ローカル実行。CORSのため OLLAMA_ORIGINS=* で起動してください。',
    },
  },
  {
    id: 'custom',
    label: 'Custom (OpenAI-compatible)',
    baseUrl: '',
    defaultModel: '',
    needsKey: false,
    hint: {
      en: 'Any OpenAI-compatible endpoint with tool calling + streaming.',
      ja: 'ツール呼び出し＋ストリーミング対応のOpenAI互換エンドポイント。',
    },
  },
];

/** Convert internal messages to the OpenAI chat-completions wire format. */
export function toWireMessages(messages: ChatMessage[]): Record<string, unknown>[] {
  return messages.map((m) => {
    switch (m.role) {
      case 'system':
      case 'user':
        return { role: m.role, content: m.content };
      case 'assistant':
        return {
          role: 'assistant',
          content: m.content || null,
          ...(m.toolCalls && m.toolCalls.length > 0
            ? {
                tool_calls: m.toolCalls.map((c) => ({
                  id: c.id,
                  type: 'function',
                  function: { name: c.name, arguments: c.arguments },
                })),
              }
            : {}),
        };
      case 'tool':
        return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
    }
  });
}

interface ToolCallAccumulator {
  id: string;
  name: string;
  arguments: string;
}

/** Accumulates streamed tool-call deltas (exported for tests). */
export class StreamAccumulator {
  content = '';
  private calls = new Map<number, ToolCallAccumulator>();

  applyDelta(delta: {
    content?: string | null;
    tool_calls?: {
      index?: number;
      id?: string;
      function?: { name?: string; arguments?: string };
    }[];
  }): string {
    let textDelta = '';
    if (delta.content) {
      this.content += delta.content;
      textDelta = delta.content;
    }
    for (const tc of delta.tool_calls ?? []) {
      const index = tc.index ?? 0;
      const existing = this.calls.get(index) ?? { id: '', name: '', arguments: '' };
      if (tc.id) existing.id = tc.id;
      if (tc.function?.name) existing.name += tc.function.name;
      if (tc.function?.arguments) existing.arguments += tc.function.arguments;
      this.calls.set(index, existing);
    }
    return textDelta;
  }

  toolCalls(): ToolCall[] {
    return [...this.calls.entries()]
      .sort(([a], [b]) => a - b)
      .filter(([, c]) => c.name)
      .map(([i, c]) => ({
        id: c.id || `call-${i}`,
        name: c.name,
        arguments: c.arguments || '{}',
      }));
  }
}

/** Split an SSE buffer into complete `data:` payloads (exported for tests). */
export function extractSseEvents(buffer: string): { events: string[]; rest: string } {
  const events: string[] = [];
  let rest = buffer;
  for (;;) {
    const idx = rest.indexOf('\n\n');
    if (idx === -1) break;
    const block = rest.slice(0, idx);
    rest = rest.slice(idx + 2);
    for (const line of block.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.startsWith('data:')) events.push(trimmed.slice(5).trim());
    }
  }
  return { events, rest };
}

export function describeHttpError(status: number, body: string): string {
  const snippet = body.slice(0, 300);
  switch (status) {
    case 401:
    case 403:
      return `Authentication failed (HTTP ${status}). Check your API key. ${snippet}`;
    case 404:
      return `Endpoint or model not found (HTTP 404). Check the base URL and model name. ${snippet}`;
    case 429:
      return `Rate limited (HTTP 429). Wait a moment or check your quota. ${snippet}`;
    default:
      return `Provider error (HTTP ${status}). ${snippet}`;
  }
}

export class OpenAiCompatibleClient implements ModelClient {
  readonly label: string;

  constructor(private settings: Settings) {
    this.label = settings.model || 'model';
  }

  async streamChat(req: ModelRequest): Promise<ModelResponse> {
    const base = this.settings.baseUrl.replace(/\/+$/, '');
    if (!base) throw new Error('Base URL is not set. Open Settings and configure a provider.');
    if (!this.settings.model) throw new Error('Model name is not set. Open Settings.');

    let res: Response;
    try {
      res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        signal: req.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(this.settings.apiKey
            ? { Authorization: `Bearer ${this.settings.apiKey}` }
            : {}),
        },
        body: JSON.stringify({
          model: this.settings.model,
          messages: toWireMessages(req.messages),
          ...(req.tools.length > 0 ? { tools: req.tools, tool_choice: 'auto' } : {}),
          stream: true,
        }),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw new Error(
        'Could not reach the provider. This is often a CORS block or a wrong base URL ' +
          '(for Ollama, start it with OLLAMA_ORIGINS=*).',
      );
    }

    if (!res.ok) {
      throw new Error(describeHttpError(res.status, await res.text().catch(() => '')));
    }
    if (!res.body) throw new Error('Provider returned an empty response body.');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const acc = new StreamAccumulator();
    let buffer = '';

    const handleEvents = (events: string[]) => {
      for (const event of events) {
        if (event === '[DONE]') continue;
        try {
          const json = JSON.parse(event) as {
            choices?: { delta?: Parameters<StreamAccumulator['applyDelta']>[0] }[];
          };
          const delta = json.choices?.[0]?.delta;
          if (delta) {
            const text = acc.applyDelta(delta);
            if (text) req.onText(text);
          }
        } catch {
          /* ignore malformed keep-alive lines */
        }
      }
    };

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = extractSseEvents(buffer);
      buffer = rest;
      handleEvents(events);
    }
    if (buffer.trim()) handleEvents(extractSseEvents(`${buffer}\n\n`).events);

    return { content: acc.content, toolCalls: acc.toolCalls() };
  }
}
