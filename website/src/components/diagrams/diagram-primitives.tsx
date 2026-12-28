import { useId, type ReactNode } from 'react';

type DiagramLayout = { mobile: boolean; arrowId: string };
type CanvasProps = {
  title: string;
  description: string;
  desktopHeight: number;
  mobileHeight: number;
  children: (layout: DiagramLayout) => ReactNode;
};

function ArrowDefs({ arrowId }: { arrowId: string }) {
  return (
    <defs>
      <marker
        id={arrowId}
        viewBox="0 0 10 10"
        refX="8"
        refY="5"
        markerWidth="5"
        markerHeight="5"
        orient="auto-start-reverse"
      >
        <path
          d="M 2 2 L 8 5 L 2 8"
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </marker>
      <linearGradient id={`${arrowId}-surface`} x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="var(--color-accent)" stopOpacity=".16" />
        <stop offset="1" stopColor="var(--color-accent)" stopOpacity=".025" />
      </linearGradient>
    </defs>
  );
}

type SvgProps = CanvasProps & { id: string; mobile: boolean };

function DiagramSvg({
  id,
  mobile,
  title,
  description,
  desktopHeight,
  mobileHeight,
  children,
}: SvgProps) {
  const suffix = mobile ? 'mobile' : 'desktop';
  const arrowId = `diagram-${id}-${suffix}-arrow`;
  return (
    <svg
      role="img"
      aria-labelledby={`diagram-${id}-${suffix}-title diagram-${id}-${suffix}-description`}
      viewBox={`0 0 ${mobile ? 360 : 900} ${mobile ? mobileHeight : desktopHeight}`}
      className={
        mobile
          ? 'mx-auto block h-auto w-full max-w-[440px] text-foreground min-[801px]:hidden'
          : 'hidden h-auto w-full text-foreground min-[801px]:block'
      }
    >
      <title id={`diagram-${id}-${suffix}-title`}>{title}</title>
      <desc id={`diagram-${id}-${suffix}-description`}>{description}</desc>
      <ArrowDefs arrowId={arrowId} />
      {children({ mobile, arrowId })}
    </svg>
  );
}

export function DiagramCanvas(props: CanvasProps) {
  const id = useId().replaceAll(':', '');
  return (
    <>
      {[false, true].map((mobile) => (
        <DiagramSvg key={mobile ? 'mobile' : 'desktop'} {...props} id={id} mobile={mobile} />
      ))}
    </>
  );
}

export function DiagramWire({
  d,
  arrowId,
  label,
  x,
  y,
  dashed = false,
  active = true,
  arrow = 'end',
}: {
  d: string;
  arrowId: string;
  label?: string;
  x?: number;
  y?: number;
  dashed?: boolean;
  active?: boolean;
  arrow?: 'end' | 'both' | 'none';
}) {
  return (
    <g>
      {d
        .split(/(?=M )/)
        .filter(Boolean)
        .map((segment, index) => (
          <path
            key={index}
            d={segment}
            fill="none"
            stroke={active ? 'var(--color-accent)' : 'var(--color-line)'}
            strokeWidth={active ? '1.6' : '1.3'}
            strokeOpacity={active ? 0.68 : 0.75}
            strokeDasharray={dashed ? '2 6' : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
            markerEnd={arrow !== 'none' ? `url(#${arrowId})` : undefined}
            markerStart={arrow === 'both' ? `url(#${arrowId})` : undefined}
          />
        ))}
      {label && (
        <text x={x} y={y} textAnchor="middle" fill="var(--color-muted)" fontSize="11.5">
          {label}
        </text>
      )}
    </g>
  );
}
