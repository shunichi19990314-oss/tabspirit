import type {
  ChatMessage,
  ModelClient,
  ModelRequest,
  ModelResponse,
  Settings,
  ToolCall,
} from './types';

export type ProviderCategory =
  | 'major'
  | 'fast'
  | 'aggregator'
  | 'chinese'
  | 'free'
  | 'local'
  | 'custom';

export interface ProviderPreset {
  id: string;
  label: string;
  category: ProviderCategory;
  baseUrl: string;
  defaultModel: string;
  needsKey: boolean;
  /** How the API key is sent. Defaults to Bearer. */
  auth?: 'bearer' | 'x-api-key' | 'none';
  extraHeaders?: Record<string, string>;
  hint: { en: string; ja: string };
}

const h = (en: string, ja: string) => ({ en, ja });

export const PROVIDER_PRESETS: ProviderPreset[] = [
  // --- Major labs ---
  {
    id: 'gemini', label: 'Google Gemini', category: 'major',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    defaultModel: 'gemini-2.5-flash', needsKey: true,
    hint: h('Free tier available from Google AI Studio.', 'Google AI Studioで無料枠のキーが取得できます。'),
  },
  {
    id: 'openai', label: 'OpenAI', category: 'major',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini', needsKey: true,
    hint: h('Uses your OpenAI API key.', 'OpenAIのAPIキーを使います。'),
  },
  {
    id: 'anthropic', label: 'Anthropic Claude', category: 'major',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5', needsKey: true, auth: 'x-api-key',
    extraHeaders: {
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    hint: h('Direct browser access via Anthropic\'s OpenAI-compatible layer.', 'AnthropicのOpenAI互換レイヤー経由でブラウザから直接接続します。'),
  },
  {
    id: 'xai', label: 'xAI Grok', category: 'major',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-4', needsKey: true,
    hint: h('Uses your xAI API key.', 'xAIのAPIキーを使います。'),
  },
  {
    id: 'mistral', label: 'Mistral AI', category: 'major',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-large-latest', needsKey: true,
    hint: h('Uses your Mistral API key.', 'MistralのAPIキーを使います。'),
  },
  {
    id: 'deepseek', label: 'DeepSeek', category: 'major',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat', needsKey: true,
    hint: h('Uses your DeepSeek API key.', 'DeepSeekのAPIキーを使います。'),
  },
  {
    id: 'perplexity', label: 'Perplexity', category: 'major',
    baseUrl: 'https://api.perplexity.ai',
    defaultModel: 'sonar', needsKey: true,
    hint: h('Search-grounded answers. Tool calling may be limited.', '検索付き回答。ツール呼び出しは制限される場合があります。'),
  },
  // --- Fast inference ---
  {
    id: 'groq', label: 'Groq', category: 'fast',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile', needsKey: true,
    hint: h('Very fast LPU inference. Free tier available.', 'LPUによる高速推論。無料枠があります。'),
  },
  {
    id: 'cerebras', label: 'Cerebras', category: 'fast',
    baseUrl: 'https://api.cerebras.ai/v1',
    defaultModel: 'llama-3.3-70b', needsKey: true,
    hint: h('Wafer-scale fast inference.', 'ウェハースケールによる高速推論。'),
  },
  {
    id: 'sambanova', label: 'SambaNova', category: 'fast',
    baseUrl: 'https://api.sambanova.ai/v1',
    defaultModel: 'Meta-Llama-3.3-70B-Instruct', needsKey: true,
    hint: h('Fast open-model inference.', 'オープンモデルの高速推論。'),
  },
  {
    id: 'fireworks', label: 'Fireworks AI', category: 'fast',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    defaultModel: 'accounts/fireworks/models/llama-v3p3-70b-instruct', needsKey: true,
    hint: h('Fast open-model inference.', 'オープンモデルの高速推論。'),
  },
  {
    id: 'together', label: 'Together AI', category: 'fast',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', needsKey: true,
    hint: h('Many open models behind one key.', '1つのキーで多くのオープンモデルが使えます。'),
  },
  {
    id: 'nvidia', label: 'NVIDIA NIM', category: 'fast',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'meta/llama-3.3-70b-instruct', needsKey: true,
    hint: h('NVIDIA-hosted models. Free credits for developers.', 'NVIDIAホストのモデル。開発者向け無料クレジットあり。'),
  },
  {
    id: 'hyperbolic', label: 'Hyperbolic', category: 'fast',
    baseUrl: 'https://api.hyperbolic.xyz/v1',
    defaultModel: 'meta-llama/Meta-Llama-3.1-70B-Instruct', needsKey: true,
    hint: h('Open-model inference.', 'オープンモデル推論。'),
  },
  // --- Aggregators ---
  {
    id: 'openrouter', label: 'OpenRouter', category: 'aggregator',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini', needsKey: true,
    hint: h('Many models behind one key, including free (:free) models.', '1つのキーで多くのモデル（無料の:freeモデル含む）が使えます。'),
  },
  {
    id: 'huggingface', label: 'Hugging Face', category: 'aggregator',
    baseUrl: 'https://router.huggingface.co/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct', needsKey: true,
    hint: h('Inference Providers router. Free monthly credits.', 'Inference Providersルーター。毎月の無料クレジットあり。'),
  },
  {
    id: 'github-models', label: 'GitHub Models', category: 'aggregator',
    baseUrl: 'https://models.github.ai/inference',
    defaultModel: 'openai/gpt-4o-mini', needsKey: true,
    hint: h('Use a GitHub personal access token with models access.', 'models権限のあるGitHubトークンを使います。'),
  },
  {
    id: 'siliconflow', label: 'SiliconFlow', category: 'aggregator',
    baseUrl: 'https://api.siliconflow.com/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3', needsKey: true,
    hint: h('Many open models, some free.', '多くのオープンモデル、一部無料。'),
  },
  {
    id: 'novita', label: 'Novita AI', category: 'aggregator',
    baseUrl: 'https://api.novita.ai/v3/openai',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct', needsKey: true,
    hint: h('Open-model inference.', 'オープンモデル推論。'),
  },
  {
    id: 'venice', label: 'Venice AI', category: 'aggregator',
    baseUrl: 'https://api.venice.ai/api/v1',
    defaultModel: 'llama-3.3-70b', needsKey: true,
    hint: h('Privacy-focused inference.', 'プライバシー重視の推論。'),
  },
  {
    id: 'chutes', label: 'Chutes', category: 'aggregator',
    baseUrl: 'https://llm.chutes.ai/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3-0324', needsKey: true,
    hint: h('Decentralized open-model inference.', '分散型オープンモデル推論。'),
  },
  // --- Chinese labs ---
  {
    id: 'moonshot', label: 'Moonshot Kimi', category: 'chinese',
    baseUrl: 'https://api.moonshot.ai/v1',
    defaultModel: 'kimi-k2-0711-preview', needsKey: true,
    hint: h('Uses your Moonshot API key.', 'MoonshotのAPIキーを使います。'),
  },
  {
    id: 'zhipu', label: 'Zhipu GLM', category: 'chinese',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-plus', needsKey: true,
    hint: h('Uses your Zhipu API key.', 'Zhipu（智譜）のAPIキーを使います。'),
  },
  {
    id: 'qwen', label: 'Alibaba Qwen', category: 'chinese',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus', needsKey: true,
    hint: h('DashScope international endpoint.', 'DashScope国際版エンドポイント。'),
  },
  {
    id: 'minimax', label: 'MiniMax', category: 'chinese',
    baseUrl: 'https://api.minimax.io/v1',
    defaultModel: 'MiniMax-M2', needsKey: true,
    hint: h('Uses your MiniMax API key.', 'MiniMaxのAPIキーを使います。'),
  },
  {
    id: 'stepfun', label: 'StepFun', category: 'chinese',
    baseUrl: 'https://api.stepfun.com/v1',
    defaultModel: 'step-2-16k', needsKey: true,
    hint: h('Uses your StepFun API key.', 'StepFun（階躍星辰）のAPIキーを使います。'),
  },
  {
    id: 'yi', label: '01.AI Yi', category: 'chinese',
    baseUrl: 'https://api.lingyiwanwu.com/v1',
    defaultModel: 'yi-large', needsKey: true,
    hint: h('Uses your 01.AI API key.', '01.AIのAPIキーを使います。'),
  },
  // --- Free / no key ---
  {
    id: 'pollinations', label: 'Pollinations (free)', category: 'free',
    baseUrl: 'https://text.pollinations.ai/openai',
    defaultModel: 'openai-fast', needsKey: false, auth: 'none',
    hint: h('Free, no key. Chat only — tools need a key provider.', '無料・キー不要。チャットのみ（ツールはキーありプロバイダで）。'),
  },
  // --- Local ---
  {
    id: 'ollama', label: 'Ollama (local)', category: 'local',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.1', needsKey: false,
    hint: h('Runs on your machine. Start Ollama with OLLAMA_ORIGINS=* for CORS.', 'ローカル実行。CORSのため OLLAMA_ORIGINS=* で起動してください。'),
  },
  {
    id: 'lmstudio', label: 'LM Studio (local)', category: 'local',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: '', needsKey: false,
    hint: h('Enable CORS in LM Studio server settings.', 'LM Studioのサーバー設定でCORSを有効にしてください。'),
  },
  {
    id: 'llamacpp', label: 'llama.cpp (local)', category: 'local',
    baseUrl: 'http://localhost:8080/v1',
    defaultModel: '', needsKey: false,
    hint: h('llama-server with --jinja for tool calling.', 'ツール呼び出しには llama-server の --jinja が必要です。'),
  },
  {
    id: 'jan', label: 'Jan (local)', category: 'local',
    baseUrl: 'http://localhost:1337/v1',
    defaultModel: '', needsKey: false,
    hint: h('Jan local API server.', 'JanのローカルAPIサーバー。'),
  },
  {
    id: 'vllm', label: 'vLLM (local/self-hosted)', category: 'local',
    baseUrl: 'http://localhost:8000/v1',
    defaultModel: '', needsKey: false,
    hint: h('Self-hosted vLLM OpenAI server.', 'セルフホストのvLLM OpenAIサーバー。'),
  },
  {
    id: 'litellm', label: 'LiteLLM Proxy (self-hosted)', category: 'local',
    baseUrl: 'http://localhost:4000/v1',
    defaultModel: '', needsKey: false,
    hint: h('Route to 100+ providers through your own LiteLLM proxy.', '自分のLiteLLMプロキシ経由で100以上のプロバイダーへ。'),
  },
  // --- Custom ---
  {
    id: 'custom', label: 'Custom (OpenAI-compatible)', category: 'custom',
    baseUrl: '', defaultModel: '', needsKey: false,
    hint: h('Any OpenAI-compatible endpoint with tool calling + streaming.', 'ツール呼び出し＋ストリーミング対応のOpenAI互換エンドポイント。'),
  },
];

export const PROVIDER_CATEGORY_LABELS: Record<ProviderCategory, { en: string; ja: string }> = {
  major: { en: 'Major labs', ja: '主要ラボ' },
  fast: { en: 'Fast inference', ja: '高速推論' },
  aggregator: { en: 'Aggregators', ja: 'アグリゲーター' },
  chinese: { en: 'Chinese labs', ja: '中国系ラボ' },
  free: { en: 'Free / no key', ja: '無料・キー不要' },
  local: { en: 'Local / self-hosted', ja: 'ローカル・セルフホスト' },
  custom: { en: 'Custom', ja: 'カスタム' },
};

/** Build request headers for the selected provider (exported for tests). */
export function buildHeaders(settings: Settings): Record<string, string> {
  const preset = PROVIDER_PRESETS.find((p) => p.id === settings.provider);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(preset?.extraHeaders ?? {}),
  };
  if (settings.apiKey && preset?.auth !== 'none') {
    if (preset?.auth === 'x-api-key') headers['x-api-key'] = settings.apiKey;
    else headers.Authorization = `Bearer ${settings.apiKey}`;
  }
  return headers;
}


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

    const doFetch = (withTools: boolean) =>
      fetch(`${base}/chat/completions`, {
        method: 'POST',
        signal: req.signal,
        headers: buildHeaders(this.settings),
        body: JSON.stringify({
          model: this.settings.model,
          messages: toWireMessages(req.messages),
          ...(withTools && req.tools.length > 0 ? { tools: req.tools, tool_choice: 'auto' } : {}),
          stream: true,
        }),
      });

    let res: Response;
    try {
      res = await doFetch(this.settings.provider !== 'pollinations');
      // Some free providers (e.g. Pollinations) reject tool-bearing
      // requests outright; fall back to plain chat instead of failing.
      if (!res.ok && req.tools.length > 0 && (res.status === 400 || res.status === 422)) {
        res = await doFetch(false);
      }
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
