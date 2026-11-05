import type { ReactNode } from "react";

/**
 * Лёгкая подсветка синтаксиса Python (без внешних зависимостей).
 * Возвращает React-узлы с CSS-классами tok-* (цвета заданы в index.css,
 * палитра GitHub Dark — блоки кода на доске тёмные).
 */

const KEYWORDS = new Set([
  "def", "class", "return", "if", "elif", "else", "for", "while", "in",
  "not", "and", "or", "import", "from", "as", "try", "except", "finally",
  "with", "lambda", "pass", "break", "continue", "raise", "yield",
  "global", "nonlocal", "assert", "del", "is",
]);

const BUILTINS = new Set([
  "print", "input", "int", "str", "float", "bool", "list", "dict", "set",
  "tuple", "len", "range", "enumerate", "zip", "min", "max", "sum",
  "sorted", "map", "filter", "open", "abs", "round", "type", "isinstance",
  "None", "True", "False",
]);

// Порядок альтернатив важен: строки/комментарии идут раньше идентификаторов,
// поэтому слова внутри строк не подсвечиваются как ключевые
const TOKEN_RE =
  /("""[\s\S]*?"""|'''[\s\S]*?''')|(#[^\n]*)|([fFrRbBuU]{0,2}"(?:[^"\\\n]|\\.)*"|[fFrRbBuU]{0,2}'(?:[^'\\\n]|\\.)*')|(@[\w.]+)|([A-Za-z_]\w*)|(\d+(?:\.\d+)?)/g;

export function highlightPython(code: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let expectName = false; // предыдущее слово — def/class → это имя функции/класса
  let key = 0;

  const push = (text: string, cls?: string) => {
    if (!text) return;
    if (cls) nodes.push(<span key={key++} className={cls}>{text}</span>);
    else nodes.push(text);
  };

  for (const m of code.matchAll(TOKEN_RE)) {
    const idx = m.index;
    push(code.slice(last, idx));
    last = idx + m[0].length;

    const [, triple, comment, str, deco, ident, num] = m;
    if (triple || str) {
      push(m[0], "tok-s");
      expectName = false;
    } else if (comment) {
      push(m[0], "tok-c");
      expectName = false;
    } else if (deco) {
      push(m[0], "tok-d");
      expectName = false;
    } else if (ident) {
      if (KEYWORDS.has(ident)) {
        push(ident, "tok-k");
        expectName = ident === "def" || ident === "class";
      } else if (expectName) {
        push(ident, "tok-f");
        expectName = false;
      } else if (BUILTINS.has(ident)) {
        push(ident, "tok-b");
      } else {
        push(ident);
      }
    } else if (num) {
      push(num, "tok-n");
      expectName = false;
    }
  }
  push(code.slice(last));
  return nodes;
}
