import { useId, type ReactNode } from 'react';
import {
  nestletDiagramSources,
  nestletRevision,
  type NestletDiagramKind,
} from '../../../data/nestlet-diagram-sources';
import { ExternalLink } from '../../shared/external-link';
import { ContractDiagram } from './contract-diagram';
import { FlowDiagram, FlowOptions } from '../flow-diagram';

import { goalOptions, bindingsOptions, copiesOptions } from './options';
import { runFlow, diskFlow, ownershipFlow } from './flows';

const diagrams: Record<NestletDiagramKind, { caption: string; diagram: ReactNode }> = {
  goal: {
    caption: 'The reason for the project · isolated environments for what Tinfra starts.',
    diagram: <FlowOptions label="Goal and current state" options={goalOptions} />,
  },
  contract: {
    caption:
      'The core of the design · the transport changes, the contract and its implementation do not.',
    diagram: <ContractDiagram />,
  },
  bindings: {
    caption: 'Three languages, one C interface · each uses the tool that is natural for it.',
    diagram: <FlowOptions label="SDK language" options={bindingsOptions} />,
  },
  run: {
    caption: 'One command from the CLI · two gRPC connections, one on each side of the host.',
    diagram: <FlowDiagram {...runFlow} />,
  },
  disk: {
    caption: 'Image preparation · the expensive step happens once, and writes stay private.',
    diagram: <FlowDiagram {...diskFlow} />,
  },
  copies: {
    caption: 'Three copies · decide whether you need the files or the running processes.',
    diagram: <FlowOptions label="Kind of copy" options={copiesOptions} />,
  },
  ownership: {
    caption: 'Ownership on a shared host · a broken connection is enough to trigger cleanup.',
    diagram: <FlowDiagram {...ownershipFlow} />,
  },
};

export function NestletArticleDiagram({ kind }: { kind: NestletDiagramKind }) {
  const id = useId();
  const { caption, diagram } = diagrams[kind];
  return (
    <figure
      data-nestlet-diagram={kind}
      aria-labelledby={id}
      className="my-[32px] border-y border-line py-[26px] max-[641px]:my-[26px] max-[641px]:py-[20px]"
    >
      {diagram}
      <figcaption id={id} className="mt-[18px] text-[11px] leading-[1.8] text-muted">
        {caption}
      </figcaption>
      <details className="mt-[10px] text-[10px] leading-[1.8] text-muted">
        <summary className="w-fit cursor-pointer hover:text-heading">
          {kind === 'goal' ? 'Plans in the repository' : 'Implementation on main'}
        </summary>
        <div className="mt-[10px] flex flex-wrap gap-x-[18px] gap-y-[7px]">
          {nestletDiagramSources[kind].map((source) => (
            <ExternalLink
              key={`${source.path}:${source.line}`}
              href={`https://github.com/tinfra-dev/nestlet/blob/${nestletRevision}/${source.path}#L${source.line}-L${source.endLine}`}
            >
              {source.label} ↗
            </ExternalLink>
          ))}
        </div>
      </details>
    </figure>
  );
}
