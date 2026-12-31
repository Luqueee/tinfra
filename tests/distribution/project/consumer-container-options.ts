import type { ContainerOptions } from 'tinfra/resources';
import type { ContainerSpec } from 'tinfra/adapters';

export const hostOptions: ContainerOptions = {
  image: 'nginx:stable-alpine',
  network: 'host',
  port: 80,
  binds: { './proxy.conf': '/etc/nginx/templates/default.conf.template:ro' },
  volumes: ['/data'],
  capDrop: ['ALL'],
  capAdd: ['SYS_ADMIN'],
  stopTimeoutMs: 30_000,
};

export const hostSpec: ContainerSpec = {
  image: 'x',
  labels: {},
  ports: [],
  network: 'host',
  binds: { '/a': '/b:ro' },
  volumes: ['/data'],
  capAdd: ['SYS_CHROOT'],
  capDrop: ['ALL'],
  stopTimeoutMs: 30_000,
};
