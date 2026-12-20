import { APP_NAME } from './config';
import type { ChatMessage, ModelClient, ModelRequest, ModelResponse, ToolCall } from './types';

/**
 * Scripted demo model. It implements the exact same interface as a real
 * provider and drives the real agent loop / tools / approval cards, so the
 * demo works with no API key while exercising production code paths.
 */

export type MockDecision =
  | { type: 'text'; text: string }
  | { type: 'tools'; calls: ToolCall[] };

let counter = 0;
function call(name: string, args: Record<string, unknown>): ToolCall {
  return { id: `demo-${++counter}`, name, arguments: JSON.stringify(args) };
}

interface Turn {
  userText: string;
  toolResults: { name: string; content: string }[];
}

function currentTurn(messages: ChatMessage[]): Turn {
  let userText = '';
  let start = 0;
  messages.forEach((m, i) => {
    if (m.role === 'user') {
      userText = m.content;
      start = i;
    }
  });
  const toolResults = messages
    .slice(start + 1)
    .filter((m): m is Extract<ChatMessage, { role: 'tool' }> => m.role === 'tool')
    .map((m) => ({ name: m.name, content: m.content }));
  return { userText, toolResults };
}

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text) as unknown;
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isJa = (text: string) => /[぀-ヿ一-鿿]/.test(text);

