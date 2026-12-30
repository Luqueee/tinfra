import type ts from 'typescript';
import { SourceError } from '../../core';

export type { FastifySourceOptions } from '../../core';
export function sourceError(code: string, node: ts.Node, message: string): SourceError {
  const file = node.getSourceFile();
  const at = file.getLineAndCharacterOfPosition(node.getStart(file));
  return new SourceError(
    'fastify',
    code,
    `${file.fileName}:${at.line + 1}:${at.character + 1}: ${message}`,
  );
}

export interface FastifyRoute {
  readonly registration: ts.CallExpression;
  readonly options?: ts.ObjectLiteralExpression;
}
