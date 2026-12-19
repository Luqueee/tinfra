interface ExecOptions {
  readonly cwd?: string;
  readonly env?: Record<string, string | undefined>;
  /** `inherit` streams the child's output to this process; otherwise stdout is returned. */
  readonly stdio?: 'inherit' | 'pipe';
}

/** Runs a command to completion and returns its stdout; a non-zero exit throws with its stderr. */
export function exec(command: string, args: readonly string[], options: ExecOptions = {}): string {
  const { stdio, ...spawn } = options;
  const argv = [command, ...args];
  if (stdio === 'inherit') {
    const result = Bun.spawnSync(argv, { ...spawn, stdio: ['inherit', 'inherit', 'inherit'] });
    if (!result.success) throw new Error(`Command failed: ${argv.join(' ')}`);
    return '';
  }
  const result = Bun.spawnSync(argv, { ...spawn, stdio: ['ignore', 'pipe', 'pipe'] });
  if (!result.success)
    throw new Error(`Command failed: ${argv.join(' ')}\n${result.stderr.toString()}`);
  return result.stdout.toString();
}
