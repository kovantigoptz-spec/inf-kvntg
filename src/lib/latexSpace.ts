// KaTeX в math-режиме игнорирует пробелы (правила LaTeX). Для школьных
// формул («НЕ (x > 5) И (x < 2)») пробелы важны — заменяем их на явный
// пробел «\ », который KaTeX выводит всегда.
export function withVisibleSpaces(latex: string): string {
  return latex.replace(/ /g, "\\ ");
}
