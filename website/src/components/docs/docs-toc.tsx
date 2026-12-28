import { useEffect, useState } from 'react';
import type { BlogHeading } from '../blog/blog-content';

function useActiveHeading(headings: BlogHeading[]) {
  const [active, setActive] = useState<string | undefined>(headings[0]?.id);
  useEffect(() => {
    const above = ({ id }: BlogHeading) =>
      (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < 140;
    const follow = () => {
      const end =
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const current = end ? headings.at(-1) : (headings.filter(above).at(-1) ?? headings[0]);
      setActive(current?.id);
    };
    follow();
    window.addEventListener('scroll', follow, { passive: true });
    return () => window.removeEventListener('scroll', follow);
  }, [headings]);
  return active;
}

export function DocsToc({ toc }: { toc: BlogHeading[] }) {
  const active = useActiveHeading(toc);
  if (!toc.length) return null;
  return (
    <nav aria-label="On this page" className="docs-toc">
      <h2>On this page</h2>
      <ul>
        {toc.map((item) => (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              className={item.depth > 2 ? 'docs-sub' : undefined}
              aria-current={item.id === active ? 'location' : undefined}
            >
              {item.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
