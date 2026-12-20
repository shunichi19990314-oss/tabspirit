import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../src/markdown';
import {
  describeHttpError,
  extractSseEvents,
  StreamAccumulator,
  toWireMessages,
} from '../src/providers';
import type { ChatMessage } from '../src/types';

describe('message conversion', () => {
  it('converts assistant tool calls and tool results to wire format', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'c1', name: 'calculator', arguments: '{"expression":"6*7"}' }],
      },
      { role: 'tool', toolCallId: 'c1', name: 'calculator', content: '{"result":"42"}' },
      { role: 'assistant', content: 'The answer is 42.' },
    ];
    const wire = toWireMessages(messages);
    expect(wire[2]).toMatchObject({
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'calculator' } }],
    });
    expect(wire[3]).toEqual({ role: 'tool', tool_call_id: 'c1', content: '{"result":"42"}' });
    expect(wire[4]).toEqual({ role: 'assistant', content: 'The answer is 42.' });
  });
});

describe('SSE streaming', () => {
  it('extracts complete events and keeps the partial tail', () => {
    const { events, rest } = extractSseEvents(
      'data: {"a":1}\n\ndata: [DONE]\n\ndata: {"par',
    );
    expect(events).toEqual(['{"a":1}', '[DONE]']);
    expect(rest).toBe('data: {"par');
  });

  it('accumulates text and fragmented tool calls', () => {
    const acc = new StreamAccumulator();
    expect(acc.applyDelta({ content: 'Hel' })).toBe('Hel');
    acc.applyDelta({ content: 'lo' });
    acc.applyDelta({
      tool_calls: [{ index: 0, id: 'c1', function: { name: 'calc', arguments: '{"expr' } }],
    });
    acc.applyDelta({
      tool_calls: [{ index: 0, function: { name: 'ulator', arguments: 'ession":"6*7"}' } }],
    });
    expect(acc.content).toBe('Hello');
    expect(acc.toolCalls()).toEqual([
      { id: 'c1', name: 'calculator', arguments: '{"expression":"6*7"}' },
    ]);
  });

  it('describes HTTP errors helpfully', () => {
    expect(describeHttpError(401, 'bad key')).toMatch(/API key/);
    expect(describeHttpError(429, '')).toMatch(/Rate limited/);
    expect(describeHttpError(404, '')).toMatch(/model/i);
  });
});

describe('safe markdown', () => {
  it('renders bold, lists, code blocks and links', () => {
    const html = renderMarkdown('**bold** and `code`\n\n- one\n- two\n\n```js\nconst x = 1;\n```\n\n[link](https://example.com)');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('const x = 1;');
    expect(html).toContain('href="https://example.com"');
  });

  it('escapes raw HTML and blocks javascript: links', () => {
    const html = renderMarkdown('<script>alert(1)</script> [x](javascript:alert(1)) <img src=x onerror=alert(1)>');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('&lt;script&gt;');
  });
});
