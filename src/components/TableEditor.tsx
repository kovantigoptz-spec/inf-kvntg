import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Minus } from "lucide-react";

// Вставка из буфера (Excel, таблицы, текст): значения распределяются по ячейкам.
// Строки — по переносам, столбцы — по табуляции или повторным пробелам.
export function parsePastedTable(text: string): string[][] | null {
  const lines = text
    .replace(/\r/g, "")
    .split("\n")
    .map((r) => r.trim())
    .filter((r) => r !== "");
  if (!lines.length) return null;
  let grid: string[][];
  if (lines.some((r) => r.includes("\t"))) {
    // Excel / Google Sheets / Word — колонки через табуляцию
    grid = lines.map((r) => r.split("\t").map((c) => c.trim()));
  } else {
    // Текст с выравниванием пробелами — колонки через 2+ пробела
    grid = lines.map((r) => r.split(/ {2,}/).map((c) => c.trim()));
    if (grid.every((r) => r.length === 1)) {
      // Во всех строках ровно одинаковое число одиночных пробелов —
      // тоже таблица: «1 2 3» / «4 5 6»
      const single = lines.map((r) => r.split(" ").map((c) => c.trim()).filter((c) => c !== ""));
      const width = single[0].length;
      if (width > 1 && single.every((r) => r.length === width)) grid = single;
    }
  }
  return grid.every((r) => r.length > 0) ? grid : null;
}

function tablePasteHandler(
  value: TableData,
  onChange: (v: TableData) => void,
  r0: number,
  c0: number,
) {
  return (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text/plain");
    if (!text || !text.includes("\t") && !text.includes("\n") && !/ {2,}/.test(text)) return;
    const parsed = parsePastedTable(text);
    if (!parsed) return;
    e.preventDefault();
    const needRows = r0 + parsed.length;
    const needCols = c0 + Math.max(...parsed.map((r) => r.length));
    const rows = Math.max(value.rows, Math.min(needRows, 50));
    const cols = Math.max(value.cols, Math.min(needCols, 20));
    const cells = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => {
        if (r < value.rows && c < value.cols) return value.cells[r][c];
        return "";
      }),
    );
    parsed.forEach((row, dr) => row.forEach((cell, dc) => {
      if (r0 + dr < 50 && c0 + dc < 20) cells[r0 + dr][c0 + dc] = cell;
    }));
    onChange({ rows, cols, cells });
  };
}


export type TableData = { rows: number; cols: number; cells: string[][] };

export function emptyTable(rows: number, cols: number): TableData {
  return { rows, cols, cells: Array.from({ length: rows }, () => Array(cols).fill("")) };
}

// Редактор правильного ответа-таблицы (администратор):
// можно менять размеры и содержимое ячеек.
export function TableEditor({
  value,
  onChange,
  disabled,
}: {
  value: TableData;
  onChange: (v: TableData) => void;
  disabled?: boolean;
}) {
  const setCell = (r: number, c: number, v: string) => {
    const cells = value.cells.map((row, ri) => (ri === r ? row.map((x, ci) => (ci === c ? v : x)) : row));
    onChange({ ...value, cells });
  };
  const addRow = () =>
    onChange({ rows: value.rows + 1, cols: value.cols, cells: [...value.cells, Array(value.cols).fill("")] });
  const removeRow = () => {
    if (value.rows <= 1) return;
    onChange({ rows: value.rows - 1, cols: value.cols, cells: value.cells.slice(0, -1) });
  };
  const addCol = () =>
    onChange({
      rows: value.rows,
      cols: value.cols + 1,
      cells: value.cells.map((r) => [...r, ""]),
    });
  const removeCol = () => {
    if (value.cols <= 1) return;
    onChange({
      rows: value.rows,
      cols: value.cols - 1,
      cells: value.cells.map((r) => r.slice(0, -1)),
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={addRow} disabled={disabled}>
          <Plus className="h-4 w-4 mr-1" aria-hidden /> Строка
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={removeRow} disabled={disabled || value.rows <= 1}>
          <Minus className="h-4 w-4 mr-1" aria-hidden /> Строка
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={addCol} disabled={disabled}>
          <Plus className="h-4 w-4 mr-1" aria-hidden /> Столбец
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={removeCol} disabled={disabled || value.cols <= 1}>
          <Minus className="h-4 w-4 mr-1" aria-hidden /> Столбец
        </Button>
        <span className="text-sm text-muted-foreground self-center">
          {value.rows} × {value.cols}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="border-collapse">
          <tbody>
            {value.cells.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c} className="p-0.5">
                    <Input
                      value={cell}
                      onChange={(e) => setCell(r, c, e.target.value)}
                      onPaste={tablePasteHandler(value, onChange, r, c)}
                      className="h-9 w-32"
                      aria-label={`Ячейка ${r + 1}, ${c + 1}`}
                      disabled={disabled}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Поле ввода ответа-таблицы для ученика: фиксированные размеры, редактируются только ячейки.
export function StudentTableInput({
  rows,
  cols,
  value,
  onChange,
  answerState,
}: {
  rows: number;
  cols: number;
  value: string[][];
  onChange: (cells: string[][]) => void;
  /** Подсветка после проверки ответа (зелёная/красная рамка ячеек) */
  answerState?: "correct" | "wrong";
}) {
  const setCell = (r: number, c: number, v: string) => {
    onChange(value.map((row, ri) => (ri === r ? row.map((x, ci) => (ci === c ? v : x)) : row)));
  };
  return (
    <div className="overflow-x-auto">
      <table className="border-collapse">
        <tbody>
          {Array.from({ length: rows }).map((_, r) => (
            <tr key={r}>
              {Array.from({ length: cols }).map((_, c) => (
                <td key={c} className="p-0.5">
                  <Input
                    value={value[r]?.[c] ?? ""}
                    onChange={(e) => setCell(r, c, e.target.value)}
                    onPaste={(e) => {
                      const text = e.clipboardData.getData("text/plain");
                      if (!text || (!text.includes("\t") && !text.includes("\n") && !/ {2,}/.test(text))) return;
                      const parsed = parsePastedTable(text);
                      if (!parsed) return;
                      e.preventDefault();
                      const next = value.map((row) => [...row]);
                      parsed.forEach((row, dr) => row.forEach((cell, dc) => {
                        if (r + dr < next.length && c + dc < next[0].length) next[r + dr][c + dc] = cell;
                      }));
                      onChange(next);
                    }}
                    className="h-9 w-28"
                    data-answer={answerState}
                    aria-label={`Ячейка ${r + 1}, ${c + 1}`}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
