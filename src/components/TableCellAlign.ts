import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";

// Выравнивание содержимого ячеек по горизонтали и вертикали.
// Каждый атрибут рендерится в style; TipTap объединяет оба style через mergeAttributes.
// Санитизатор пропускает только text-align/vertical-align, поэтому выравнивание
// сохраняется при показе задания.
const textAlignAttr = {
  default: null as string | null,
  parseHTML: (el: HTMLElement) => el.style.textAlign || null,
  renderHTML: (attrs: Record<string, string | null>) =>
    attrs.textAlign ? { style: `text-align: ${attrs.textAlign}` } : {},
};

const verticalAlignAttr = {
  default: null as string | null,
  parseHTML: (el: HTMLElement) => el.style.verticalAlign || null,
  renderHTML: (attrs: Record<string, string | null>) =>
    attrs.verticalAlign ? { style: `vertical-align: ${attrs.verticalAlign}` } : {},
};

// Вертикальный текст: writing-mode: vertical-rl. При вертикальном письме
// text-align управляет вертикальной позицией, а vertical-align — горизонтальной,
// поэтому в тулбаре оси выравнивания для повёрнутых ячеек меняются местами.
const writingModeAttr = {
  default: null as string | null,
  parseHTML: (el: HTMLElement) => el.style.writingMode || null,
  renderHTML: (attrs: Record<string, string | null>) =>
    attrs.writingMode ? { style: `writing-mode: ${attrs.writingMode}` } : {},
};

export const CustomTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      textAlign: textAlignAttr,
      verticalAlign: verticalAlignAttr,
      writingMode: writingModeAttr,
    };
  },
});

export const CustomTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      textAlign: textAlignAttr,
      verticalAlign: verticalAlignAttr,
      writingMode: writingModeAttr,
    };
  },
});
