import type { ReactNode } from 'react';
import type { Language } from '../shared/trace';

const STRINGS = String.raw`("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|` + '`(?:[^`\\\\]|\\\\.)*`)';
const rules = (comment: string, words: string) =>
  new RegExp(`(${comment})|${STRINGS}|\\b(${words})\\b|\\b(\\d[\\d.]*)\\b|\\b([A-Za-z_$][\\w$]*)(?=\\()`, 'g');
const RULES = {
  javascript: rules('\\/\\/.*|\\/\\*.*?\\*\\/', 'async|await|break|case|catch|class|const|continue|default|do|else|false|finally|for|function|if|in|instanceof|let|new|null|of|return|switch|this|throw|true|try|typeof|undefined|var|while|yield'),
  python: rules('#.*', 'and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield'),
};
const KINDS = ['', 'com', 'str', 'key', 'num', 'fun'];

/** Colours one line of code that cannot be edited. It reads line by line, so a string over several lines stays plain. */
export function Code({ text, language = 'javascript' }: { text: string; language?: Language }) {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const m of text.matchAll(RULES[language])) {
    parts.push(text.slice(from, m.index), <span key={m.index} className={`t-${KINDS[m.findIndex((g, i) => i > 0 && g !== undefined)]}`}>{m[0]}</span>);
    from = m.index + m[0].length;
  }
  return <>{parts}{text.slice(from)}</>;
}
