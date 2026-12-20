import './style.css';
import { APP_NAME, APP_TAGLINE } from './config';
import { runAgent, type ToolEvent } from './agent';
import { t, type Lang } from './i18n';
import { escapeHtml, renderMarkdown } from './markdown';
import {
  OpenAiCompatibleClient,
  PROVIDER_CATEGORY_LABELS,
  PROVIDER_PRESETS,
  type ProviderCategory,
} from './providers';
import { ALL_SKILLS, type ToolContext } from './skills';
import { browserStore, loadJson, saveJson } from './storage';
import type { AuditEntry, ChatMessage, Settings } from './types';

/* ---------------- State ---------------- */

type ToolStatus = 'awaiting-approval' | 'running' | 'ok' | 'error' | 'rejected';

type Entry =
  | { kind: 'user' | 'assistant' | 'error'; text: string }
  | {
      kind: 'tool';
      callId: string;
      name: string;
      args: Record<string, unknown>;
      status: ToolStatus;
      result?: string;
    };

const store = browserStore;

let lang: Lang = loadJson<Lang>(store, 'lang', navigator.language.startsWith('ja') ? 'ja' : 'en');
const FREE_PRESET = PROVIDER_PRESETS.find((p) => p.id === 'pollinations')!;
let settings: Settings = loadJson<Settings>(store, 'settings', {
  provider: FREE_PRESET.id,
  baseUrl: FREE_PRESET.baseUrl,
  apiKey: '',
  model: FREE_PRESET.defaultModel,
});
// Migrate away from the removed demo mode: anyone who had it on (or never
// entered a key for a key-required provider) lands on the free provider.
if (settings.provider === 'pollinations' && settings.model === 'openai') {
  settings = { ...settings, model: FREE_PRESET.defaultModel };
}
if (settings.demoMode || (!settings.apiKey && settings.provider !== FREE_PRESET.id &&
    PROVIDER_PRESETS.find((p) => p.id === settings.provider)?.needsKey)) {
  settings = { provider: FREE_PRESET.id, baseUrl: FREE_PRESET.baseUrl, apiKey: '', model: FREE_PRESET.defaultModel };
}
let enabledSkills = new Set<string>(
  loadJson<string[]>(store, 'enabled-skills', ALL_SKILLS.map((s) => s.id)),
);
let entries: Entry[] = loadJson<Entry[]>(store, 'entries', []);
let history: ChatMessage[] = loadJson<ChatMessage[]>(store, 'history', []);
let audit: AuditEntry[] = loadJson<AuditEntry[]>(store, 'audit', []);

let busy = false;
let abort: AbortController | null = null;
let streamingEntry: { kind: 'assistant'; text: string } | null = null;
let showTyping = false;
let sidebarOpen = false;
let auditOpen = false;
let settingsOpen = false;
const approvalResolvers = new Map<string, (ok: boolean) => void>();

const persist = () => {
  saveJson(store, 'entries', entries.slice(-300));
  saveJson(store, 'history', history.slice(-200));
  saveJson(store, 'audit', audit.slice(-200));
  saveJson(store, 'settings', settings);
  saveJson(store, 'enabled-skills', [...enabledSkills]);
  saveJson(store, 'lang', lang);
};

/* ---------------- DOM helpers ---------------- */

const app = document.getElementById('app')!;
const el = (html: string): HTMLElement => {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild as HTMLElement;
};
const esc = escapeHtml;

function toast(message: string) {
  document.querySelector('.toast')?.remove();
  const node = el(`<div class="toast" role="status"></div>`);
  node.textContent = message;
  document.body.append(node);
  setTimeout(() => node.remove(), 8000);
}

const ctx: ToolContext = {
  store,
  fetchImpl: (input, init) => fetch(input, init),
  now: () => new Date(),
  remind: (message) => {
    toast(`⏰ ${t(lang).reminder}: ${message}`);
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(`${APP_NAME} — ${t(lang).reminder}`, { body: message });
    }
  },
  pickTextFile: () =>
    new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'text/*,.md,.json,.csv,.log';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return reject(new Error('No file was selected'));
        resolve({ name: file.name, text: await file.text() });
      };
      input.oncancel = () => reject(new Error('File selection was cancelled'));
      input.click();
    }),
};

/* ---------------- Rendering ---------------- */

