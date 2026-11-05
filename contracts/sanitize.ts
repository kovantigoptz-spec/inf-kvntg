import sanitize from "sanitize-html";

// Единая серверная и клиентская санитизация HTML условий и решений.
// Оставляем только разметку редактора: заголовки, списки, цитаты, код, ссылки, изображения.
const OPTIONS: sanitize.IOptions = {
  allowedTags: [
    "p", "br", "hr", "strong", "em", "s", "u", "sub", "sup", "mark",
    "h1", "h2", "h3", "h4",
    "ul", "ol", "li",
    "blockquote", "pre", "code", "span",
    "a", "img",
    "div", "figure", "figcaption",
    "table", "thead", "tbody", "tr", "th", "td",
  ],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "title"],
    th: ["colspan", "rowspan", "style"],
    td: ["colspan", "rowspan", "style"],
    span: ["data-latex"],
    "*": ["class"],
  },
  // Выравнивание в ячейках таблиц (добавлено редактором) — только эти два свойства
  allowedStyles: {
    "*": {
      "text-align": [/^\s*(left|right|center|justify|start|end)\s*$/, /^$/],
      "vertical-align": [/^\s*(top|middle|bottom|baseline|sub|super|text-top|text-bottom)\s*$/, /^$/],
      "writing-mode": [/^\s*vertical-rl\s*$/, /^$/],
    },
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowProtocolRelative: false,
  // Изображения заданий хранятся в объектном хранилище платформы и
  // вставляются редактором относительными путями /api/files/<key>
  allowedSchemesByTag: { img: ["http", "https"] },
  transformTags: {
    img: (_tagName, attribs): sanitize.Tag => {
      const src = attribs.src ?? "";
      if (src.startsWith("/api/files/") || src.startsWith("https://")) {
        return { tagName: "img", attribs: { src, alt: attribs.alt ?? "Изображение" } };
      }
      return { tagName: "span", attribs: {} };
    },
    a: sanitize.simpleTransform("a", { rel: "noopener noreferrer" }),
  },
};

export function sanitizeHtml(html: string): string {
  return sanitize(html, OPTIONS);
}

// Извлечь чистый текст для кратких превью (списки администратора)
export function htmlToText(html: string, maxLength = 120): string {
  const text = sanitize(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

// Старое содержимое до внедрения редактора хранилось как обычный текст —
// определяем это и рендерим с сохранением переносов строк.
export function looksLikeHtml(value: string): boolean {
  return /<\/?[a-z][\s\S]*>/i.test(value);
}
