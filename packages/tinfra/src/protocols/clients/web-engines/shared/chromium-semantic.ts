import { InconclusiveDiscovery, StaleSemanticNode } from '../../web/driver';
import type { SemanticFact, SemanticSource } from '../../web/driver';

type AxNode = { ignored: boolean; role?: { value?: unknown }; name?: { value?: unknown } };
type DomNode = {
  nodeName: string;
  attributes?: readonly string[];
  shadowRoots?: readonly { shadowRootType?: string }[];
};

interface ProtocolSession {
  send(method: 'DOM.enable'): Promise<unknown>;
  send(method: 'DOM.getDocument', params: { depth: number }): Promise<unknown>;
  send(
    method: 'Runtime.evaluate',
    params: { expression: string; objectGroup: string },
  ): Promise<{ result: { objectId?: string } }>;
  send(
    method: 'Runtime.callFunctionOn',
    params: {
      objectId: string;
      functionDeclaration: string;
      returnByValue?: boolean;
      objectGroup?: string;
    },
  ): Promise<{ result: { objectId?: string; value?: unknown; subtype?: string } }>;
  send(method: 'Runtime.releaseObjectGroup', params: { objectGroup: string }): Promise<unknown>;
  send(method: 'DOM.requestNode', params: { objectId: string }): Promise<{ nodeId: number }>;
  send(
    method: 'DOM.describeNode',
    params: { nodeId: number; depth: number },
  ): Promise<{ node: DomNode }>;
  send(
    method: 'Accessibility.getPartialAXTree',
    params: { nodeId: number; fetchRelatives: boolean },
  ): Promise<{ nodes: AxNode[] }>;
}

const supported = [
  'button',
  'checkbox',
  'combobox',
  'form',
  'heading',
  'image',
  'link',
  'radio',
  'switch',
  'tab',
  'textbox',
];

function semantic(node: AxNode): SemanticFact | undefined {
  if (node.ignored) return undefined;
  const role = node.role?.value;
  const name = node.name?.value;
  if (
    typeof role !== 'string' ||
    !supported.includes(role) ||
    typeof name !== 'string' ||
    !name.trim()
  )
    return undefined;
  return { role: role === 'image' ? 'img' : role, name };
}

function rejectStaleNode(error: unknown): never {
  if (
    error instanceof Error &&
    /Protocol error \((?:DOM\.describeNode|Accessibility\.getPartialAXTree)\): Could not find node with given id(?:\.|$)/.test(
      error.message,
    )
  )
    throw new StaleSemanticNode();
  throw error;
}
async function testIdCount(
  client: ProtocolSession,
  objectId: string,
  index: number,
): Promise<number> {
  const count = (
    await client.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: `function() {
      const node = this[${index}];
      const id = this.ids.get(node);
      if (id !== node.getAttribute('data-testid')) return -1;
      return this.counts.get(id) ?? 0;
    }`,
      returnByValue: true,
    })
  ).result.value;
  if (typeof count !== 'number')
    throw new InconclusiveDiscovery('Discovery could not count test identifiers.');
  if (count < 1) throw new StaleSemanticNode();
  return count;
}
function markShadow(node: DomNode, state: { shadow: boolean; ids: SemanticFact[] }) {
  if (node.shadowRoots?.some(({ shadowRootType }) => shadowRootType !== 'user-agent')) {
    state.shadow = true;
    for (const fact of state.ids) fact.testIdCount = 0;
  }
}
function attribute(attributes: readonly string[], name: string): string | undefined {
  const index = attributes.findIndex((value, at) => at % 2 === 0 && value === name);
  return index < 0 ? undefined : attributes[index + 1];
}

const textTypes = ['', 'text', 'email', 'search', 'tel', 'url', 'number'];

/** A structural fact about the node, whether or not it is editable right now. */
function isTextInput(nodeName: string, attributes: readonly string[]): boolean {
  if (nodeName === 'TEXTAREA') return true;
  const type = attribute(attributes, 'type')?.toLowerCase() ?? '';
  return nodeName === 'INPUT' && textTypes.includes(type);
}

