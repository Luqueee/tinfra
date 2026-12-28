/** `` `code` `` in manifest text becomes <code>. */
export function inline(text: string) {
  return text.split('`').map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part));
}
