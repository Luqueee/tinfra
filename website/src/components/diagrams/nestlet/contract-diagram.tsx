import { DiagramNode } from '../diagram-node';
import { DiagramCanvas, DiagramWire } from '../diagram-primitives';

const logo = '/images/nestlet/icon.svg';

const mobileLayout = {
  nodes: {
    sdk: { x: 180, y: 50 },
    ffi: { x: 75, y: 235 },
    grpc: { x: 285, y: 235 },
    service: { x: 180, y: 420 },
    agent: { x: 180, y: 605 },
  },
  wires: [
    { d: 'M 180 147 C 180 187 75 164 75 204', label: 'by default', x: 65, y: 172 },
    { d: 'M 180 147 C 180 187 285 164 285 204', label: 'with a socket', x: 295, y: 172 },
    { d: 'M 75 332 C 75 372 180 349 180 389' },
    { d: 'M 285 332 C 285 372 180 349 180 389' },
    { d: 'M 180 517 V 574', label: 'internal gRPC', x: 235, y: 548 },
  ],
};

const desktopLayout = {
  nodes: {
    sdk: { x: 90, y: 130 },
    ffi: { x: 330, y: 50 },
    grpc: { x: 330, y: 215 },
    service: { x: 580, y: 130 },
    agent: { x: 810, y: 130 },
  },
  wires: [
    { d: 'M 140 130 C 210 130 210 50 280 50', label: 'by default', x: 190, y: 66 },
    { d: 'M 140 130 C 210 130 210 215 280 215', label: 'with a socket', x: 192, y: 212 },
    { d: 'M 380 50 C 455 50 455 130 530 130' },
    { d: 'M 380 215 C 455 215 455 130 530 130' },
    { d: 'M 630 130 H 760', label: 'internal gRPC', x: 695, y: 114 },
  ],
};

function ContractNodes({ at }: { at: (typeof desktopLayout)['nodes'] }) {
  return (
    <>
      <DiagramNode
        {...at.sdk}
        logos={[logo]}
        label="Nestlet SDK"
        detail={['encodes protobuf', 'messages']}
      />
      <DiagramNode
        {...at.ffi}
        icon="code"
        label="C interface"
        detail={['same process', 'no server']}
      />
      <DiagramNode
        {...at.grpc}
        icon="server"
        label="nestletd"
        detail={['gRPC, Unix socket', 'can be shared']}
      />
      <DiagramNode
        {...at.service}
        icon="config"
        label="Machine service"
        detail={['one Rust', 'implementation']}
      />
      <DiagramNode
        {...at.agent}
        icon="agent"
        label="Guest agent"
        detail={['over virtio-serial', 'no network']}
      />
    </>
  );
}

export function ContractDiagram() {
  return (
    <DiagramCanvas
      title="FFI and gRPC lead to the same machine service"
      description="An SDK encodes protobuf messages. By default it passes them through a C interface to the runtime in its own process. With a socket it sends them over gRPC to nestletd. Both reach the same Rust service, which controls the guest agent over a second gRPC connection on virtio-serial."
      desktopHeight={325}
      mobileHeight={715}
    >
      {({ mobile, arrowId }) => {
        const { nodes, wires } = mobile ? mobileLayout : desktopLayout;
        return (
          <>
            {wires.map((wire) => (
              <DiagramWire key={wire.d} arrowId={arrowId} {...wire} />
            ))}
            <ContractNodes at={nodes} />
          </>
        );
      }}
    </DiagramCanvas>
  );
}
