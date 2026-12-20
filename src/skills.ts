import { evaluateExpression, formatNumber } from './calculator';
import { MemoryNotes, type KeyValueStore } from './storage';
import type { ToolDefinition } from './types';

/**
 * Skill registry. Each skill contributes tool definitions, an optional
 * system-prompt fragment, and executors. Side-effect tools are flagged
 * `requiresApproval` — the agent loop will not run them without an
 * explicit user approval card.
 */

export interface ToolContext {
  store: KeyValueStore;
  /** Ask the user to pick a text file; resolves with its contents. */
  pickTextFile: () => Promise<{ name: string; text: string }>;
  /** Show a reminder toast/notification inside the app. */
  remind: (message: string) => void;
  fetchImpl: typeof fetch;
  now: () => Date;
}

export interface ToolSpec {
  definition: ToolDefinition;
  requiresApproval: boolean;
  execute: (args: Record<string, unknown>, ctx: ToolContext) => Promise<string>;
}

export interface Skill {
  id: string;
  name: { en: string; ja: string };
  description: { en: string; ja: string };
  systemPrompt?: string;
  tools: ToolSpec[];
}

function def(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[] = [],
): ToolDefinition {
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: { type: 'object', properties, required, additionalProperties: false },
    },
  };
}

const str = (description: string) => ({ type: 'string', description });
const num = (description: string) => ({ type: 'number', description });

function needString(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  if (typeof v !== 'string' || v.trim() === '') throw new Error(`Missing argument: ${key}`);
  return v;
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n…[truncated ${text.length - max} chars]`;
}

/* ---------------- Core ---------------- */

const coreSkill: Skill = {
  id: 'core',
  name: { en: 'Core', ja: 'コア' },
  description: {
    en: 'Time, calculator, and persistent memory notes.',
    ja: '時刻・計算・永続メモリノート。',
  },
  systemPrompt:
    'Use memory_save when the user asks you to remember something, and memory_list to recall notes.',
  tools: [
    {
      definition: def('current_time', 'Get the current local date and time.', {}),
      requiresApproval: false,
      execute: async (_args, ctx) => {
        const d = ctx.now();
        return JSON.stringify({
          local: d.toLocaleString(),
          iso: d.toISOString(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          weekday: d.toLocaleDateString('en-US', { weekday: 'long' }),
        });
      },
    },
    {
      definition: def(
        'calculator',
        'Evaluate an arithmetic expression safely. Supports + - * / % ^, parentheses, sqrt/abs/floor/ceil/round/sin/cos/tan/log/ln, pi, e.',
        { expression: str('Arithmetic expression, e.g. "128 * 46 + 7"') },
        ['expression'],
      ),
      requiresApproval: false,
      execute: async (args) => {
        const expression = needString(args, 'expression');
        const value = evaluateExpression(expression);
        return JSON.stringify({ expression, result: formatNumber(value) });
      },
    },
    {
      definition: def(
        'memory_save',
        'Save a persistent note about the user or their preferences (stored only in this browser).',
        { text: str('The note to remember') },
        ['text'],
      ),
      requiresApproval: false,
      execute: async (args, ctx) => {
        const note = new MemoryNotes(ctx.store).save(needString(args, 'text'));
        return JSON.stringify({ saved: true, id: note.id, text: note.text });
      },
    },
    {
      definition: def('memory_list', 'List all saved memory notes.', {}),
      requiresApproval: false,
      execute: async (_args, ctx) => {
        const notes = new MemoryNotes(ctx.store).list();
        return JSON.stringify({
          count: notes.length,
          notes: notes.map((n) => ({ id: n.id, text: n.text, savedAt: new Date(n.createdAt).toISOString() })),
        });
      },
    },
    {
      definition: def(
        'memory_delete',
        'Delete a memory note by id (ids come from memory_list).',
        { id: str('Note id to delete') },
        ['id'],
      ),
      requiresApproval: true,
      execute: async (args, ctx) => {
        const ok = new MemoryNotes(ctx.store).delete(needString(args, 'id'));
        return JSON.stringify({ deleted: ok });
      },
    },
  ],
};

/* ---------------- Web ---------------- */

const webSkill: Skill = {
  id: 'web',
  name: { en: 'Web', ja: 'Web' },
  description: {
    en: 'Fetch URLs and search Wikipedia. Subject to CORS.',
    ja: 'URL取得とWikipedia検索。CORSの制約あり。',
  },
  systemPrompt:
    'fetch_url only works for sites that allow cross-origin requests (CORS); if it fails, say so and try wikipedia_search instead.',
  tools: [
    {
      definition: def(
        'fetch_url',
        'Fetch a URL with GET and return extracted text (max ~6000 chars). Many sites block this via CORS.',
        { url: str('Absolute http(s) URL') },
        ['url'],
      ),
      requiresApproval: false,
      execute: async (args, ctx) => {
        const url = needString(args, 'url');
        const parsed = new URL(url);
        if (!/^https?:$/.test(parsed.protocol)) throw new Error('Only http(s) URLs are allowed');
        let res: Response;
        try {
          res = await ctx.fetchImpl(url, { headers: { Accept: 'text/html,text/plain,*/*' } });
        } catch {
          throw new Error(
            `Network/CORS error fetching ${url}. The site likely does not allow cross-origin browser requests.`,
          );
        }
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
        const raw = await res.text();
        const text = raw
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/\s+/g, ' ')
          .trim();
        return truncate(text || '(empty response)', 6000);
      },
    },
    {
      definition: def(
        'wikipedia_search',
        'Search Wikipedia and return the top article summary.',
        {
          query: str('Search query'),
          lang: str('Wikipedia language code, e.g. "en" or "ja" (default "en")'),
        },
        ['query'],
      ),
      requiresApproval: false,
      execute: async (args, ctx) => {
        const query = needString(args, 'query');
        const lang = typeof args.lang === 'string' && /^[a-z-]{2,10}$/.test(args.lang) ? args.lang : 'en';
        const searchUrl =
          `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&origin=*` +
          `&srlimit=3&srsearch=${encodeURIComponent(query)}`;
        const searchRes = await ctx.fetchImpl(searchUrl);
        if (!searchRes.ok) throw new Error(`Wikipedia search failed: HTTP ${searchRes.status}`);
        const search = (await searchRes.json()) as {
          query?: { search?: { title: string }[] };
        };
        const hits = search.query?.search ?? [];
        if (hits.length === 0) return JSON.stringify({ found: false, query });
        const title = hits[0].title;
        const summaryRes = await ctx.fetchImpl(
          `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
        );
        if (!summaryRes.ok) throw new Error(`Wikipedia summary failed: HTTP ${summaryRes.status}`);
        const summary = (await summaryRes.json()) as {
          title?: string;
          extract?: string;
          content_urls?: { desktop?: { page?: string } };
        };
        return JSON.stringify({
          found: true,
          title: summary.title ?? title,
          extract: truncate(summary.extract ?? '', 2000),
          url: summary.content_urls?.desktop?.page ?? '',
          otherResults: hits.slice(1).map((h) => h.title),
        });
      },
    },
  ],
};

