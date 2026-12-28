import { DiagramIcon } from './diagram-icons';

type NodeProps = {
  x: number;
  y: number;
  label: string | string[];
  detail?: string | string[];
  icon?: string;
  logos?: string[];
  wide?: boolean;
  muted?: boolean;
};

const logoSize = 20;
const logoGap = 4;

function toLines(value: string | string[] | undefined) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function tileWidth(wide: boolean, logos: string[] | undefined) {
  if (wide) return 76;
  return logos && logos.length > 1
    ? logos.length * logoSize + (logos.length - 1) * logoGap + 16
    : 44;
}

function NodeMark({ icon, logos, wide }: { icon: string; logos?: string[]; wide: boolean }) {
  if (!logos?.length) return <DiagramIcon icon={icon} />;
  if (wide) return <image href={logos[0]} x="-30" y="-14" width="60" height="28" />;
  const size = logos.length > 1 ? logoSize : 26;
  const left = -(logos.length * size + (logos.length - 1) * logoGap) / 2;
  return logos.map((href, index) => (
    <image
      key={href}
      href={href}
      x={left + index * (size + logoGap)}
      y={-size / 2}
      width={size}
      height={size}
    />
  ));
}

function NodeText({ labels, details }: { labels: string[]; details: string[] }) {
  return (
    <>
      <text textAnchor="middle" fill="var(--color-heading)" fontSize="14" fontWeight="600">
        {labels.map((line, index) => (
          <tspan key={index} x="0" y={38 + index * 19}>
            {line}
          </tspan>
        ))}
      </text>
      {!!details.length && (
        <text textAnchor="middle" fill="var(--color-muted)" fontSize="11.5">
          {details.map((line, index) => (
            <tspan key={index} x="0" y={labels.length * 19 + 42 + index * 17}>
              {line}
            </tspan>
          ))}
        </text>
      )}
    </>
  );
}

export function DiagramNode(props: NodeProps) {
  const { x, y, label, detail, icon = 'terminal', logos, wide = false, muted = false } = props;
  const width = tileWidth(wide, logos);
  return (
    <g transform={`translate(${x} ${y})`} opacity={muted ? 0.45 : 1}>
      <rect
        x={-width / 2}
        y="-22"
        width={width}
        height="44"
        rx="13"
        fill="var(--color-soft)"
        fillOpacity=".7"
        stroke="var(--color-accent)"
        strokeOpacity=".22"
      />
      <NodeMark icon={icon} logos={logos} wide={wide} />
      <NodeText labels={toLines(label)} details={toLines(detail)} />
    </g>
  );
}
