import type PDFKit from "pdfkit";

/**
 * Математическая вёрстка формул для PDF — настоящие дроби с горизонтальной
 * чертой, радикалы с винкульюмом, верхние/нижние индексы. Поддерживается
 * практичное подмножество LaTeX: \frac, \sqrt (в т.ч. \sqrt[n]), группы {},
 * ^ и _, греческие буквы и символы операций. Неизвестные команды выводятся
 * именем — содержимое не теряется.
 */

export interface FBox {
  w: number; // ширина
  h: number; // высота над базовой линией
  d: number; // глубина под базовой линией
  draw(x: number, baseY: number): void;
}

type FontName = "base" | "italic" | "bold" | "bolditalic" | "mono";

const SYMBOLS: Record<string, string> = {
  pm: "±", mp: "∓", cdot: "·", times: "×", div: "÷",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", approx: "≈",
  infty: "∞", sum: "Σ", prod: "Π", pi: "π",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ",
  lambda: "λ", mu: "μ", omega: "ω", theta: "θ", phi: "φ",
  sigma: "σ", rho: "ρ", tau: "τ", epsilon: "ε", chi: "χ", psi: "ψ",
  rightarrow: "→", leftarrow: "←", to: "→", Rightarrow: "⇒",
  partial: "∂", propto: "∝", nabla: "∇", angle: "∠", perp: "⊥",
  parallel: "∥", subset: "⊂", supset: "⊃", cup: "∪", cap: "∩",
  in: "∈", notin: "∉", forall: "∀", exists: "∃", neg: "¬", land: "∧", lor: "∨",
  oplus: "⊕", otimes: "⊗", leqq: "≤", geqq: "≥", equiv: "≡", propto2: "∝",
  ldots: "…", dots: "…", cdots: "⋯", prime: "′", circ: "∘", bullet: "∙",
  emptyset: "∅", varnothing: "∅", min: "min", max: "max", sin: "sin", cos: "cos",
  tg: "tg", ctg: "ctg", log: "log", ln: "ln", exp: "exp", deg: "°",
  binom: "", text: "", mathrm: "",
};

const BIN_OPS = new Set(["+", "-", "=", "<", ">", "≤", "≥", "≠", "≈", "±", "∓", "∈", "⊂", "⊃", "∪", "∩", "→", "←", "⇒", "×", "÷", "⋅"]);

