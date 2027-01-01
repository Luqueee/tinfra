import type { StandardSchemaV1 } from '@standard-schema/spec';
import { http } from 'tinfra/protocols';

export const stringSchema: StandardSchemaV1<unknown, string> = {
  '~standard': {
    version: 1,
    vendor: 'tinfra-test',
    validate(value) {
      return typeof value === 'string' ? { value } : { issues: [{ message: 'Expected a string' }] };
    },
  },
};

interface User {
  readonly id: string;
  readonly name: string;
}

export const userSchema: StandardSchemaV1<unknown, User> = {
  '~standard': {
    version: 1,
    vendor: 'tinfra-test',
    validate(value) {
      if (typeof value !== 'object' || value === null)
        return { issues: [{ message: 'Expected an object' }] };
      return 'id' in value &&
        typeof value.id === 'string' &&
        'name' in value &&
        typeof value.name === 'string'
        ? { value: { id: value.id, name: value.name } }
        : { issues: [{ message: 'Expected user fields' }] };
    },
  },
};

export const paramsSchema: StandardSchemaV1<{ readonly id: string }, { readonly id: string }> = {
  '~standard': {
    version: 1,
    vendor: 'tinfra-test',
    validate(value) {
      if (
        typeof value === 'object' &&
        value !== null &&
        'id' in value &&
        typeof value.id === 'string' &&
        value.id.length > 0
      ) {
        return { value: { id: value.id } };
      }
      return { issues: [{ message: 'Expected a non-empty id' }] };
    },
  },
};

export const contract = http.define({
  getUser: {
    method: 'GET',
    path: '/users/{id}',
    input: { path: paramsSchema },
    responses: { 200: userSchema },
  },
  health: { method: 'GET', path: '/health', responses: { 200: stringSchema } },
});
