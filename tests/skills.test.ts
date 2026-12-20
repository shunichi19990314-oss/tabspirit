import { describe, expect, it } from 'vitest';
import { ALL_SKILLS, enabledTools, findTool, toolDefinitions } from '../src/skills';
import { MemoryNotes, memoryStore } from '../src/storage';
import type { ToolContext } from '../src/skills';

function testCtx(): ToolContext {
  return {
    store: memoryStore(),
    pickTextFile: async () => ({ name: 'a.txt', text: 'hello' }),
    remind: () => {},
    fetchImpl: fetch,
    now: () => new Date('2026-12-20T11:30:00+09:00'),
  };
}

describe('skill registry', () => {
  const all = new Set(ALL_SKILLS.map((s) => s.id));

  it('exposes unique tool names', () => {
    const names = enabledTools(ALL_SKILLS, all).map((t) => t.definition.function.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('calculator');
    expect(names).toContain('serial_send');
  });

  it('classifies side-effect tools as approval-required, read-only as auto', () => {
    const approval = (name: string) => findTool(ALL_SKILLS, all, name)?.requiresApproval;
    // Side effects -> approval card
    for (const name of [
      'download_file',
      'clipboard_write',
      'notify',
      'set_reminder',
      'serial_send',
      'read_text_file',
      'memory_delete',
    ]) {
      expect(approval(name), name).toBe(true);
    }
    // Read-only -> runs directly
    for (const name of [
      'current_time',
      'calculator',
      'memory_save',
      'memory_list',
      'fetch_url',
      'wikipedia_search',
      'serial_status',
    ]) {
      expect(approval(name), name).toBe(false);
    }
  });

  it('respects disabled skills', () => {
    const onlyCore = new Set(['core']);
    const defs = toolDefinitions(ALL_SKILLS, onlyCore).map((d) => d.function.name);
    expect(defs).toContain('calculator');
    expect(defs).not.toContain('fetch_url');
    expect(findTool(ALL_SKILLS, onlyCore, 'fetch_url')).toBeUndefined();
  });

  it('every tool definition is a valid OpenAI function schema', () => {
    for (const def of toolDefinitions(ALL_SKILLS, all)) {
      expect(def.type).toBe('function');
      expect(def.function.description.length).toBeGreaterThan(10);
      expect(def.function.parameters).toMatchObject({ type: 'object' });
    }
  });
});

describe('tool execution', () => {
  const all = new Set(ALL_SKILLS.map((s) => s.id));

  it('calculator tool computes and reports errors as exceptions', async () => {
    const calc = findTool(ALL_SKILLS, all, 'calculator')!;
    const out = JSON.parse(await calc.execute({ expression: '6*7' }, testCtx()));
    expect(out.result).toBe('42');
    await expect(calc.execute({ expression: '1/0' }, testCtx())).rejects.toThrow();
    await expect(calc.execute({}, testCtx())).rejects.toThrow(/Missing/);
  });

  it('memory tools persist through the store', async () => {
    const ctx = testCtx();
    const save = findTool(ALL_SKILLS, all, 'memory_save')!;
    const list = findTool(ALL_SKILLS, all, 'memory_list')!;
    const del = findTool(ALL_SKILLS, all, 'memory_delete')!;
    const saved = JSON.parse(await save.execute({ text: 'likes anime' }, ctx));
    expect(saved.saved).toBe(true);
    const listed = JSON.parse(await list.execute({}, ctx));
    expect(listed.count).toBe(1);
    expect(listed.notes[0].text).toBe('likes anime');
    const deleted = JSON.parse(await del.execute({ id: saved.id }, ctx));
    expect(deleted.deleted).toBe(true);
    expect(JSON.parse(await list.execute({}, ctx)).count).toBe(0);
  });

  it('MemoryNotes round-trips and deletes by id', () => {
    const notes = new MemoryNotes(memoryStore());
    const a = notes.save('one');
    notes.save('two');
    expect(notes.list()).toHaveLength(2);
    expect(notes.delete(a.id)).toBe(true);
    expect(notes.delete('nope')).toBe(false);
    expect(notes.list()[0].text).toBe('two');
  });

  it('fetch_url rejects non-http schemes', async () => {
    const tool = findTool(ALL_SKILLS, all, 'fetch_url')!;
    await expect(tool.execute({ url: 'file:///etc/passwd' }, testCtx())).rejects.toThrow();
  });
});
