/**
 * Keyed list patch: updates children in place, preserving existing nodes (and focus/scroll).
 * - key(item) must be stable
 * - render(item) returns HTML string for a new node's innerHTML
 * - create(item) returns a new element
 * - update(el, item) updates an existing element
 */
export function patchList(container, items, { key, create, update }) {
  const existing = new Map();
  Array.from(container.children).forEach((el) => {
    const k = el.dataset?.key;
    if (k) existing.set(k, el);
  });
  const seen = new Set();
  items.forEach((item, index) => {
    const k = String(key(item));
    seen.add(k);
    let el = existing.get(k);
    if (!el) {
      el = create(item);
      el.dataset.key = k;
      container.appendChild(el);
    }
    update(el, item);
    const ref = container.children[index];
    if (ref !== el) container.insertBefore(el, ref);
  });
  Array.from(container.children).forEach((el) => {
    const k = el.dataset?.key;
    if (k && !seen.has(k)) el.remove();
  });
}
