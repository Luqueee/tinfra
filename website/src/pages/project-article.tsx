import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Link } from '../components/shared/link';
import { MarkdownPre } from '../components/shared/code-block';
import { ExternalLink } from '../components/shared/external-link';
import { BackLink, Eyebrow, Lead, PageContent, PageHeading } from '../components/shared/page';
import { BlogMarkdown, getBlogHeadings, type BlogHeading } from '../components/blog/blog-content';
import { DocsPre } from '../components/docs/code-block';
import { DocsDiv, remarkCodeTabs } from '../components/docs/code-tabs';
import { nestletIntro } from '../data/nestlet-intro';
import { ProjectNote } from '../components/projects/project-note';
import { ProjectSketch } from '../components/projects/project-sketch';
import { NestletArticleDiagram } from '../components/diagrams/nestlet/article-diagram';
import { articles } from '../data/articles';
import type { Project } from '../data/projects';
import { nestletDiagramSources } from '../data/nestlet-diagram-sources';

const diagramMarker = /^\[nestlet-diagram:([a-z]+)\]$/;

function isKind(key: string): key is keyof typeof nestletDiagramSources {
  return Object.hasOwn(nestletDiagramSources, key);
}

function ProjectParagraph({ children }: { children?: ReactNode }) {
  const [, kind = ''] = (typeof children === 'string' && diagramMarker.exec(children)) || [];
  if (isKind(kind)) return <NestletArticleDiagram kind={kind} />;
  return <p>{children}</p>;
}

const markdownComponents = {
  a: ({ href, children }) =>
    href?.startsWith('/') ? (
      <Link to={href} viewTransition>
        {children}
      </Link>
    ) : (
      <ExternalLink href={href}>{children}</ExternalLink>
    ),
  pre: MarkdownPre,
  p: ({ children }) => <ProjectParagraph>{children}</ProjectParagraph>,
} satisfies Components;

export const linkRowClasses = `mb-[48px] flex gap-[22px] text-[12px] font-bold
          [&_a]:relative [&_a]:inline-flex [&_a]:items-center [&_a]:gap-[5px] [&_a]:text-heading [&_a:hover]:text-accent [&_svg]:text-accent
          motion-safe:[&_a]:[transition:color_.2s_ease,transform_.25s_cubic-bezier(.22,1,.36,1),scale_.12s_ease] motion-safe:[&_a:active]:scale-[.97]
          motion-safe:[&_a]:after:absolute motion-safe:[&_a]:after:inset-x-0 motion-safe:[&_a]:after:bottom-[-4px] motion-safe:[&_a]:after:h-px motion-safe:[&_a]:after:bg-current motion-safe:[&_a]:after:content-['']
          motion-safe:[&_a]:after:origin-right motion-safe:[&_a]:after:scale-x-0 motion-safe:[&_a]:after:transition-transform motion-safe:[&_a]:after:duration-250 motion-safe:[&_a]:after:ease-editorial
          motion-safe:[&_a:is(:hover,:focus-visible)]:after:origin-left motion-safe:[&_a:is(:hover,:focus-visible)]:after:scale-x-100
          motion-safe:[&_svg]:transition-transform motion-safe:[&_svg]:duration-300 motion-safe:[&_svg]:ease-[ease]
          motion-safe:[&_a:is(:hover,:focus-visible)_svg]:translate-x-px motion-safe:[&_a:is(:hover,:focus-visible)_svg]:-translate-y-px`;

export const articleClasses = `border-t border-line pt-[2px] text-[15px] leading-[1.9]
          [&_h2]:mt-[42px] [&_h2]:mb-[14px] [&_h2]:font-heading [&_h2]:text-[22px] [&_h2]:font-bold [&_h2]:leading-[1.45] [&_h2]:tracking-[-.04em] [&_h2]:text-heading
          [&_ul]:my-[20px] [&_ul]:list-disc [&_ul]:pl-[24px] [&_li]:my-[6px] [&_li]:pl-[4px]
          [&>p]:m-0 [&>p]:mb-[20px] [&>p]:text-foreground [&_strong]:font-bold [&_strong]:text-heading [&_em]:italic [&_em]:text-heading
          [&_a]:text-heading [&_a]:underline [&_a]:decoration-accent [&_a]:underline-offset-[4px] [&_a:hover]:text-accent
          [&_code:not(pre_code)]:rounded-[4px] [&_code:not(pre_code)]:bg-soft [&_code:not(pre_code)]:px-[5px] [&_code:not(pre_code)]:py-[2px] [&_code:not(pre_code)]:font-[family-name:monospace] [&_code:not(pre_code)]:text-[.9em] [&_code:not(pre_code)]:text-heading`;

