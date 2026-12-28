import type { DocsLibrary } from '../../data/docs';

const sketches: Record<DocsLibrary, React.ReactNode> = {
  tinfra: (
    <>
      <path d="M12 58q34-3 68 0l-1 40q-33 2-66-1zM82 78l37-1m-9-6 10 6-10 6M123 57q33 2 66-1l1 43q-34-2-68 0zM192 78h35m-9-6 10 6-10 6" />
      <path d="M232 58c2-10 46-10 46 0s-44 10-46 0v40c2 11 45 10 46 0V58M232 78c3 9 43 9 46 0" />
      <text x="46" y="84">
        test
      </text>
      <text x="156" y="84">
        API
      </text>
      <g className="text-accent">
        <path d="M255 115C213 147 89 145 48 110m1 13-2-14 14 3" />
        <text x="152" y="128" transform="rotate(-3 152 128)">
          a new database
        </text>
      </g>
    </>
  ),
  nestlet: (
    <>
      <path d="M14 50q33-3 66 1l-2 52q-31-2-63 1zM14 66l65-1M87 77l39-1m-9-6 10 6-10 6" />
      <path d="M134 34q70-5 143 1l-2 88q-69 3-140-1z" strokeDasharray="7 6" />
      <path d="M161 62q45-3 91 0l-1 34q-45 2-89-1z" />
      <text x="47" y="92">
        OCI
      </text>
      <text x="206" y="85">
        your code
      </text>
      <g className="text-accent">
        <text x="206" y="24" transform="rotate(-3 206 24)">
          microVM
        </text>
        <text x="206" y="148" transform="rotate(3 206 148)">
          then thrown away
        </text>
      </g>
    </>
  ),
};

export function ProjectSketch({ slug }: { slug: DocsLibrary }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 292 160"
      className="w-full max-w-[250px] justify-self-center font-note text-[21px] text-heading [&_text]:fill-current [&_text]:stroke-none"
      textAnchor="middle"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {sketches[slug]}
    </svg>
  );
}
