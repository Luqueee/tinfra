import { useState, type ReactNode } from 'react';
import { DiagramNode } from './diagram-node';
import { DiagramCanvas, DiagramWire } from './diagram-primitives';

export type FlowNode = {
  label: string;
  detail: string | string[];
  icon?: string;
  logo?: string;
  muted?: boolean;
};
export type Flow = {
  title: string;
  description: string;
  /** Two to four steps, or two to three when the flow ends in `branches`. */
  nodes: FlowNode[];
  /** One label per connection between consecutive steps. */
  wires: string[];
  branches?: [FlowNode, FlowNode];
  /** Label of a wire from the last of four steps back to the first. */
  back?: string;
};

export type FlowOption = Flow & { name: string; note: ReactNode };

type Point = { x: number; y: number };

const desktopColumns: Record<number, number[]> = { 3: [120, 450, 780], 4: [100, 333, 567, 800] };

function mobilePoints(count: number, branched: boolean): Point[] {
  const third = branched || count === 3 ? 180 : 285;
  return [
    { x: 75, y: 55 },
    { x: 285, y: 55 },
    { x: third, y: 235 },
    { x: 75, y: 235 },
  ].slice(0, count);
}

function FlowStep({ node: { logo, ...node }, at }: { node: FlowNode; at: Point }) {
  return <DiagramNode {...node} {...at} logos={logo ? [logo] : undefined} />;
}

function mobileWire(from: Point, to: Point) {
  if (from.y === to.y)
    return from.x < to.x
      ? `M ${from.x + 44} ${from.y} H ${to.x - 44}`
      : `M ${from.x - 44} ${from.y} H ${to.x + 44}`;
  const top = from.y + 97;
  const bottom = to.y - 31;
  return from.x === to.x
    ? `M ${from.x} ${top} V ${bottom}`
    : `M ${from.x} ${top} C ${from.x} ${top + 40} ${to.x} ${bottom - 40} ${to.x} ${bottom}`;
}

type Points = { points: Point[]; ends: Point[] };

function flowPoints(mobile: boolean, count: number, branched: boolean): Points {
  if (mobile) {
    const points = mobilePoints(count, branched);
    const y = points[points.length - 1].y + 185;
    return {
      points,
      ends: [
        { x: 75, y },
        { x: 285, y },
      ],
    };
  }
  const columns = desktopColumns[count + (branched ? 1 : 0)];
  const points = columns.slice(0, count).map((x) => ({ x, y: branched ? 130 : 65 }));
  return {
    points,
    ends: [
      { x: columns[count], y: 50 },
      { x: columns[count], y: 215 },
    ],
  };
}

type WireProps = { mobile: boolean; arrowId: string; points: Point[] };

function stepWire(mobile: boolean, from: Point, to: Point) {
  const turns = mobile && from.y !== to.y;
  return {
    d: mobile ? mobileWire(from, to) : `M ${from.x + 50} ${from.y} H ${to.x - 50}`,
    x: turns ? (from.x === to.x ? 215 : 155) : (from.x + to.x) / 2,
    y: turns ? 183 : from.y - 16,
  };
}

function StepWires({
  mobile,
  arrowId,
  points,
  nodes,
  wires,
}: WireProps & Pick<Flow, 'nodes' | 'wires'>) {
  return wires.map((label, index) => (
    <DiagramWire
      key={index}
      arrowId={arrowId}
      {...stepWire(mobile, points[index], points[index + 1])}
      label={label}
      active={!nodes[index + 1].muted}
      dashed={nodes[index + 1].muted}
    />
  ));
}

function BranchWires({ mobile, arrowId, points, ends }: WireProps & { ends: Point[] }) {
  const last = points[points.length - 1];
  return ends.map((end, index) => (
    <DiagramWire
      key={index}
      arrowId={arrowId}
      d={
        mobile
          ? mobileWire(last, end)
          : `M ${last.x + 50} ${last.y} C ${last.x + 120} ${last.y} ${end.x - 120} ${end.y} ${end.x - 50} ${end.y}`
      }
    />
  ));
}

function BackWire({ mobile, arrowId, points, label }: WireProps & { label: string }) {
  const last = points[points.length - 1];
  return (
    <DiagramWire
      arrowId={arrowId}
      d={
        mobile
          ? 'M 75 204 V 160'
          : `M ${last.x} 170 C ${last.x} 222 ${points[0].x} 222 ${points[0].x} 172`
      }
      label={label}
      x={mobile ? 125 : 450}
      y={mobile ? 187 : 232}
      dashed
    />
  );
}

type DrawingProps = Flow & { mobile: boolean; arrowId: string };

function FlowDrawing({ mobile, arrowId, nodes, wires, branches, back }: DrawingProps) {
  const { points, ends } = flowPoints(mobile, nodes.length, !!branches);
  const geometry = { mobile, arrowId, points };
  return (
    <>
      <StepWires {...geometry} nodes={nodes} wires={wires} />
      {branches && <BranchWires {...geometry} ends={ends} />}
      {back && <BackWire {...geometry} label={back} />}
      {nodes.map((node, index) => (
        <FlowStep key={index} node={node} at={points[index]} />
      ))}
      {branches?.map((node, index) => (
        <FlowStep key={index} node={node} at={ends[index]} />
      ))}
    </>
  );
}

function desktopHeight({ branches, back }: Flow) {
  if (branches) return 325;
  return back ? 245 : 180;
}

/** Left-to-right steps on desktop, a two-column path on mobile. */
export function FlowDiagram(flow: Flow) {
  const mobileRows = flow.nodes.length > 2 ? 235 : 55;
  return (
    <DiagramCanvas
      title={flow.title}
      description={flow.description}
      desktopHeight={desktopHeight(flow)}
      mobileHeight={flow.branches ? mobileRows + 290 : 340}
    >
      {(layout) => <FlowDrawing {...flow} {...layout} />}
    </DiagramCanvas>
  );
}

/** The same drawing for several cases, with a sentence that explains the selected one. */
export function FlowOptions({ label, options }: { label: string; options: FlowOption[] }) {
  const [selected, setSelected] = useState(0);
  const { name: _, note, ...flow } = options[selected];
  return (
    <div>
      <div role="group" aria-label={label} className="mb-5 flex flex-wrap justify-center gap-2">
        {options.map(({ name }, index) => (
          <button
            key={name}
            type="button"
            aria-pressed={selected === index}
            onClick={() => setSelected(index)}
            className={`cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors ${selected === index ? 'border-accent/40 bg-soft text-heading' : 'border-line text-muted hover:text-heading'}`}
          >
            {name}
          </button>
        ))}
      </div>
      <FlowDiagram {...flow} />
      <p
        aria-live="polite"
        className="mx-auto mt-3 mb-0 max-w-[620px] text-center text-xs leading-relaxed text-muted"
      >
        {note}
      </p>
    </div>
  );
}
