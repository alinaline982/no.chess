import { el } from "../dom.js";

export const META = {
  brilliant: { title: "a brilliant move", name: "Brilliant", color: "#1baca6", glyph: "!!" },
  great: { title: "a great move", name: "Great", color: "#5c8bb0", glyph: "!" },
  best: { title: "the best move", name: "Best", color: "#81b64c", glyph: "star" },
  excellent: { title: "an excellent move", name: "Excellent", color: "#96bc4b", glyph: "thumb" },
  good: { title: "a good move", name: "Good", color: "#8aa98a", glyph: "check" },
  book: { title: "a book move", name: "Book", color: "#a88865", glyph: "book" },
  inaccuracy: { title: "an inaccuracy", name: "Inaccuracy", color: "#e8b83f", glyph: "?!" },
  mistake: { title: "a mistake", name: "Mistake", color: "#e6912c", glyph: "?" },
  miss: { title: "a miss", name: "Miss", color: "#e0605e", glyph: "x" },
  blunder: { title: "a blunder", name: "Blunder", color: "#ca3431", glyph: "??" },
};

export const GLYPHS = {
  star: '<path transform="translate(4.2 4)" d="M6 .6l1.7 3.6 3.9.5-2.9 2.7.8 3.9L6 9.3 2.5 11.3l.8-3.9L.4 4.7l3.9-.5z" fill="#fff"/>',
  thumb:
    '<path transform="translate(3.6 3.4) scale(.55)" d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z" fill="#fff"/>',
  check:
    '<path d="M5.6 10.4l3 3 5.8-6.4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  x: '<path d="M6.6 6.6l6.8 6.8M13.4 6.6l-6.8 6.8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>',
  book: '<path d="M4.8 6h4.6v8.2H4.8zM10.6 6h4.6v8.2h-4.6z" fill="#fff"/>',
};

export function iconHTML(cls) {
  const m = META[cls];
  const g =
    GLYPHS[m.glyph] ||
    '<text x="10" y="14.2" text-anchor="middle" font-size="11.5" font-weight="800" font-family="Public Sans, system-ui, sans-serif" fill="#fff">' +
      m.glyph +
      "</text>";
  return (
    '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="' +
    m.color +
    '"/>' +
    g +
    "</svg>"
  );
}

export function icon(cls) {
  const s = el("span", "rv-ic");
  s.innerHTML = iconHTML(cls);
  s.title = META[cls].name;
  return s;
}