/* ---------------- Files ---------------- */

const filesSkill: Skill = {
  id: 'files',
  name: { en: 'Files', ja: 'ファイル' },
  description: {
    en: 'Read a text file you pick; download generated files (approval).',
    ja: '選んだテキストファイルの読み込みと、生成ファイルのダウンロード（承認制）。',
  },
  tools: [
    {
      definition: def(
        'read_text_file',
        'Ask the user to pick a text file and return its contents (max ~8000 chars).',
        {},
      ),
      requiresApproval: true,
      execute: async (_args, ctx) => {
        const file = await ctx.pickTextFile();
        return JSON.stringify({ name: file.name, content: truncate(file.text, 8000) });
      },
    },
    {
      definition: def(
        'download_file',
        'Download a text file with the given name and content to the user\'s device.',
        {
          filename: str('File name, e.g. "summary.txt"'),
          content: str('Full text content of the file'),
        },
        ['filename', 'content'],
      ),
      requiresApproval: true,
      execute: async (args) => {
        const filename = needString(args, 'filename').replace(/[\\/:*?"<>|]/g, '_');
        const content = typeof args.content === 'string' ? args.content : '';
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        return JSON.stringify({ downloaded: filename, bytes: blob.size });
      },
    },
  ],
};

/* ---------------- Device (Web Serial) ---------------- */

interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  writable: WritableStream<Uint8Array> | null;
  getInfo(): { usbVendorId?: number; usbProductId?: number; bluetoothServiceClassId?: string };
}

interface SerialLike {
  getPorts(): Promise<SerialPortLike[]>;
  requestPort(): Promise<SerialPortLike>;
}

function getSerial(): SerialLike | null {
  const nav = navigator as Navigator & { serial?: SerialLike };
  return nav.serial ?? null;
}

let activePort: SerialPortLike | null = null;

const deviceSkill: Skill = {
  id: 'device',
  name: { en: 'Device (Web Serial)', ja: 'デバイス (Web Serial)' },
  description: {
    en: 'Talk to serial / Bluetooth RFCOMM devices from the tab. Chromium only.',
    ja: 'タブからシリアル／Bluetooth RFCOMM機器と通信。Chromium系のみ。',
  },
  systemPrompt:
    'serial_send writes text to a user-approved serial/Bluetooth RFCOMM device. Always explain what you are about to send before calling it.',
  tools: [
    {
      definition: def(
        'serial_status',
        'Check whether Web Serial is supported and which ports the user has already granted.',
        {},
      ),
      requiresApproval: false,
      execute: async () => {
        const serial = getSerial();
        if (!serial) {
          return JSON.stringify({
            supported: false,
            message: 'Web Serial is not available in this browser. Use Chrome/Edge on desktop.',
          });
        }
        const ports = await serial.getPorts();
        return JSON.stringify({
          supported: true,
          grantedPorts: ports.map((p) => p.getInfo()),
          connected: activePort !== null,
        });
      },
    },
    {
      definition: def(
        'serial_send',
        'Open a user-selected serial/Bluetooth RFCOMM port and send text to it.',
        {
          text: str('Text to send to the device'),
          baudRate: num('Baud rate (default 115200; ignored for Bluetooth RFCOMM)'),
        },
        ['text'],
      ),
      requiresApproval: true,
      execute: async (args) => {
        const serial = getSerial();
        if (!serial) {
          throw new Error('Web Serial is not available in this browser. Use Chrome/Edge on desktop.');
        }
        const text = needString(args, 'text');
        const baudRate = typeof args.baudRate === 'number' ? args.baudRate : 115200;
        if (!activePort) {
          const granted = await serial.getPorts();
          activePort = granted[0] ?? (await serial.requestPort());
          await activePort.open({ baudRate });
        }
        if (!activePort.writable) throw new Error('Port is not writable');
        const writer = activePort.writable.getWriter();
        try {
          await writer.write(new TextEncoder().encode(text));
        } finally {
          writer.releaseLock();
        }
        return JSON.stringify({ sent: text, bytes: new TextEncoder().encode(text).length });
      },
    },
  ],
};

/* ---------------- System ---------------- */

const systemSkill: Skill = {
  id: 'system',
  name: { en: 'System', ja: 'システム' },
  description: {
    en: 'Clipboard, notifications, and reminders (approval).',
    ja: 'クリップボード・通知・リマインダー（承認制）。',
  },
  tools: [
    {
      definition: def(
        'clipboard_write',
        'Copy text to the user\'s clipboard.',
        { text: str('Text to copy') },
        ['text'],
      ),
      requiresApproval: true,
      execute: async (args) => {
        const text = needString(args, 'text');
        await navigator.clipboard.writeText(text);
        return JSON.stringify({ copied: true, chars: text.length });
      },
    },
    {
      definition: def(
        'notify',
        'Show a browser notification.',
        { title: str('Notification title'), body: str('Notification body') },
        ['title'],
      ),
      requiresApproval: true,
      execute: async (args) => {
        if (!('Notification' in window)) throw new Error('Notifications are not supported here');
        if (Notification.permission === 'default') await Notification.requestPermission();
        if (Notification.permission !== 'granted') {
          throw new Error('Notification permission was not granted');
        }
        new Notification(needString(args, 'title'), {
          body: typeof args.body === 'string' ? args.body : '',
        });
        return JSON.stringify({ notified: true });
      },
    },
    {
      definition: def(
        'set_reminder',
        'Set a reminder that fires while this tab stays open.',
        {
          message: str('Reminder message'),
          delayMinutes: num('Minutes from now (may be fractional, e.g. 0.5)'),
        },
        ['message', 'delayMinutes'],
      ),
      requiresApproval: true,
      execute: async (args, ctx) => {
        const message = needString(args, 'message');
        const delay = typeof args.delayMinutes === 'number' ? args.delayMinutes : NaN;
        if (!Number.isFinite(delay) || delay < 0 || delay > 60 * 24) {
          throw new Error('delayMinutes must be between 0 and 1440');
        }
        setTimeout(() => ctx.remind(message), delay * 60_000);
        return JSON.stringify({
          scheduled: true,
          message,
          firesAt: new Date(Date.now() + delay * 60_000).toISOString(),
          note: 'Fires only while this tab remains open.',
        });
      },
    },
  ],
};

export const ALL_SKILLS: Skill[] = [coreSkill, webSkill, filesSkill, deviceSkill, systemSkill];

export function enabledTools(skills: Skill[], enabledIds: Set<string>): ToolSpec[] {
  return skills.filter((s) => enabledIds.has(s.id)).flatMap((s) => s.tools);
}

export function findTool(skills: Skill[], enabledIds: Set<string>, name: string): ToolSpec | undefined {
  return enabledTools(skills, enabledIds).find((t) => t.definition.function.name === name);
}

export function toolDefinitions(skills: Skill[], enabledIds: Set<string>): ToolDefinition[] {
  return enabledTools(skills, enabledIds).map((t) => t.definition);
}

export function skillSystemPrompts(skills: Skill[], enabledIds: Set<string>): string[] {
  return skills
    .filter((s) => enabledIds.has(s.id) && s.systemPrompt)
    .map((s) => s.systemPrompt as string);
}