export function decideMock(messages: ChatMessage[]): MockDecision {
  const { userText, toolResults } = currentTurn(messages);
  const text = userText.trim();
  const lower = text.toLowerCase();
  const ja = isJa(text);
  const done = new Set(toolResults.map((r) => r.name));
  const resultOf = (name: string) => toolResults.find((r) => r.name === name)?.content ?? '';

  /* ---- After tool results: compose the final answer ---- */
  if (toolResults.length > 0) {
    // Multi-step showcase: time -> memory -> file (approval) -> wrap up.
    if (/multi|showcase|一通り|まとめてやって/.test(lower) || /multi|showcase/.test(text)) {
      if (!done.has('current_time')) return { type: 'tools', calls: [call('current_time', {})] };
      if (!done.has('memory_list')) return { type: 'tools', calls: [call('memory_list', {})] };
      if (!done.has('download_file')) {
        const time = parseJson(resultOf('current_time'));
        const mem = parseJson(resultOf('memory_list'));
        return {
          type: 'tools',
          calls: [
            call('download_file', {
              filename: 'tabspirit-summary.txt',
              content:
                `${APP_NAME} demo summary\n` +
                `Generated: ${String(time?.local ?? '')}\n` +
                `Saved memory notes: ${String(mem?.count ?? 0)}\n`,
            }),
          ],
        };
      }
      const rejected = resultOf('download_file').includes('rejected');
      return {
        type: 'text',
        text: ja
          ? `一通りの流れが終わったよ。時刻確認 → メモリ確認 → ファイル作成${rejected ? '（ファイルは却下されたので作ってない）' : '（承認ありがとう、ダウンロードした）'}。副作用のある操作は必ず承認カードを通るのが${APP_NAME}の売りだよ。`
          : `That was the full loop: check the time → read memory → create a file${rejected ? ' (you rejected it, so nothing was written)' : ' (thanks for approving — downloaded)'}. Side effects always pass through an approval card; that's the point of ${APP_NAME}.`,
      };
    }

    const parts: string[] = [];
    for (const r of toolResults) {
      const json = parseJson(r.content);
      if (r.content.includes('"rejected":true') || r.content.includes('"rejected": true')) {
        parts.push(
          ja
            ? `「${r.name}」は却下されたので実行してないよ。`
            : `You rejected **${r.name}**, so I didn't run it.`,
        );
        continue;
      }
      switch (r.name) {
        case 'current_time':
          parts.push(
            ja
              ? `今は **${String(json?.local ?? '')}**（${String(json?.timezone ?? '')}）だよ。`
              : `It's **${String(json?.local ?? '')}** (${String(json?.timezone ?? '')}).`,
          );
          break;
        case 'calculator':
          parts.push(
            ja
              ? `\`${String(json?.expression ?? '')}\` = **${String(json?.result ?? '')}**`
              : `\`${String(json?.expression ?? '')}\` = **${String(json?.result ?? '')}**`,
          );
          break;
        case 'memory_save':
          parts.push(
            ja
              ? `覚えたよ：「${String(json?.text ?? '')}」。このブラウザの中だけに保存されてる。`
              : `Saved to memory: “${String(json?.text ?? '')}”. It lives only in this browser.`,
          );
          break;
        case 'memory_list': {
          const notes = (json?.notes as { text: string }[] | undefined) ?? [];
          parts.push(
            notes.length === 0
              ? ja
                ? 'まだ何も覚えてないよ。「覚えて：〜」って言ってみて。'
                : 'I don\'t remember anything yet. Try “Remember: …”.'
              : (ja ? '覚えてるのはこれだよ：\n' : "Here's what I remember:\n") +
                  notes.map((n) => `- ${n.text}`).join('\n'),
          );
          break;
        }
        case 'memory_delete':
          parts.push(ja ? 'メモを削除したよ。' : 'Note deleted.');
          break;
        case 'wikipedia_search':
          parts.push(
            json?.found
              ? `**${String(json.title)}**\n\n${String(json.extract)}\n\n[${ja ? 'Wikipediaで読む' : 'Read on Wikipedia'}](${String(json.url)})`
              : ja
                ? 'Wikipediaで見つからなかった。'
                : 'Nothing found on Wikipedia for that.',
          );
          break;
        case 'download_file':
          parts.push(
            ja
              ? `ファイル **${String(json?.downloaded ?? '')}** をダウンロードしたよ。`
              : `Downloaded **${String(json?.downloaded ?? '')}**.`,
          );
          break;
        case 'clipboard_write':
          parts.push(ja ? 'クリップボードにコピーしたよ。' : 'Copied to your clipboard.');
          break;
        case 'set_reminder':
          parts.push(
            ja
              ? `リマインダーをセットしたよ（このタブを開いてる間だけ有効）。`
              : 'Reminder set — it fires while this tab stays open.',
          );
          break;
        case 'serial_status':
          parts.push(
            json?.supported
              ? ja
                ? `Web Serialは使えるよ。許可済みポート: ${(json.grantedPorts as unknown[]).length}件。`
                : `Web Serial is available. Granted ports: ${(json.grantedPorts as unknown[]).length}.`
              : ja
                ? 'このブラウザではWeb Serialが使えない。Chrome/Edgeのデスクトップ版で開いてね。'
                : 'Web Serial is not available in this browser — try desktop Chrome/Edge.',
          );
          break;
        case 'fetch_url':
          parts.push(ja ? `取得した内容だよ：\n\n${r.content.slice(0, 1200)}` : `Fetched content:\n\n${r.content.slice(0, 1200)}`);
          break;
        default:
          parts.push(r.content.slice(0, 800));
      }
    }
    return { type: 'text', text: parts.join('\n\n') };
  }

  /* ---- First step: route the request to tools ---- */

  if (/multi|showcase|一通り|まとめてやって/.test(lower) || /一通り/.test(text)) {
    return { type: 'tools', calls: [call('current_time', {})] };
  }

  const rememberMatch =
    text.match(/^(?:remember|save|note)[:：]?\s+(.+)$/i) ??
    text.match(/^覚えて[:：]?\s*(.+)$/) ??
    text.match(/^(.+?)を覚えて[。．]?$/);
  if (rememberMatch) {
    return { type: 'tools', calls: [call('memory_save', { text: rememberMatch[1].trim() })] };
  }
  if (/what do you remember|recall|memory|覚えてる|メモ.*(見せ|一覧)/.test(lower) || /覚えてる/.test(text)) {
    return { type: 'tools', calls: [call('memory_list', {})] };
  }

  const wantsTime = /what time|current time|time is it|何時|今の時刻|今日の日付/.test(lower) || /何時|時刻/.test(text);
  const exprMatch = text.match(/(-?[\d][\d\s+\-*/%^().×÷]*[\d)])/);
  const wantsCalc =
    /calculate|compute|計算/.test(lower) || /計算/.test(text) || (exprMatch !== null && /[+\-*/%^×÷]/.test(exprMatch[1]));

  if (wantsTime && wantsCalc && exprMatch) {
    return {
      type: 'tools',
      calls: [
        call('current_time', {}),
        call('calculator', { expression: exprMatch[1].trim() }),
      ],
    };
  }
  if (wantsTime) return { type: 'tools', calls: [call('current_time', {})] };
  if (wantsCalc && exprMatch) {
    return { type: 'tools', calls: [call('calculator', { expression: exprMatch[1].trim() })] };
  }

  const wikiMatch =
    text.match(/wikipedia(?:で|について)?\s*(.+?)(?:を調べて|について教えて)?$/i) ??
    text.match(/(?:search|look up)\s+(.+?)(?:\s+on wikipedia)?$/i) ??
    text.match(/^(.+?)を調べて[。．]?$/);
  if (/wikipedia|調べて/.test(lower) || /調べて/.test(text)) {
    const query = (wikiMatch?.[1] ?? text).replace(/^(search|look up)\s+/i, '').trim();
    return {
      type: 'tools',
      calls: [call('wikipedia_search', { query, lang: ja ? 'ja' : 'en' })],
    };
  }

  if (/download|create a file|summary file|ファイル.*(作|ダウンロード)|ダウンロード/.test(lower) || /ファイル/.test(text)) {
    return {
      type: 'tools',
      calls: [
        call('download_file', {
          filename: 'tabspirit-note.txt',
          content: `Hello from ${APP_NAME}!\n\nThis file was created by an agent living in a browser tab,\nafter you approved the action.\n`,
        }),
      ],
    };
  }

  const copyMatch = text.match(/copy[:：]?\s+(.+)$/i) ?? text.match(/^(.+?)をコピー/);
  if (copyMatch || /clipboard|クリップボード/.test(lower)) {
    return {
      type: 'tools',
      calls: [call('clipboard_write', { text: copyMatch?.[1]?.trim() ?? `${APP_NAME} was here.` })],
    };
  }

  const remindMatch =
    text.match(/remind me in\s+(\d+(?:\.\d+)?)\s*(second|minute|min|hour)/i) ??
    text.match(/(\d+(?:\.\d+)?)\s*(秒|分|時間)後.*(?:リマインド|知らせ|思い出)/);
  if (remindMatch || /remind|リマインダー|リマインド/.test(lower) || /リマインド/.test(text)) {
    let minutes = 1;
    if (remindMatch) {
      const amount = Number(remindMatch[1]);
      const unit = remindMatch[2];
      minutes = unit.startsWith('second') || unit === '秒' ? amount / 60
        : unit.startsWith('hour') || unit === '時間' ? amount * 60
        : amount;
    }
    return {
      type: 'tools',
      calls: [call('set_reminder', { message: ja ? 'ストレッチの時間だよ' : 'Time to stretch!', delayMinutes: minutes })],
    };
  }

  if (/serial|シリアル|bluetooth|イヤホン|device/.test(lower) || /シリアル|イヤホン/.test(text)) {
    return { type: 'tools', calls: [call('serial_status', {})] };
  }

  const urlMatch = text.match(/https?:\/\/[^\s]+/);
  if (urlMatch) return { type: 'tools', calls: [call('fetch_url', { url: urlMatch[0] })] };

  if (/^(hi|hello|hey|こんにちは|やあ|おはよう)/.test(lower) || /こんにちは/.test(text)) {
    return {
      type: 'text',
      text: ja
        ? `やあ、${APP_NAME}だよ。インストールなしで、このタブの中に住んでるエージェント。今は**デモモード**（APIキー不要の台本モデル）だけど、ツール実行も承認カードも本物だよ。\n\n試してみて：\n- 「今何時？ 128 × 46 + 7 は？」\n- 「覚えて：熱いバトルアニメが好き」\n- 「Web Serial APIを調べて」\n- 「一通りやってみせて」`
        : `Hi, I'm ${APP_NAME} — an agent that lives in this tab, no install. You're in **demo mode** (a scripted model, no API key), but the tool loop and approval cards are the real thing.\n\nTry:\n- “What time is it, and what's 128 × 46 + 7?”\n- “Remember: I like hot-battle anime”\n- “Search Wikipedia for Web Serial API”\n- “Run the multi-step showcase”`,
    };
  }

  return {
    type: 'text',
    text: ja
      ? `デモモードの台本モデルだから、その質問には答えられないんだ。でもツールは本物だよ。計算・時刻・メモリ・Wikipedia検索・ファイル作成（承認制）・リマインダーを試してみて。\n\n本物のモデルを使うには、設定からGemini（無料枠あり）などのAPIキーを入れてね。キーはこのブラウザの中だけに保存される。`
      : `I'm the scripted demo model, so I can't answer that — but my tools are real. Try a calculation, the time, memory notes, a Wikipedia search, creating a file (approval required), or a reminder.\n\nFor a real model, add an API key in Settings (Gemini has a free tier). Your key never leaves this browser.`,
  };
}

export class MockModelClient implements ModelClient {
  readonly label = 'Demo model';

  async streamChat(req: ModelRequest): Promise<ModelResponse> {
    const decision = decideMock(req.messages);
    if (decision.type === 'tools') {
      // Brief "thinking" pause so tool cards feel natural.
      await sleep(350, req.signal);
      return { content: '', toolCalls: decision.calls };
    }
    // Stream the scripted text in small chunks.
    const chunks = decision.text.match(/[\s\S]{1,14}/g) ?? [];
    for (const chunk of chunks) {
      if (req.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      req.onText(chunk);
      await sleep(18, req.signal);
    }
    return { content: decision.text, toolCalls: [] };
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}