function render() {
  const s = t(lang);
  const scrollEl = document.querySelector('.messages');
  const prevScroll = scrollEl?.scrollTop ?? 0;
  const wasNearBottom =
    !scrollEl || scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 160;

  app.innerHTML = '';
  app.append(renderSidebar(), renderMain());

  if (auditOpen) app.append(renderAudit());
  if (settingsOpen) app.append(renderSettings());

  const messages = document.querySelector('.messages')!;
  messages.scrollTop = wasNearBottom ? messages.scrollHeight : prevScroll;

  const textarea = document.querySelector<HTMLTextAreaElement>('.composer textarea');
  if (textarea && !busy && window.innerWidth > 820) textarea.focus({ preventScroll: true });
  void s;
}

function renderSidebar(): HTMLElement {
  const s = t(lang);
  const sidebar = el(`
    <aside class="sidebar ${sidebarOpen ? 'open' : ''}">
      <div class="brand">
        <img src="./icon.svg" alt="">
        <div><h1>${esc(APP_NAME)}</h1><p>${esc(s.tagline)}</p></div>
      </div>
      <button class="btn primary block" data-action="new-chat">＋ ${esc(s.newChat)}</button>
      <section class="side-section">
        <h2>${esc(s.skills)}</h2>
        <div class="skill-list"></div>
      </section>
      <div class="side-footer">
        <button class="btn block" data-action="open-audit">🛡 ${esc(s.auditLog)} (${audit.length})</button>
        <button class="btn block" data-action="open-settings">⚙ ${esc(s.settings)}</button>
        <div class="lang-row">
          <button class="btn ${lang === 'en' ? 'active' : ''}" data-action="lang-en">English</button>
          <button class="btn ${lang === 'ja' ? 'active' : ''}" data-action="lang-ja">日本語</button>
        </div>
      </div>
    </aside>`);

  const list = sidebar.querySelector('.skill-list')!;
  for (const skill of ALL_SKILLS) {
    const row = el(`
      <label class="skill-row">
        <input type="checkbox" ${enabledSkills.has(skill.id) ? 'checked' : ''}>
        <span>
          <span class="name">${esc(skill.name[lang])}</span>
          <div class="desc">${esc(skill.description[lang])}</div>
        </span>
      </label>`);
    row.querySelector('input')!.addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      if (checked) enabledSkills.add(skill.id);
      else enabledSkills.delete(skill.id);
      persist();
    });
    list.append(row);
  }

  sidebar.querySelector('[data-action="new-chat"]')!.addEventListener('click', () => {
    if (busy) return;
    entries = [];
    history = [];
    sidebarOpen = false;
    persist();
    render();
  });
  sidebar.querySelector('[data-action="open-audit"]')!.addEventListener('click', () => {
    auditOpen = true;
    sidebarOpen = false;
    render();
  });
  sidebar.querySelector('[data-action="open-settings"]')!.addEventListener('click', () => {
    settingsOpen = true;
    sidebarOpen = false;
    render();
  });
  sidebar.querySelector('[data-action="lang-en"]')!.addEventListener('click', () => {
    lang = 'en'; persist(); render();
  });
  sidebar.querySelector('[data-action="lang-ja"]')!.addEventListener('click', () => {
    lang = 'ja'; persist(); render();
  });
  return sidebar;
}

