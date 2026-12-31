import type { ContainerOptions } from 'tinfra/resources';
import type { ContainerSpec } from 'tinfra/adapters';

export const hostOptions: ContainerOptions = {
  image: 'nginx:stable-alpine',
  network: 'host',
  endpoints: { url: { protocol: 'http', port: 80 } },
  ready: {
    all: [
      { type: 'log', matches: /ready for start up/ },
      {
        any: [
          { type: 'http', endpoint: 'url', path: '/' },
          {
            type: 'probe',
            probe: async (outputs, { signal }) => {
              if (!outputs.url) return false;
              const response = await fetch(outputs.url, { signal });
              return response.ok;
            },
          },
        ],
      },
    ],
    timeoutMs: 20_000,
  },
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
