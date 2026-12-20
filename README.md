# TabSpirit

**The personal AI agent that lives in your browser tab.**

### ▶ [Try it live — demo mode, no API key needed](https://shunichi19990314-oss.github.io/tabspirit/)

![TabSpirit approval card](docs/screenshot.png)

No install. No server. No account. Open a tab, and you have an agent that can
calculate, remember, search, read files, set reminders, and even talk to
serial / Bluetooth RFCOMM devices — while every side effect waits for your
explicit approval.

> Self-hosted agents like OpenClaw proved people want an assistant that
> *acts*, not just chats. But they ask you to run a gateway on your machine
> and hand it your accounts. TabSpirit takes the opposite bet: the browser
> already is a sandboxed runtime with files, clipboard, notifications, USB,
> HID, Bluetooth and Serial APIs. The agent should live there.

## Why browser-native?

- **Zero install** — a link is the whole onboarding. Works on ChromeOS,
  locked-down work laptops, and anywhere a browser runs.
- **Your keys stay yours** — bring your own API key (Gemini's free tier
  works). Keys, memory, and conversations are stored only in your browser's
  `localStorage`. There is no backend to leak them.
- **Approval-first safety** — read-only tools run directly; anything with a
  side effect (downloading a file, writing the clipboard, sending bytes to a
  device, deleting a memory) shows an approval card with the exact arguments
  first. Every execution lands in an audit log.
- **Real device access** — via Web Serial, the agent can talk to
  microcontrollers and Bluetooth Classic (SPP/RFCOMM) devices such as earbuds
  and printers, straight from the tab.
- **Installable PWA** — add it to your home screen; the app shell works
  offline.

## Quick start

### Demo mode (no API key)

```bash
npm install
npm run dev
```

Open the printed URL. Demo mode is on by default: a scripted model drives the
*real* agent loop, tools, and approval cards, so you can try everything —
calculations, memory notes, Wikipedia search, file creation with approval,
reminders, and a multi-step showcase — before adding a key.

### Bring your own key

Open **Settings**, turn off demo mode, and pick a provider:

36 provider presets, grouped in the settings picker:

| Group | Providers |
|---|---|
| Major labs | Google Gemini (free tier), OpenAI, Anthropic Claude, xAI Grok, Mistral, DeepSeek, Perplexity |
| Fast inference | Groq, Cerebras, SambaNova, Fireworks, Together, NVIDIA NIM, Hyperbolic |
| Aggregators | OpenRouter (incl. `:free` models), Hugging Face, GitHub Models, SiliconFlow, Novita, Venice, Chutes |
| Chinese labs | Moonshot Kimi, Zhipu GLM, Alibaba Qwen, MiniMax, StepFun, 01.AI Yi |
| Free / no key | Pollinations |
| Local / self-hosted | Ollama, LM Studio, llama.cpp, Jan, vLLM, LiteLLM Proxy |
| Custom | Any OpenAI-compatible endpoint with tool calling + streaming |

Model names are editable per provider, so new models work without an update.
Note: a provider must allow browser (CORS) calls and support tool calling for
the full agent loop; a few presets (Perplexity, Pollinations) may be chat-only.

## Features

- Streaming chat with safe markdown rendering (code blocks, lists, links;
  raw HTML is always escaped)
- Multi-step tool calling with a step guard, stop button, and tool errors
  fed back to the model
- Tool-call cards showing name, arguments, and result inline
- **Skills system** — toggle skill packs on/off; each contributes tools plus
  system-prompt guidance:
  - **Core** — current time, safe calculator (expression parser, no `eval`),
    persistent memory notes
  - **Web** — URL fetch with text extraction (CORS permitting), Wikipedia
    search
  - **Files** — read a text file you pick; download generated files
    (approval)
  - **Device** — Web Serial status and send (approval), for serial and
    Bluetooth RFCOMM hardware
  - **System** — clipboard write, notifications, reminders (approval)
- Approval cards + persistent **audit log** of every tool execution
- Conversation, settings, memory, and audit history persist locally
- English / 日本語 UI
- PWA manifest + service worker (offline app shell)

## Security model

TabSpirit is designed so that a compromised or hallucinating model can do
very little damage:

1. **No server, no accounts.** Nothing to breach; your data never leaves the
   browser except the model API calls you configure.
2. **Approval gate.** Side-effect tools cannot run without you clicking
   Approve on a card that shows the exact arguments. Rejections are reported
   back to the model.
3. **Audit log.** Every tool execution is recorded with timestamp, arguments,
   approval mode, and result.
4. **Sandboxed tools.** The calculator is a hand-written parser (no `eval`).
   Markdown rendering escapes all HTML. Fetches are limited to http(s).
5. **Keys in `localStorage`.** Convenient, and standard for BYOK web apps —
   but treat the tab like any logged-in session: don't use it on shared
   machines, and prefer scoped/free-tier keys.

## Architecture

Vanilla TypeScript + Vite, zero runtime dependencies (~17 KB gzipped).

```
src/
  config.ts     Product name/tagline (single place to rename)
  agent.ts      Agent loop: model -> approval gate -> tools -> model
  providers.ts  OpenAI-compatible streaming client (SSE, tool-call deltas)
  mock.ts       Scripted demo model (same interface as real providers)
  skills.ts     Skill registry + built-in skills/tools
  calculator.ts Safe arithmetic parser
  markdown.ts   Safe markdown-ish renderer
  storage.ts    localStorage wrapper + memory notes
  i18n.ts       EN/JA UI strings
  main.ts       UI (chat, tool/approval cards, settings, audit drawer)
tests/          Vitest unit tests (calculator, registry/approvals,
                mock tool-loop, SSE/message conversion, markdown safety)
```

```bash
npm test          # unit tests
npm run typecheck # TypeScript
npm run build     # production build to dist/
npm run preview   # serve the build
```

## Roadmap

- **WebGPU local models** — run a small model fully offline in the tab
  (WebLLM / Transformers.js), no key at all
- **More device skills** — WebUSB, WebHID, Web Bluetooth (BLE), sensors
- **Raspberry Pi companion gateway** — an optional always-on bridge so the
  agent can answer in Chatwork / LINE / Discord and run scheduled jobs while
  your tab is closed, with the same approval-first rules
- **Skill plugins** — load third-party skills from a URL, sandboxed, with
  per-skill permission prompts
- Voice input/output, image understanding, and file attachments

## 日本語サマリー

TabSpiritは、ブラウザのタブの中だけで動くパーソナルAIエージェントです。
インストールもサーバーもアカウントも不要。APIキーは自分のものを持ち込み
（Geminiの無料枠でもOK）、キーもメモリも会話もブラウザの外に出ません。

計算・時刻・メモリ・Wikipedia検索・ファイル読み書き・クリップボード・
通知・リマインダー、そしてWeb Serial経由でシリアル／Bluetooth RFCOMM
機器（イヤホンやマイコン）との通信まで、タブから直接実行できます。
ただし副作用のある操作は必ず承認カードで確認してから実行し、すべての
ツール実行は監査ログに残ります。デモモードならAPIキーなしで、承認の
流れまで含めて全機能を試せます。

## License

MIT © 2026 Yuichiro Okano