function renderMain(): HTMLElement {
  const s = t(lang);
  const main = el(`
    <main class="main">
      <header class="topbar">
        <button class="btn menu-btn" data-action="menu" aria-label="menu">☰</button>
        <button class="model-pill" data-action="open-settings" title="${esc(s.settings)}">
          <span class="dot"></span>${esc(PROVIDER_PRESETS.find((p) => p.id === settings.provider)?.label ?? settings.provider)} · ${esc(settings.model || '—')}
        </button>
        <span class="spacer"></span>
        <button class="btn" data-action="new-chat">＋ ${esc(s.newChat)}</button>
        <button class="btn" data-action="open-settings">⚙ ${esc(s.settings)}</button>
      </header>
      <div class="messages"><div class="thread"></div></div>
      <div class="composer-wrap">
        <div class="composer">
          <textarea rows="1" placeholder="${esc(s.placeholder)}" ${busy ? 'disabled' : ''}></textarea>
          ${busy
            ? `<button class="btn danger send-btn" data-action="stop">■ ${esc(s.stop)}</button>`
            : `<button class="btn primary send-btn" data-action="send">${esc(s.send)} ↑</button>`}
        </div>
        <div class="composer-hint">${esc(s.enterHint)}</div>
      </div>
    </main>`);

  main.querySelector('[data-action="menu"]')!.addEventListener('click', () => {
    sidebarOpen = !sidebarOpen;
    render();
  });
  main.querySelectorAll('[data-action="open-settings"]').forEach((b) =>
    b.addEventListener('click', () => { settingsOpen = true; render(); }));
  main.querySelector('[data-action="new-chat"]')!.addEventListener('click', () => {
    if (busy) return;
    entries = []; history = []; persist(); render();
  });

  const thread = main.querySelector('.thread')!;
  if (entries.length === 0 && !showTyping) {
    const empty = el(`
      <div class="empty">
        <img src="./icon.svg" alt="">
        <h2>${esc(s.emptyTitle)}</h2>
        <p>${esc(s.emptyBody)}</p>
        <div class="chips"></div>
      </div>`);
    const chips = empty.querySelector('.chips')!;
    const chipIcons = ['👋', '🧮', '🧠', '💭', '🔎', '📄'];
    s.chips.forEach((chip, i) => {
      const btn = el(`<button class="chip"></button>`);
      btn.textContent = `${chipIcons[i] ?? '✨'} ${chip}`;
      btn.addEventListener('click', () => void send(chip));
      chips.append(btn);
    });
    thread.append(empty);
  }

  for (const entry of entries) thread.append(renderEntry(entry));

  if (showTyping) {
    thread.append(
      el(`<div class="msg assistant"><div class="avatar">A</div><div class="body">
        <span class="typing" aria-label="${esc(s.thinking)}"><span></span><span></span><span></span></span>
      </div></div>`),
    );
  }

  const textarea = main.querySelector<HTMLTextAreaElement>('textarea')!;
  textarea.addEventListener('input', () => {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
  });
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void send(textarea.value);
    }
  });
  main.querySelector('[data-action="send"]')?.addEventListener('click', () => void send(textarea.value));
  main.querySelector('[data-action="stop"]')?.addEventListener('click', () => abort?.abort());

  return main;
}

const TOOL_LABELS: Record<string, { en: string; ja: string }> = {
  get_current_time: { en: 'Check the time', ja: '時刻を確認' },
  calculate: { en: 'Calculate', ja: '計算' },
  memory_save: { en: 'Remember', ja: '覚える' },
  memory_recall: { en: 'Recall memory', ja: '思い出す' },
  memory_delete: { en: 'Forget', ja: '忘れる' },
  fetch_url: { en: 'Fetch a page', ja: 'ページを取得' },
  wikipedia_search: { en: 'Search Wikipedia', ja: 'Wikipediaを検索' },
  download_file: { en: 'Download a file', ja: 'ファイルをダウンロード' },
  read_text_file: { en: 'Read a file', ja: 'ファイルを読む' },
  serial_status: { en: 'Check serial devices', ja: 'シリアル機器を確認' },
  serial_send: { en: 'Send to serial device', ja: 'シリアル機器へ送信' },
  clipboard_write: { en: 'Copy to clipboard', ja: 'クリップボードへコピー' },
  notify: { en: 'Show a notification', ja: '通知を表示' },
  set_reminder: { en: 'Set a reminder', ja: 'リマインダーを設定' },
};
function toolLabel(name: string): string {
  return TOOL_LABELS[name]?.[lang] ?? name;
}

