import { describe, expect, it } from 'vitest';
import { runAgent } from '../src/agent';
import { decideMock, MockModelClient } from '../src/mock';
import { ALL_SKILLS, type ToolContext } from '../src/skills';
import { memoryStore } from '../src/storage';
import type { AuditEntry, ChatMessage } from '../src/types';

function testCtx(): ToolContext {
  return {
    store: memoryStore(),
    pickTextFile: async () => ({ name: 'a.txt', text: 'hello' }),
    remind: () => {},
    fetchImpl: fetch,
    now: () => new Date(),
  };
}

describe('mock model decisions', () => {
  it('routes calculation requests to the calculator tool', () => {
    const d = decideMock([{ role: 'user', content: "What's 128 × 46 + 7?" }]);
    expect(d.type).toBe('tools');
    if (d.type === 'tools') {
      expect(d.calls[0].name).toBe('calculator');
      expect(JSON.parse(d.calls[0].arguments).expression).toContain('128');
    }
  });

  it('emits parallel calls for time + calculation', () => {
    const d = decideMock([{ role: 'user', content: "What time is it, and what's 128 × 46 + 7?" }]);
    expect(d.type).toBe('tools');
    if (d.type === 'tools') {
      expect(d.calls.map((c) => c.name)).toEqual(['current_time', 'calculator']);
    }
  });

  it('routes Japanese remember/recall prompts', () => {
    const save = decideMock([{ role: 'user', content: '覚えて：熱いバトルアニメが好き' }]);
    expect(save.type).toBe('tools');
    if (save.type === 'tools') {
      expect(save.calls[0].name).toBe('memory_save');
      expect(JSON.parse(save.calls[0].arguments).text).toContain('熱いバトルアニメ');
    }
    const list = decideMock([{ role: 'user', content: '何を覚えてる？' }]);
    expect(list.type).toBe('tools');
    if (list.type === 'tools') expect(list.calls[0].name).toBe('memory_list');
  });

  it('routes file creation to the approval-gated download tool', () => {
    const d = decideMock([{ role: 'user', content: 'Create a summary file for me' }]);
    expect(d.type).toBe('tools');
    if (d.type === 'tools') expect(d.calls[0].name).toBe('download_file');
  });

  it('answers with text after tool results arrive', () => {
    const d = decideMock([
      { role: 'user', content: "What's 6*7?" },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'x', name: 'calculator', arguments: '{"expression":"6*7"}' }],
      },
      { role: 'tool', toolCallId: 'x', name: 'calculator', content: '{"expression":"6*7","result":"42"}' },
    ]);
    expect(d.type).toBe('text');
    if (d.type === 'text') expect(d.text).toContain('42');
  });
});

describe('agent loop with mock model', () => {
  it('runs tools, feeds results back, and audits every execution', async () => {
    const history: ChatMessage[] = [
      { role: 'user', content: "What time is it, and what's 128 × 46 + 7?" },
    ];
    const audit: AuditEntry[] = [];
    let finalText = '';
    await runAgent({
      client: new MockModelClient(),
      history,
      enabledSkills: new Set(ALL_SKILLS.map((s) => s.id)),
      ctx: testCtx(),
      signal: new AbortController().signal,
      callbacks: {
        onAssistantText: (t) => { finalText = t; },
        onToolStart: () => {},
        requestApproval: async () => true,
        onToolDone: () => {},
        onAudit: (e) => audit.push(e),
      },
    });
    expect(finalText).toContain('5895');
    expect(audit.map((a) => a.tool)).toEqual(['current_time', 'calculator']);
    expect(audit.every((a) => a.mode === 'auto' && a.status === 'ok')).toBe(true);
    // History contains the full tool round-trip for the next turn.
    expect(history.some((m) => m.role === 'tool')).toBe(true);
  });

  it('rejection is fed back to the model and audited', async () => {
    const history: ChatMessage[] = [{ role: 'user', content: 'Create a summary file for me' }];
    const audit: AuditEntry[] = [];
    let finalText = '';
    await runAgent({
      client: new MockModelClient(),
      history,
      enabledSkills: new Set(ALL_SKILLS.map((s) => s.id)),
      ctx: testCtx(),
      signal: new AbortController().signal,
      callbacks: {
        onAssistantText: (t) => { finalText = t; },
        onToolStart: () => {},
        requestApproval: async () => false,
        onToolDone: () => {},
        onAudit: (e) => audit.push(e),
      },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ tool: 'download_file', mode: 'rejected', status: 'rejected' });
    expect(finalText.toLowerCase()).toContain('rejected');
  });

  it('multi-step showcase chains time -> memory -> approved file', async () => {
    const history: ChatMessage[] = [{ role: 'user', content: 'Run the multi-step showcase' }];
    const audit: AuditEntry[] = [];
    await runAgent({
      client: new MockModelClient(),
      history,
      enabledSkills: new Set(ALL_SKILLS.map((s) => s.id)),
      ctx: testCtx(),
      signal: new AbortController().signal,
      callbacks: {
        onAssistantText: () => {},
        onToolStart: () => {},
        // Approve without actually downloading in the test env: download_file
        // uses DOM APIs, so reject the file step and verify the chain order.
        requestApproval: async () => false,
        onToolDone: () => {},
        onAudit: (e) => audit.push(e),
      },
    });
    expect(audit.map((a) => a.tool)).toEqual(['current_time', 'memory_list', 'download_file']);
  });
});
