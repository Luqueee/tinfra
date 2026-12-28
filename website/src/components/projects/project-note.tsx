import type { DocsLibrary } from '../../data/docs';

const projectNotes = {
  tinfra: (
    <span className="ml-6 inline-flex -rotate-2 items-center gap-2 max-[420px]:ml-3 max-[420px]:flex">
      <svg viewBox="0 0 24 24" className="w-5">
        <path d="M17 3 3 4 2 21 20 20 19 11M6 11l5 5Q17 5 23 2" />
      </svg>
      real databases, no mocks
    </span>
  ),
  nestlet: (
    <span className="ml-14 flex w-fit rotate-1 items-end gap-2 pb-1 max-[420px]:ml-4">
      <svg viewBox="0 0 54 37" className="w-12 self-start">
        <path d="M52 29Q6 35 7 2M1 13 7 2 16 12" />
      </svg>
      a fresh VM for every run
    </span>
  ),
};

export function ProjectNote({ slug }: { slug: DocsLibrary }) {
  return (
    <span className="align-middle font-note text-[23px] font-semibold leading-[1.4] text-accent [&_svg]:fill-none [&_svg]:stroke-current [&_svg]:stroke-[1.8] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]">
      {projectNotes[slug]}
    </span>
  );
}
