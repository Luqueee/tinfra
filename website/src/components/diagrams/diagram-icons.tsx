import {
  Bot,
  Braces,
  Clock3,
  Database,
  Download,
  FolderCog,
  GitMerge,
  Layers3,
  Terminal,
  type LucideIcon,
} from 'lucide-react';

const icons: Record<string, LucideIcon> = {
  terminal: Terminal,
  clock: Clock3,
  download: Download,
  merge: GitMerge,
  config: FolderCog,
  agent: Bot,
  code: Braces,
  storage: Database,
  snapshot: Layers3,
};

function ServerIcon() {
  return (
    <g fill="none" stroke="var(--color-accent)" strokeWidth="1.5">
      {[-11, 2].map((top) => (
        <g key={top}>
          <rect x="-14" y={top} width="28" height="10" rx="3" />
          <circle cx="-8" cy={top + 5} r="1.5" fill="var(--color-accent)" stroke="none" />
          <path d={`M 2 ${top + 5} H 9`} strokeLinecap="round" strokeOpacity=".55" />
        </g>
      ))}
    </g>
  );
}

export function DiagramIcon({ icon }: { icon: string }) {
  if (icon === 'server') return <ServerIcon />;
  const Icon = icons[icon] ?? Terminal;
  return <Icon x={-13} y={-13} width={26} height={26} strokeWidth={1.7} className="text-accent" />;
}
