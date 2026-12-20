import { APP_NAME } from './config';
import {
  ALL_SKILLS,
  findTool,
  skillSystemPrompts,
  toolDefinitions,
  type Skill,
  type ToolContext,
} from './skills';
import type {
  AuditEntry,
  ChatMessage,
  ModelClient,
  ToolCall,
} from './types';

export const MAX_STEPS = 8;

export interface ToolEvent {
  call: ToolCall;
  args: Record<string, unknown>;
  requiresApproval: boolean;
}

export interface AgentCallbacks {
  onAssistantText: (fullText: string) => void;
  onToolStart: (event: ToolEvent) => void;
  /** Resolve true to run the tool, false to reject it. */
  requestApproval: (event: ToolEvent) => Promise<boolean>;
  onToolDone: (
    event: ToolEvent,
    outcome: { status: 'ok' | 'error' | 'rejected'; result: string },
  ) => void;
  onAudit: (entry: AuditEntry) => void;
}

export function buildSystemPrompt(enabledIds: Set<string>, skills: Skill[] = ALL_SKILLS): string {
  const fragments = skillSystemPrompts(skills, enabledIds);
  return [
    `You are ${APP_NAME}, a personal AI agent that lives entirely in a browser tab.`,
    'You can call tools to act in the browser: time, calculator, memory notes, web fetch, files, clipboard, notifications, reminders, and Web Serial devices.',
    'Side-effect tools require explicit user approval; if the user rejects a tool, acknowledge it gracefully and do not retry the same action.',
    'Be concise and helpful. Reply in the same language the user writes in. Use markdown sparingly (lists, bold, code blocks).',
    ...fragments,
  ].join('\n');
}

export function summarizeArgs(args: Record<string, unknown>): string {
  const text = JSON.stringify(args);
  return text.length <= 160 ? text : `${text.slice(0, 157)}…`;
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw) as unknown;
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * The agent loop: model -> (approval gate) -> tools -> results -> model,
 * until the model answers with plain text or MAX_STEPS is hit.
 * `history` is mutated in place with assistant/tool messages.
 */
export async function runAgent(options: {
  client: ModelClient;
  history: ChatMessage[];
  enabledSkills: Set<string>;
  ctx: ToolContext;
  signal: AbortSignal;
  callbacks: AgentCallbacks;
  skills?: Skill[];
}): Promise<void> {
  const { client, history, enabledSkills, ctx, signal, callbacks } = options;
  const skills = options.skills ?? ALL_SKILLS;
  const tools = toolDefinitions(skills, enabledSkills);

  for (let step = 0; step < MAX_STEPS; step++) {
    let streamed = '';
    const response = await client.streamChat({
      messages: [
        { role: 'system', content: buildSystemPrompt(enabledSkills, skills) },
        ...history,
      ],
      tools,
      signal,
      onText: (delta) => {
        streamed += delta;
        callbacks.onAssistantText(streamed);
      },
    });

    history.push({
      role: 'assistant',
      content: response.content,
      ...(response.toolCalls.length > 0 ? { toolCalls: response.toolCalls } : {}),
    });

    if (response.toolCalls.length === 0) return;

    for (const call of response.toolCalls) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const spec = findTool(skills, enabledSkills, call.name);
      const args = parseArgs(call.arguments);
      const event: ToolEvent = {
        call,
        args,
        requiresApproval: spec?.requiresApproval ?? true,
      };
      callbacks.onToolStart(event);

      let status: 'ok' | 'error' | 'rejected';
      let result: string;
      let mode: AuditEntry['mode'] = 'auto';

      if (!spec) {
        status = 'error';
        result = JSON.stringify({ error: `Unknown or disabled tool: ${call.name}` });
      } else if (spec.requiresApproval) {
        const approved = await callbacks.requestApproval(event);
        if (!approved) {
          status = 'rejected';
          mode = 'rejected';
          result = JSON.stringify({
            rejected: true,
            message: 'The user rejected this action. Do not retry it; ask what they would prefer instead.',
          });
        } else {
          mode = 'approved';
          ({ status, result } = await execute(spec.execute, args, ctx));
        }
      } else {
        ({ status, result } = await execute(spec.execute, args, ctx));
      }

      callbacks.onAudit({
        id: `audit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        tool: call.name,
        argsSummary: summarizeArgs(args),
        mode,
        status,
        resultSummary: result.length <= 200 ? result : `${result.slice(0, 197)}…`,
      });
      callbacks.onToolDone(event, { status, result });
      history.push({ role: 'tool', toolCallId: call.id, name: call.name, content: result });
    }
  }

  history.push({
    role: 'assistant',
    content: `I stopped after ${MAX_STEPS} tool steps to avoid looping forever. Ask me to continue if you'd like.`,
  });
  callbacks.onAssistantText(
    `I stopped after ${MAX_STEPS} tool steps to avoid looping forever. Ask me to continue if you'd like.`,
  );
}

async function execute(
  fn: (args: Record<string, unknown>, ctx: ToolContext) => Promise<string>,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<{ status: 'ok' | 'error'; result: string }> {
  try {
    return { status: 'ok', result: await fn(args, ctx) };
  } catch (err) {
    return {
      status: 'error',
      result: JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
    };
  }
}
