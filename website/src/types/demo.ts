export type DemoFile = {
  name: string;
  /** Path in the Tinfra repository at the pinned ref; null when the CLI generates the file. */
  upstream?: string | null;
  lines?: string;
  /** Tab the file belongs to, for examples written in several languages. */
  language?: string;
  content: string;
};

export type DemoStep = {
  title: string;
  node: string;
  detail: string;
  state: string[];
  file?: string;
  /** Lines of `file`, or for multi-language demos the lines of each language's file. */
  lines?: string | Record<string, string>;
  where?: 'host' | 'guest';
  terminal?: string[];
  exit?: number;
};

export type Demo = {
  id: string;
  /** Omitted in Tinfra manifests. */
  library?: 'tinfra' | 'nestlet';
  title: string;
  problem: string;
  architecture: string[];
  requirements: string[];
  /** One list, or one per language tab. */
  commands: string[] | Record<string, string[]>;
  path: string;
  related: { title: string; href: string }[];
  files: DemoFile[];
  steps: DemoStep[];
  output?: string[];
  assertions: string[];
  /** Set only when the steps, output and exit codes come from a real run. */
  recorded?: { date: string; with: string };
};

declare global {
  interface VirtualModules {
    demos: Record<string, Demo>;
  }
}
