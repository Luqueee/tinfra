/**
 * Remembers who called `entry`, and returns what makes an error point there. The trace of an error
 * made inside an Effect only shows Tinfra. Give it only failures that Tinfra made itself, never what
 * user code or a call threw. Call it before the first `await` of `entry`.
 */
export function blameCaller(entry: (...args: never[]) => unknown) {
  const called = { stack: '' };
  Error.captureStackTrace(called, entry);
  return <E extends Error>(error: E): E => {
    const frames = called.stack.split('\n').slice(1);
    error.stack = [`${error.name}: ${error.message}`, ...frames].join('\n');
    return error;
  };
}
