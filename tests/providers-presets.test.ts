import { describe, expect, it } from 'vitest';
import { buildHeaders, PROVIDER_PRESETS } from '../src/providers';
import type { Settings } from '../src/types';

const base: Settings = {
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: 'test-key',
  model: 'gpt-4o-mini',
  demoMode: false,
};

describe('provider presets', () => {
  it('has many providers with unique ids', () => {
    expect(PROVIDER_PRESETS.length).toBeGreaterThanOrEqual(30);
    const ids = PROVIDER_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every preset has a valid base URL or is custom', () => {
    for (const p of PROVIDER_PRESETS) {
      if (p.id === 'custom') continue;
      expect(p.baseUrl, p.id).toMatch(/^https?:\/\//);
      expect(() => new URL(p.baseUrl), p.id).not.toThrow();
    }
  });

  it('covers major labs and local runtimes', () => {
    const ids = new Set(PROVIDER_PRESETS.map((p) => p.id));
    for (const id of ['gemini', 'openai', 'anthropic', 'xai', 'deepseek', 'groq', 'openrouter', 'ollama', 'lmstudio', 'pollinations']) {
      expect(ids.has(id), id).toBe(true);
    }
  });

  it('sends Bearer auth by default', () => {
    expect(buildHeaders(base).Authorization).toBe('Bearer test-key');
  });

  it('sends x-api-key + browser-access headers for Anthropic', () => {
    const headers = buildHeaders({ ...base, provider: 'anthropic' });
    expect(headers['x-api-key']).toBe('test-key');
    expect(headers.Authorization).toBeUndefined();
    expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(headers['anthropic-version']).toBeTruthy();
  });

  it('sends no auth for no-key providers', () => {
    const headers = buildHeaders({ ...base, provider: 'pollinations' });
    expect(headers.Authorization).toBeUndefined();
    expect(headers['x-api-key']).toBeUndefined();
  });
});
