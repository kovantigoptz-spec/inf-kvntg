import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewContent } from "@tiptap/react";
import katex from "katex";
import { withVisibleSpaces } from "../lib/latexSpace";

// Отображение формулы внутри редактора (и двойной клик для редактирования)
function MathView({ node, updateAttributes }: { node: { attrs: Record<string, unknown> }; updateAttributes: (a: Record<string, unknown>) => void }) {
  const latex = String(node.attrs.latex ?? "");
  let html = "";
  try {
    html = katex.renderToString(withVisibleSpaces(latex), { throwOnError: true, displayMode: false });
  } catch {
    html = `<span class="text-red-600">Ошибка в формуле</span>`;
  }
  return (
    <NodeViewWrapper as="span" className="math-formula">
      <span
        contentEditable={false}
        className="cursor-pointer rounded px-0.5 hover:bg-primary/10"
        title="Двойной клик — изменить формулу"
        onDoubleClick={() => {
          const next = window.prompt("Формула (LaTeX):", latex);
          if (next !== null && next.trim()) updateAttributes({ latex: next.trim() });
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      <NodeViewContent className="hidden" />
    </NodeViewWrapper>
  );
}

// Атомарный строчный узел с формулой KaTeX. В HTML хранится как
// <span data-latex="..."> — так формула проходит санитизацию и рендерится при показе задания.
export const MathFormula = Node.create({
  name: "mathFormula",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-latex") ?? "",
        renderHTML: (attrs) => ({ "data-latex": attrs.latex }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-latex]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "math-formula" }), ""];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathView);
  },
});
