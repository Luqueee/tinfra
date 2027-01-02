/** `text` without the credentials of a URL and without bearer tokens. */
export const mask = (text: string): string =>
  text
    .replaceAll(/\b([a-z][\w+.-]*:\/\/)[^\s/?#'"]*@/gi, '$1***@')
    .replaceAll(/\bBearer\s+[\w.~+/=-]{8,}/gi, 'Bearer ***');
