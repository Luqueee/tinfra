export const httpMethods: readonly ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
];
export type DiscoveryMethod = (typeof httpMethods)[number];
export interface OperationSelection {
  readonly id: string;
  readonly path: string;
  readonly method?: DiscoveryMethod;
}

export function validateSelections(selections: readonly OperationSelection[]): string | undefined {
  if (selections.length === 0) return 'At least one operation is required';
  const ids = new Set<string>();
  const routes = new Set<string>();
  for (const { id, path, method = 'POST' } of selections) {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(id) || ids.has(id))
      return `Invalid or duplicate operation ID: ${id}`;
    const route = `${method} ${path}`;
    if (routes.has(route)) return `Duplicate route: ${route}`;
    ids.add(id);
    routes.add(route);
  }
  return undefined;
}