function renderEntry(entry: Entry): HTMLElement {
  const s = t(lang);
  if (entry.kind === 'tool') {
    const statusLabel =
      entry.status === 'awaiting-approval' ? s.approvalNeeded
      : entry.status === 'running' ? s.running
      : entry.status === 'ok' ? s.done
      : entry.status === 'rejected' ? s.rejected
      : s.error;
    const card = el(`
      <div class="tool-card ${entry.status === 'awaiting-approval' ? 'approval' : ''} ${entry.status === 'rejected' ? 'rejected' : ''}">
        <div class="head">
          <span>🔧</span>
          <span class="tool-name">${esc(toolLabel(entry.name))}</span>
          <span class="status ${entry.status}">${esc(statusLabel)}</span>
        </div>
        ${entry.status === 'awaiting-approval' ? `<p class="approval-explain">${esc(s.approvalExplain)}</p>` : ''}
        <details ${entry.status === 'awaiting-approval' ? 'open' : ''}>
          <summary>${esc(s.details)}</summary>
          <pre>${esc(JSON.stringify(entry.args, null, 2))}</pre>
          ${entry.result ? `<pre class="result">${esc(entry.result.length > 900 ? `${entry.result.slice(0, 900)}…` : entry.result)}</pre>` : ''}
        </details>
        ${entry.status === 'awaiting-approval'
          ? `<div class="approval-actions">
               <button class="btn primary" data-action="approve">✓ ${esc(s.approve)}</button>
               <button class="btn danger" data-action="reject">✕ ${esc(s.reject)}</button>
             </div>`
          : ''}
      </div>`);
    card.querySelector('[data-action="approve"]')?.addEventListener('click', () => {
      approvalResolvers.get(entry.callId)?.(true);
    });
    card.querySelector('[data-action="reject"]')?.addEventListener('click', () => {
      approvalResolvers.get(entry.callId)?.(false);
    });
    return card;
  }

  const isUser = entry.kind === 'user';
  const node = el(`
    <div class="msg ${entry.kind}">
      <div class="avatar">${isUser ? 'You' : entry.kind === 'error' ? '!' : 'A'}</div>
      <div class="body ${streamingEntry === entry ? 'cursor' : ''}"></div>
    </div>`);
  const body = node.querySelector<HTMLElement>('.body')!;
  if (isUser) {
    body.textContent = entry.text;
    body.style.whiteSpace = 'pre-wrap';
  } else {
    body.innerHTML = renderMarkdown(entry.text);
  }
  return node;
}

function renderAudit(): HTMLElement {
  const s = t(lang);
  const drawer = el(`
    <div class="audit-drawer" role="dialog" aria-label="${esc(s.auditLog)}">
      <div class="audit-head">
        <h2>🛡 ${esc(s.auditLog)}</h2>
        <button class="btn danger" data-action="clear">${esc(s.clearAudit)}</button>
        <button class="btn" data-action="close">${esc(s.close)}</button>
      </div>
      <div class="audit-list"></div>
    </div>`);
  const list = drawer.querySelector('.audit-list')!;
  if (audit.length === 0) {
    list.append(el(`<div class="audit-empty">${esc(s.auditEmpty)}</div>`));
  }
  for (const item of [...audit].reverse()) {
    const modeLabel = item.mode === 'auto' ? s.auto : item.mode === 'approved' ? s.approved : s.rejected;
    list.append(
      el(`
      <div class="audit-item">
        <div class="row">
          <span class="tool">${esc(item.tool)}</span>
          <span class="meta ${item.status}">${esc(modeLabel)} · ${esc(item.status)}</span>
          <span class="time">${esc(new Date(item.timestamp).toLocaleTimeString())}</span>
        </div>
        <pre>${esc(item.argsSummary)}</pre>
        <pre>${esc(item.resultSummary)}</pre>
      </div>`),
    );
  }
  drawer.querySelector('[data-action="close"]')!.addEventListener('click', () => {
    auditOpen = false;
    render();
  });
  drawer.querySelector('[data-action="clear"]')!.addEventListener('click', () => {
    audit = [];
    persist();
    render();
  });
  return drawer;
}

