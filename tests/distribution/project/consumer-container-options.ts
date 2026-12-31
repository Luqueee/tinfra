import type { ContainerOptions } from 'tinfra/resources';
import type { ContainerSpec } from 'tinfra/adapters';

export const hostOptions: ContainerOptions = {
  image: 'nginx:stable-alpine',
  network: 'host',
  endpoints: { url: { protocol: 'http', port: 80 } },
  mounts: [
    {
      type: 'bind',
      source: './proxy.conf',
      target: '/etc/nginx/templates/default.conf.template',
      readOnly: true,
    },
    { type: 'volume', target: '/data' },
  ],
  capDrop: ['ALL'],
  capAdd: ['SYS_ADMIN'],
  stopTimeoutMs: 30_000,
};

export const hostSpec: ContainerSpec = {
  image: 'x',
  labels: {},
  ports: [],
  network: 'host',
  mounts: [
    { type: 'bind', source: '/a', target: '/b', readOnly: true },
    { type: 'volume', target: '/data' },
  ],
  capAdd: ['SYS_CHROOT'],
  capDrop: ['ALL'],
  stopTimeoutMs: 30_000,
};