async function describeElement(
  client: ProtocolSession,
  objectId: string,
  state: { shadow: boolean; ids: SemanticFact[] },
) {
  const protectedInput = (
    await client.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: `function() { return this.nodeName === 'INPUT' && this.type === 'password'; }`,
      returnByValue: true,
    })
  ).result.value;
  if (protectedInput === true) return undefined;
  if (protectedInput !== false) throw new InconclusiveDiscovery('Discovery node disappeared.');
  const { nodeId } = await client.send('DOM.requestNode', { objectId });
  if (!nodeId) throw new InconclusiveDiscovery('Discovery node disappeared.');
  const node = (await client.send('DOM.describeNode', { nodeId, depth: 0 }).catch(rejectStaleNode))
    .node;
  if (node.nodeName === 'IFRAME' || node.nodeName === 'FRAME')
    throw new InconclusiveDiscovery('Discovery cannot establish uniqueness across frames.');
  markShadow(node, state);
  const attributes = node.attributes ?? [];
  return {
    nodeId,
    id: attribute(attributes, 'data-testid'),
    textInput: isTextInput(node.nodeName, attributes),
  };
}

async function readNode(
  client: ProtocolSession,
  objectId: string,
  index: number,
  state: { shadow: boolean; ids: SemanticFact[] },
): Promise<SemanticFact[]> {
  const result = (
    await client.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: `function() { const node = this[${index}]; return node.nodeType === 1 ? node : null; }`,
      objectGroup: 'tinfra-discovery',
    })
  ).result;
  if (result.subtype === 'null') return [];
  if (!result.objectId) throw new InconclusiveDiscovery('Discovery node disappeared.');
  const element = await describeElement(client, result.objectId, state);
  if (!element) return [];
  const { nodeId, id, textInput } = element;
  const count = id === undefined ? 0 : await testIdCount(client, objectId, index);
  const raw = (
    await client
      .send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false })
      .catch(rejectStaleNode)
  ).nodes;
  const facts = raw.flatMap((item) => {
    const fact = semantic(item);
    if (!fact) return [];
    return [textInput ? { ...fact, control: 'textInput' as const } : fact];
  });
  if (id !== undefined) {
    const first = facts[0];
    const fact: SemanticFact = first ?? {
      role: '',
      name: '',
      ...(textInput ? { control: 'textInput' as const } : {}),
    };
    fact.testId = id;
    fact.testIdCount = state.shadow ? 0 : count;
    state.ids.push(fact);
    if (!first) facts.push(fact);
  }
  return facts;
}

function scanExpression(budget: number): string {
  return `(() => {
    const nodes = [];
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ALL);
    if (document.documentElement) nodes.push(document.documentElement);
    while (nodes.length <= ${budget} && walker.nextNode()) nodes.push(walker.currentNode);
    const ids = new WeakMap(), counts = new Map();
    for (const node of nodes) {
      if (node.nodeType !== 1 || (node.nodeName === 'INPUT' && node.type === 'password')) continue;
      const id = node.getAttribute('data-testid');
      if (id === null) continue;
      ids.set(node, id);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    for (const node of nodes) {
      if (node.nodeType !== 1 || node.nodeName !== 'INPUT' || node.type !== 'password') continue;
      const id = node.getAttribute('data-testid');
      if (counts.has(id)) counts.set(id, counts.get(id) + 1);
    }
    nodes.ids = ids;
    nodes.counts = counts;
    return nodes;
  })()`;
}

export function semanticSession(client: ProtocolSession, limit: number): SemanticSource {
  return {
    async open() {
      await client.send('DOM.enable');
      await client.send('DOM.getDocument', { depth: 0 });
      const budget = Math.min(limit * 100, 100_000);
      const objectId = (
        await client.send('Runtime.evaluate', {
          expression: scanExpression(budget),
          objectGroup: 'tinfra-discovery',
        })
      ).result.objectId;
      if (!objectId) throw new InconclusiveDiscovery('Discovery could not scan the document.');
      const length = (
        await client.send('Runtime.callFunctionOn', {
          objectId,
          functionDeclaration: 'function() { return this.length; }',
          returnByValue: true,
        })
      ).result.value;
      if (typeof length !== 'number') throw new InconclusiveDiscovery('Discovery scan failed.');
      const state: { shadow: boolean; ids: SemanticFact[] } = { shadow: false, ids: [] };
      return {
        length,
        truncated: length > budget,
        read: (index) => readNode(client, objectId, index, state),
        close: async () => {
          await client.send('Runtime.releaseObjectGroup', { objectGroup: 'tinfra-discovery' });
        },
      };
    },
  };
}