function renderSettings(): HTMLElement {
  const s = t(lang);
  const overlay = el(`
    <div class="overlay">
      <div class="modal" role="dialog" aria-label="${esc(s.settings)}">
        <h2>⚙ ${esc(s.settings)}</h2>
        <div class="field">
          <label>${esc(s.provider)}</label>
          <select data-field="provider">
            ${(Object.keys(PROVIDER_CATEGORY_LABELS) as ProviderCategory[])
              .map((cat) => {
                const items = PROVIDER_PRESETS.filter((p) => p.category === cat);
                if (items.length === 0) return '';
                const options = items
                  .map(
                    (p) =>
                      `<option value="${p.id}" ${p.id === settings.provider ? 'selected' : ''}>${esc(p.label)}</option>`,
                  )
                  .join('');
                return `<optgroup label="${esc(PROVIDER_CATEGORY_LABELS[cat][lang])}">${options}</optgroup>`;
              })
              .join('')}
          </select>
          <div class="hint" data-role="hint"></div>
        </div>
        <div class="field">
          <label>${esc(s.apiKey)}</label>
          <input data-field="apiKey" type="password" value="${esc(settings.apiKey)}" autocomplete="off" spellcheck="false" placeholder="${esc(s.freeNoKey)}">
        </div>
        <details class="advanced">
          <summary>${esc(s.advanced)}</summary>
          <div class="field">
            <label>${esc(s.baseUrl)}</label>
            <input data-field="baseUrl" value="${esc(settings.baseUrl)}" spellcheck="false">
          </div>
          <div class="field">
            <label>${esc(s.model)}</label>
            <input data-field="model" value="${esc(settings.model)}" spellcheck="false">
          </div>
        </details>
        <div class="modal-actions">
          <button class="btn" data-action="cancel">${esc(s.close)}</button>
          <button class="btn primary" data-action="save">${esc(s.save)}</button>
        </div>
      </div>
    </div>`);

  const field = <T extends HTMLElement>(name: string) =>
    overlay.querySelector<T>(`[data-field="${name}"]`)!;
  const hint = overlay.querySelector('[data-role="hint"]')!;
  const updateHint = () => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === field<HTMLSelectElement>('provider').value);
    hint.textContent = preset ? preset.hint[lang] : '';
  };
  updateHint();

  field<HTMLSelectElement>('provider').addEventListener('change', (e) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === (e.target as HTMLSelectElement).value);
    if (preset && preset.id !== 'custom') {
      field<HTMLInputElement>('baseUrl').value = preset.baseUrl;
      field<HTMLInputElement>('model').value = preset.defaultModel;
    }
    updateHint();
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      settingsOpen = false;
      render();
    }
  });
  overlay.querySelector('[data-action="cancel"]')!.addEventListener('click', () => {
    settingsOpen = false;
    render();
  });
  overlay.querySelector('[data-action="save"]')!.addEventListener('click', () => {
    settings = {
      provider: field<HTMLSelectElement>('provider').value,
      baseUrl: field<HTMLInputElement>('baseUrl').value.trim(),
      apiKey: field<HTMLInputElement>('apiKey').value.trim(),
      model: field<HTMLInputElement>('model').value.trim(),
    };
    settingsOpen = false;
    persist();
    render();
  });
  return overlay;
}

/* ---------------- Agent wiring ---------------- */

async function send(rawText: string) {
  const text = rawText.trim();
  if (!text || busy) return;
  busy = true;
  showTyping = true;
  entries.push({ kind: 'user', text });
  history.push({ role: 'user', content: text });
  persist();
  render();

  abort = new AbortController();
  const client = new OpenAiCompatibleClient(settings);

  try {
    await runAgent({
      client,
      history,
      enabledSkills,
      ctx,
      signal: abort.signal,
      callbacks: {
        onAssistantText: (full) => {
          showTyping = false;
          if (!streamingEntry) {
            const entry: { kind: 'assistant'; text: string } = { kind: 'assistant', text: '' };
            streamingEntry = entry;
            entries.push(entry);
          }
          streamingEntry.text = full;
          render();
        },
        onToolStart: (event: ToolEvent) => {
          showTyping = false;
          streamingEntry = null;
          entries.push({
            kind: 'tool',
            callId: event.call.id,
            name: event.call.name,
            args: event.args,
            status: event.requiresApproval ? 'awaiting-approval' : 'running',
          });
          render();
        },
        requestApproval: (event: ToolEvent) =>
          new Promise<boolean>((resolve) => {
            approvalResolvers.set(event.call.id, (ok) => {
              approvalResolvers.delete(event.call.id);
              const entry = entries.find(
                (e): e is Extract<Entry, { kind: 'tool' }> =>
                  e.kind === 'tool' && e.callId === event.call.id,
              );
              if (entry) entry.status = ok ? 'running' : 'rejected';
              render();
              resolve(ok);
            });
            render();
          }),
        onToolDone: (event, outcome) => {
          const entry = entries.find(
            (e): e is Extract<Entry, { kind: 'tool' }> =>
              e.kind === 'tool' && e.callId === event.call.id,
          );
          if (entry) {
            entry.status = outcome.status;
            entry.result = outcome.result;
          }
          showTyping = true;
          persist();
          render();
        },
        onAudit: (entry) => {
          audit.push(entry);
          persist();
        },
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      entries.push({ kind: 'error', text: lang === 'ja' ? '停止したよ。' : 'Stopped.' });
    } else {
      entries.push({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  } finally {
    busy = false;
    showTyping = false;
    streamingEntry = null;
    abort = null;
    persist();
    render();
  }
}

/* ---------------- Boot ---------------- */

document.title = `${APP_NAME} — ${APP_TAGLINE}`;
render();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    /* offline support is best-effort */
  });
}
