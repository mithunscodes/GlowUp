// Grow a textarea to fit its text, between minRows and maxRows lines, so a
// two-sentence bio is read whole instead of cut onto one line.
export function fitRows(el, { minRows = 3, maxRows = 8, style = (e) => getComputedStyle(e) } = {}) {
  const cs = style(el);
  const font = parseFloat(cs.fontSize) || 16;
  const line = parseFloat(cs.lineHeight) || font * 1.5;
  const box = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((n, k) => n + (parseFloat(cs[k]) || 0), 0);
  el.style.height = 'auto';
  const min = line * minRows + box;
  const max = line * maxRows + box;
  const want = el.scrollHeight + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  el.style.height = `${Math.round(Math.min(Math.max(want, min), max))}px`;
  el.style.overflowY = want > max ? 'auto' : 'hidden';
}

export function autosize(el, options) {
  if (!el) return;
  const fit = () => fitRows(el, options);
  el.addEventListener('input', fit);
  fit();
}