function ProjectLinks({ project }: { project: Project }) {
  return (
    <div className={`${linkRowClasses} !mb-0 flex-wrap`}>
      <Link to="/docs/nestlet/first-machine">
        Get started <ArrowRight size={14} />
      </Link>
      <Link to="/docs/nestlet/guides/run-command">
        Examples <ArrowRight size={14} />
      </Link>
      <Link to="/docs/nestlet">
        Docs <ArrowRight size={14} />
      </Link>
      <ExternalLink href={project.repository}>
        GitHub <ArrowUpRight size={14} />
      </ExternalLink>
    </div>
  );
}

function ProjectHeader({ project }: { project: Project }) {
  return (
    <header className="mb-9 grid items-center gap-x-8 gap-y-6 min-[800px]:grid-cols-[1fr_28%]">
      <div>
        <Eyebrow>{project.kind}</Eyebrow>
        <PageHeading>{project.name}</PageHeading>
        <div className="mb-3">
          <ProjectNote slug={project.slug} />
        </div>
        <Lead className="mb-[20px]">{project.description}</Lead>
        <ProjectLinks project={project} />
      </div>
      <ProjectSketch slug={project.slug} />
    </header>
  );
}

function QuickLook() {
  return (
    <section aria-label="Quick look" className="docs-code mb-9">
      <BlogMarkdown
        content={nestletIntro}
        headings={[]}
        plugins={[remarkCodeTabs]}
        overrides={{ pre: DocsPre, div: DocsDiv }}
        className={`${articleClasses} [&_.docs-tabset]:mb-[28px] [&_pre]:max-h-[340px] [&_pre]:overflow-auto [&>p:first-child]:font-heading [&>p:first-child]:mt-[22px] [&>p:first-child]:text-[22px] [&>p:first-child]:leading-[1.35]`}
      />
    </section>
  );
}

function Contents({ headings }: { headings: BlogHeading[] }) {
  return (
    <details className="border-t border-line py-3">
      <summary className="w-fit cursor-pointer font-note text-[23px] text-accent">
        On this page
      </summary>
      <nav aria-label="On this page">
        <ol className="mt-3 mb-2 ml-6 list-decimal space-y-2 text-sm text-muted marker:text-accent">
          {headings.map((heading) => (
            <li key={heading.id}>
              <a href={`#${heading.id}`} className="hover:text-heading hover:underline">
                {heading.text}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </details>
  );
}

export function ProjectArticle({ project }: { project: Project }) {
  const content = articles[project.slug];
  const headings = getBlogHeadings(content);
  const ids = new Map(headings.map(({ line, id }) => [line, id]));
  const components: Components = {
    ...markdownComponents,
    h2: ({ children, node }) => <h2 id={ids.get(node?.position?.start.line ?? 0)}>{children}</h2>,
  };
  return (
    <PageContent className="notebook mt-14 max-[641px]:mt-9">
      <Link
        to={project.website}
        className="group mb-[45px] inline-flex items-center gap-[8px] text-[12px] font-semibold text-muted hover:text-accent"
        viewTransition
      >
        <ArrowRight
          size={14}
          className="rotate-180 motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[ease] motion-safe:group-hover:-translate-x-px motion-safe:group-focus-visible:-translate-x-px"
        />
        {project.name} docs
      </Link>
      <ProjectHeader project={project} />
      <QuickLook />
      <Contents headings={headings} />
      <article className={`project-prose ${articleClasses}`}>
        <ReactMarkdown components={components}>{content}</ReactMarkdown>
      </article>
      <BackLink to={project.website} className="mt-[26px] mb-[110px]">
        Back to the {project.name} docs
      </BackLink>
    </PageContent>
  );
}
