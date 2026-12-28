import { useEffect, useRef, useState } from 'react';
import type { Demo, DemoFile, DemoStep } from '../../types/demo';

function lineSet(lines?: string) {
  const [from, to = from] = (lines ?? '').split('-').map(Number);
  return new Set(from ? Array.from({ length: to - from + 1 }, (_, index) => from + index) : []);
}

export function markedLines(step: DemoStep | undefined, file: DemoFile) {
  if (typeof step?.lines === 'object') return lineSet(step.lines[file.language ?? '']);
  return step?.file === file.name ? lineSet(step.lines) : undefined;
}

export function useWalkthrough(demo: Demo) {
  // Without JavaScript every step and file is on the page; the controls only appear once they work.
  const [ready, setReady] = useState(false);
  const [current, setCurrent] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const files = useRef<Record<string, HTMLDetailsElement | null>>({});
  useEffect(() => setReady(true), []);
  const last = demo.steps.length - 1;

  function show(index: number) {
    setCurrent(index);
    const file = demo.steps[index].file;
    const details = file ? files.current[file] : undefined;
    if (details) details.open = true;
  }

  function select(index: number) {
    setPlaying(false);
    show(index);
  }

  useEffect(() => {
    if (!playing || current === undefined) return undefined;
    const timer = setTimeout(() => (current < last ? show(current + 1) : setPlaying(false)), 1800);
    return () => clearTimeout(timer);
  }, [playing, current]);

  function replay() {
    select(0);
    // With reduced motion, replay only goes back to the first step.
    setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function reset() {
    setPlaying(false);
    setCurrent(undefined);
  }

  const pause = () => setPlaying(false);
  const step = current === undefined ? undefined : demo.steps[current];
  return { ready, current, step, playing, files, last, select, replay, pause, reset };
}

export type Walkthrough = ReturnType<typeof useWalkthrough>;
