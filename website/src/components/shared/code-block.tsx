import { Children, isValidElement, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import hljs from 'highlight.js/lib/common';

// Project-owned adaptation of shadcn/ui Code Block's header/action pattern.
// Keep highlight.js here; this is not the installed shadcn component.
// Reference: https://ui.shadcn.com/docs/components/base/code-block
export function useCopyCode(code: string) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setCopyFailed(false);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopyFailed(true);
      setCopied(false);
    }
  }

  return { copied, copyFailed, copyCode };
}

type CaptionProps = { language?: string; copied: boolean; copyCode: () => void };

function CodeCaption({ language, copied, copyCode }: CaptionProps) {
  return (
    <figcaption className="flex min-h-[40px] items-center justify-between border-b border-line bg-white/[.025] px-[16px] text-[10px] tracking-[.08em] text-muted uppercase">
      <span>{language ?? 'Code'}</span>
      <button
        type="button"
        onClick={copyCode}
        className="inline-flex cursor-pointer items-center gap-[6px] px-[3px] py-[7px] text-[10px] tracking-normal text-muted normal-case transition-colors hover:text-heading"
        aria-label={copied ? 'Code copied' : 'Copy code'}
      >
        {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </figcaption>
  );
}

function highlightCode(code: string, language?: string) {
  if (language && hljs.getLanguage(language)) {
    return { language, html: hljs.highlight(code, { language }).value };
  }
  return { language: undefined, html: hljs.highlightAuto(code).value };
}

function CodeBody({ language, html }: ReturnType<typeof highlightCode>) {
  return (
    <pre
      tabIndex={0}
      className="m-0 overflow-x-auto px-[17px] py-[15px] text-[12px] leading-[1.8] focus-visible:outline-offset-[-2px] max-[641px]:px-[13px] max-[641px]:text-[11px]"
    >
      <code
        className={`font-[family-name:monospace] ${language ? `language-${language}` : ''}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </pre>
  );
}

function copyStatus(copied: boolean, failed: boolean) {
  if (failed) return 'Unable to copy code.';
  return copied ? 'Code copied to clipboard.' : '';
}

function CodeBlock({ className, code }: { className?: string; code: string }) {
  const rawCode = code.replace(/\n$/, '');
  const highlighted = highlightCode(rawCode, /language-([\w-]+)/.exec(className ?? '')?.[1]);
  const { copied, copyFailed, copyCode } = useCopyCode(rawCode);

  return (
    <figure className="code-block my-[25px] overflow-hidden rounded-[10px] border border-line bg-[#202123]">
      <CodeCaption language={highlighted.language} copied={copied} copyCode={copyCode} />
      <CodeBody {...highlighted} />
      <span className="sr-only" aria-live="polite">
        {copyStatus(copied, copyFailed)}
      </span>
    </figure>
  );
}

export function MarkdownPre({ children }: { children?: ReactNode }) {
  const child = Children.toArray(children)[0];
  if (!isValidElement<{ children?: ReactNode; className?: string }>(child)) {
    return <pre>{children}</pre>;
  }
  const code = Children.toArray(child.props.children)
    .filter((part) => typeof part === 'string')
    .join('');
  return <CodeBlock className={child.props.className} code={code} />;
}
