import { clearScreenDown, cursorTo, emitKeypressEvents, moveCursor } from 'node:readline';
import type { Key } from 'node:readline';
import { createInterface } from 'node:readline/promises';
import { stripVTControlCharacters, styleText } from 'node:util';

export type Ask = (question: string) => Promise<string>;
type Choice = { readonly value: string; readonly label: string };

function interactive(ask: Ask): boolean {
  if (!process.stdin.isTTY) return false;
  return ask === terminal && rich();
}

function fit(text: string, width: number): string {
  const clean = stripVTControlCharacters(text).replace(/[\r\n\t]/g, ' ');
  let used = 0;
  let end = 0;
  for (const char of clean) {
    // Count non-Latin characters conservatively so the redraw never wraps a line.
    const cells = char.charCodeAt(0) > 255 ? 2 : 1;
    if (used + cells >= width) return `${clean.slice(0, end)}…`;
    used += cells;
    end += char.length;
  }
  return clean;
}

function erase(lines: number): void {
  moveCursor(process.stdout, 0, -lines);
  cursorTo(process.stdout, 0);
  clearScreenDown(process.stdout);
}

function draw(message: string, choices: readonly Choice[], selected: number): number {
  const width = Math.max(8, process.stdout.columns || 80);
  const size = Math.max(1, Math.min(7, (process.stdout.rows || 24) - 4));
  const from = Math.max(0, selected - size + 1);
  const options = choices.slice(from, from + size).map(({ label }, index) => {
    const text = fit(label, width - 4);
    return index + from === selected
      ? `  ${paint('cyan', '›')} ${text}`
      : `    ${paint('dim', text)}`;
  });
  const help =
    choices.length > size
      ? `${selected + 1}/${choices.length} · ↑ ↓ move · Enter select`
      : '↑ ↓ move · Enter select';
  process.stdout.write(
    `${paint('bold', fit(message, width))}\n${options.join('\n')}\n${paint('dim', fit(help, width))}\n`,
  );
  return options.length + 2;
}

function isCancel(key: Key): boolean {
  return key.name === 'escape' || (key.ctrl === true && (key.name === 'c' || key.name === 'd'));
}

function menu(message: string, options: readonly Choice[]): Promise<string> {
  const { stdin, stdout } = process;
  const { isRaw, readableFlowing } = stdin;
  return new Promise((resolve, reject) => {
    let active = 0;
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    let height = draw(message, options, active);
    const finish = (choice: Choice | undefined) => {
      stdin.off('keypress', press);
      stdin.setRawMode(isRaw);
      if (!readableFlowing) stdin.pause();
      erase(height);
      if (!choice) {
        reject(new Error('Prompt cancelled.'));
        return;
      }
      stdout.write(`${paint('cyan', '›')} ${fit(choice.label, (stdout.columns || 80) - 2)}\n`);
      resolve(choice.value);
    };
    const press = (_text: string, key: Key | undefined) => {
      if (!key) return;
      if (isCancel(key)) return finish(undefined);
      if (key.name === 'return' || key.name === 'enter') return finish(options[active]);
      const step = key.name === 'up' ? -1 : key.name === 'down' ? 1 : 0;
      if (!step) return;
      active = (active + step + options.length) % options.length;
      erase(height);
      height = draw(message, options, active);
    };
    stdin.on('keypress', press);
    stdin.resume();
  });
}

/** Reuses the terminal selector; preserves explicit input for injected prompts and plain output. */
export async function select(
  ask: Ask,
  question: string,
  choices: readonly Choice[],
  skip: string,
): Promise<string> {
  if (interactive(ask)) return menu(question, [{ value: '', label: skip }, ...choices]);
  const rows = choices.map(({ value, label }) => `  [${value}] ${label}`);
  return (await ask(`${question}\n${rows.join('\n')}\n  [Enter] ${skip}\nChoice: `)).trim();
}

/** Rich presentation belongs only on an interactive terminal. */
export function rich(): boolean {
  if (!process.stdout.isTTY || !process.stderr.isTTY) return false;
  return process.env.NO_COLOR === undefined && process.env.TERM !== 'dumb';
}

export function paint(style: Parameters<typeof styleText>[0], text: string): string {
  return rich() ? styleText(style, text, { validateStream: false }) : text;
}

/** Asks on the terminal; refuses when there is none, so a script never hangs on a question. */
export async function terminal(question: string): Promise<string> {
  if (!process.stdin.isTTY)
    throw new Error('tinfra add has a question to ask: run it in a terminal or pass --yes');
  const lines = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await lines.question(question);
  } finally {
    lines.close();
  }
}

/** A yes/no question; an empty answer is the default. */
export async function confirm(
  ask: Ask,
  question: string,
  fallback: boolean,
  labels?: readonly [yes: string, no: string],
): Promise<boolean> {
  if (interactive(ask)) {
    const [yes, no] = labels ?? ['Yes', 'No'];
    const accept = { value: 'y', label: yes };
    const decline = { value: 'n', label: no };
    return (await menu(question, fallback ? [accept, decline] : [decline, accept])) === 'y';
  }
  const text =
    labels === undefined
      ? question
      : `${question}\n  Yes — ${labels[0]}\n  No  — ${labels[1]}\nChoice:`;
  const answer = (await ask(`${text} ${fallback ? '[Y/n]' : '[y/N]'} `)).trim().toLowerCase();
  return answer === '' ? fallback : answer.startsWith('y');
}
