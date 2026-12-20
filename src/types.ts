export interface ToolCall {
  id: string;
  name: string;
  /** Raw JSON string of arguments, as produced by the model. */
  arguments: string;
}

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ModelRequest {
  messages: ChatMessage[];
  tools: ToolDefinition[];
  signal: AbortSignal;
  onText: (delta: string) => void;
}

export interface ModelResponse {
  content: string;
  toolCalls: ToolCall[];
}

export interface ModelClient {
  readonly label: string;
  streamChat(req: ModelRequest): Promise<ModelResponse>;
}

export interface Settings {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  demoMode?: boolean; // legacy, ignored
}

export interface AuditEntry {
  id: string;
  timestamp: number;
  tool: string;
  argsSummary: string;
  mode: 'auto' | 'approved' | 'rejected';
  status: 'ok' | 'error' | 'rejected';
  resultSummary: string;
}
