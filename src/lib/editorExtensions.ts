import { Extension } from "@tiptap/core";

// Увеличить/уменьшить отступ абзаца или заголовка (как кнопки ↑/↓ отступа
// в LibreOffice Writer). Уровень хранится в атрибуте indent узла и
// рендерится как margin-left по 40px на уровень; в .docx конвертируется
// в абзацный отступ.
declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    indentBlock: {
      indentBlock: () => ReturnType;
      outdentBlock: () => ReturnType;
    };
  }
}

const INDENT_STEP_PX = 40;
const MAX_INDENT = 8;

function parseIndent(el: HTMLElement): number {
  const ml = el.style.marginLeft;
  if (!ml) return 0;
  const px = parseFloat(ml);
  return Number.isFinite(px) && px > 0 ? Math.min(MAX_INDENT, Math.round(px / INDENT_STEP_PX)) : 0;
}

function applyIndent(delta: number) {
  return ({ state, dispatch }: { state: import("@tiptap/pm/state").EditorState; dispatch?: (tr: import("@tiptap/pm/state").Transaction) => void }) => {
    const { from, to } = state.selection;
    let changed = false;
    const tr = state.tr;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type.name === "paragraph" || node.type.name === "heading") {
        const cur = Number(node.attrs.indent ?? 0);
        const next = Math.min(MAX_INDENT, Math.max(0, cur + delta));
        if (next !== cur) {
          tr.setNodeAttribute(pos, "indent", next);
          changed = true;
        }
      }
    });
    if (changed && dispatch) dispatch(tr);
    return changed;
  };
}

export const IndentBlock = Extension.create({
  name: "indentBlock",

  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (el: HTMLElement) => parseIndent(el),
            renderHTML: (attrs: Record<string, unknown>) => {
              const level = Number(attrs.indent ?? 0);
              if (!Number.isFinite(level) || level <= 0) return {};
              return { style: `margin-left: ${level * INDENT_STEP_PX}px` };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      indentBlock: () => applyIndent(1),
      outdentBlock: () => applyIndent(-1),
    };
  },
});
