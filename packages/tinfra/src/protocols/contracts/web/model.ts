// The public shape of a web contract, written by hand so no declaration leads to Effect.
// The type test checks it against the schema in both directions.

type Provenance = {
  readonly kind: 'declared' | 'static' | 'observed';
  readonly source: string;
};

type Route = {
  readonly pattern: string;
  readonly parameters: readonly string[];
};

type RouteEvidence = {
  readonly subject: string;
  readonly route: Route;
  readonly file?: string;
  readonly provenance: { readonly kind: 'static' | 'observed'; readonly source: string };
};

type RouteAssociation = {
  readonly pageId: string;
  readonly subject: string;
  readonly source: string;
};

type ElementLocator =
  | { readonly by: 'role'; readonly role: string; readonly name?: string; readonly exact?: boolean }
  | { readonly by: 'label'; readonly label: string }
  | { readonly by: 'testId'; readonly id: string }
  | { readonly by: 'text'; readonly text: string };

type PageElement =
  | {
      readonly id: string;
      readonly provenance: Provenance;
      readonly locator: ElementLocator;
      readonly control?: 'textInput';
    }
  | { readonly id: string; readonly provenance: Provenance; readonly opaque: string };

type Page = {
  readonly id: string;
  readonly path: string;
  readonly route?: Route;
  readonly provenance: Provenance;
  readonly marker?: string;
  readonly elements: readonly PageElement[];
};

export type WebContract = {
  readonly version: 1;
  readonly protocol: 'web';
  readonly pages: readonly Page[];
  readonly routeEvidence?: readonly RouteEvidence[];
  readonly routeAssociations?: readonly RouteAssociation[];
};
