export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export const $ = (id) => document.getElementById(id);

export const boardEl = $("board");

export const settingsDlg = $("settingsDialog");

export const overDlg = $("overDialog");