export function layoutFormula(doc: InstanceType<typeof PDFKit>, latex: string, size: number): FBox {
  // Метрики зарегистрированных шрифтов (fontkit): доли em
  const fontRatios = new Map<FontName, { a: number; d: number }>();
  const ratio = (font: FontName) => {
    let r = fontRatios.get(font);
    if (!r) {
      doc.font(font);
      const fk = (doc as unknown as { _font: { font: { ascent: number; descent: number; unitsPerEm: number } } })._font.font;
      r = { a: fk.ascent / fk.unitsPerEm, d: -fk.descent / fk.unitsPerEm };
      fontRatios.set(font, r);
    }
    return r;
  };
  const measure = (font: FontName, sz: number, s: string): number => {
    doc.font(font);
    const f = (doc as unknown as { _font: { widthOfString: (t: string, fs: number, o?: object) => number } })._font;
    return f.widthOfString(s, sz, {});
  };

  const empty: FBox = { w: 0, h: 0, d: 0, draw: () => {} };

  const textBox = (s: string, font: FontName, sz: number): FBox => {
    const w = measure(font, sz, s);
    const r = ratio(font);
    return {
      w,
      h: r.a * sz,
      d: r.d * sz,
      draw: (x, y) => {
        doc.font(font).fontSize(sz).fillColor("#111111");
        doc.text(s, x, y - r.a * sz, { lineBreak: false });
      },
    };
  };

  const spaceBox = (w: number): FBox => ({ w, h: 0, d: 0, draw: () => {} });

  const hseq = (boxes: FBox[]): FBox => {
    if (!boxes.length) return empty;
    if (boxes.length === 1) return boxes[0];
    const w = boxes.reduce((a, b) => a + b.w, 0);
    const h = Math.max(...boxes.map((b) => b.h));
    const d = Math.max(...boxes.map((b) => b.d));
    return {
      w,
      h,
      d,
      draw: (x, y) => {
        let cx = x;
        for (const b of boxes) {
          b.draw(cx, y);
          cx += b.w;
        }
      },
    };
  };

  const frac = (num: FBox, den: FBox): FBox => {
    const gap = size * 0.14;
    const rule = Math.max(0.5, size * 0.05);
    const axis = size * 0.24; // ось дроби — выше базовой линии
    const w = Math.max(num.w, den.w) + size * 0.36;
    const numBase = axis - rule / 2 - gap - num.d;
    const denBase = axis + rule / 2 + gap + den.h;
    return {
      w,
      h: num.h - numBase,
      d: denBase + den.d,
      draw: (x, y) => {
        doc.save();
        doc.lineWidth(rule).strokeColor("#111111");
        doc.moveTo(x, y + axis - rule / 2).lineTo(x + w, y + axis - rule / 2).stroke();
        doc.restore();
        num.draw(x + (w - num.w) / 2, y + numBase);
        den.draw(x + (w - den.w) / 2, y + denBase);
      },
    };
  };

  const radical = (c: FBox, idx: FBox | null): FBox => {
    const gap = size * 0.1;
    const rule = Math.max(0.6, size * 0.055);
    const radSz = Math.max(size * 0.85, (c.h + c.d + rule + gap) * 1.02);
    const rad = textBox("√", "base", radSz);
    const bodyX = rad.w + 1;
    const w = bodyX + c.w + 3;
    const topExtra = idx ? idx.h + idx.d - size * 0.25 : 0;
    return {
      w,
      h: c.h + gap + rule + Math.max(0, topExtra),
      d: c.d,
      draw: (x, y) => {
        // винкульюм — горизонтальная черта над подкоренным выражением
        doc.save();
        doc.lineWidth(rule).strokeColor("#111111");
        doc
          .moveTo(x + bodyX - 1.5, y - c.h - gap - rule / 2)
          .lineTo(x + w, y - c.h - gap - rule / 2)
          .stroke();
        doc.restore();
        // знак корня по нижней кромке содержимого
        rad.draw(x, y + c.d);
        c.draw(x + bodyX + 1.5, y);
        if (idx) idx.draw(x + rad.w * 0.28, y - c.h - gap - rule - idx.d - 0.5);
      },
    };
  };

  const toks = latex.match(/\\[a-zA-Z]+|\\[,;! ]|[{}^_]|[a-zA-Z]+|[0-9]+|[^\\{}^_a-zA-Z0-9\s]|\s+/g) ?? [];
  let i = 0;

  const primary = (): FBox => {
    const t = toks[i] ?? "";
    if (t === "{") {
      i++;
      const inner = seq();
      if (toks[i] === "}") i++;
      return hseq(inner);
    }
    if (t === "\\frac") {
      i++;
      return frac(groupArg(0.82), groupArg(0.82));
    }
    if (t === "\\dfrac" || t === "\\tfrac") {
      i++;
      return frac(groupArg(0.82), groupArg(0.82));
    }
    if (t === "\\sqrt") {
      i++;
      let idx: FBox | null = null;
      if (toks[i] === "[") {
        i++;
        const g = seq("]");
        if (toks[i] === "]") i++;
        idx = hseq(g);
      }
      return radical(groupArg(1), idx);
    }
    if (t.startsWith("\\")) {
      i++;
      const name = t.slice(1);
      if (name === "left" || name === "right" || name === "displaystyle" || name === "textstyle" || name === "!") return empty;
      if (name === " " || name === "," || name === ";") return spaceBox(size * 0.18);
      if (name === "quad") return spaceBox(size * 0.5);
      if (name === "qquad") return spaceBox(size);
      if (name === "text" || name === "mathrm" || name === "operatorname") {
        // \text{...} — прямой шрифт
        if (toks[i] === "{") {
          i++;
          const parts: string[] = [];
          while (i < toks.length && toks[i] !== "}") parts.push(toks[i++]);
          if (toks[i] === "}") i++;
          return textBox(parts.join(""), "base", size);
        }
        return empty;
      }
      const sym = SYMBOLS[name];
      if (sym !== undefined && sym !== "") return opBox(sym);
      if (sym === "") return empty;
      return textBox(name, "base", size);
    }
    i++;
    if (/^\s+$/.test(t)) return spaceBox(size * 0.33);
    if (/^[0-9]+$/.test(t)) return textBox(t, "base", size);
    if (/^[a-zA-Z]+$/.test(t)) {
      // функции прямым шрифтом, переменные курсивом
      if (["sin", "cos", "tg", "ctg", "log", "ln", "min", "max", "exp", "deg"].includes(t)) return textBox(t, "base", size);
      return textBox(t, "italic", size);
    }
    return opBox(t);
  };

  // бинарные операции — с небольшими отбивками, как в TeX
  const opBox = (ch: string): FBox => {
    const b = textBox(ch, "base", size);
    if (!BIN_OPS.has(ch)) return b;
    const s = size * 0.12;
    return {
      w: b.w + s * 2,
      h: b.h,
      d: b.d,
      draw: (x, y) => b.draw(x + s, y),
    };
  };

  const groupArg = (scale: number): FBox => {
    if (toks[i] === "{") {
      i++;
      const inner = seq();
      if (toks[i] === "}") i++;
      return hseq(inner.map((b) => scaleBox(b, scale)));
    }
    return scaleBox(primary(), scale);
  };

  const scaleBox = (b: FBox, scale: number): FBox =>
    scale === 1
      ? b
      : relayout(b, scale);

  // пересчёт метрик при уменьшении шрифта: рисуем через CTM-масштаб
  const relayout = (b: FBox, k: number): FBox => ({
    w: b.w * k,
    h: b.h * k,
    d: b.d * k,
    draw: (x, y) => {
      if (k === 1) {
        b.draw(x, y);
        return;
      }
      const d = doc as unknown as {
        save(): void;
        restore(): void;
        transform(m11: number, m12: number, m21: number, m22: number, dx: number, dy: number): void;
      };
      d.save();
      d.transform(k, 0, 0, k, x, y);
      b.draw(0, 0);
      d.restore();
    },
  });

  const attach = (baseBox: FBox): FBox => {
    let cur = baseBox;
    while (toks[i] === "^" || toks[i] === "_") {
      const sup = toks[i] === "^";
      i++;
      const sb = groupArg(0.65);
      if (sup) {
        const shift = size * 0.42;
        const prev = cur;
        cur = {
          w: prev.w + sb.w,
          h: Math.max(prev.h, shift + sb.h),
          d: Math.max(prev.d, sb.d - shift),
          draw: (x, y) => {
            prev.draw(x, y);
            sb.draw(x + prev.w, y - shift);
          },
        };
      } else {
        const shift = size * 0.2;
        const prev = cur;
        cur = {
          w: prev.w + sb.w,
          h: Math.max(prev.h, sb.h - shift),
          d: Math.max(prev.d, shift + sb.d),
          draw: (x, y) => {
            prev.draw(x, y);
            sb.draw(x + prev.w, y + shift);
          },
        };
      }
    }
    return cur;
  };

  const seq = (terminator?: string): FBox[] => {
    const boxes: FBox[] = [];
    while (i < toks.length) {
      const t = toks[i];
      if (t === terminator) break;
      if (t === "}" || t === "]") break;
      boxes.push(attach(primary()));
    }
    return boxes;
  };

  return hseq(seq());
}
