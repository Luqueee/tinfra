import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const start = performance.now();
const facade = await import('tinfra');
const elapsedMs = performance.now() - start;
assert.equal(typeof facade.tinfra.bind, 'function');
const { heapUsed, rss } = process.memoryUsage();
console.log(JSON.stringify({ coldImportMs: elapsedMs, heapUsed, rss, node: process.version }));
