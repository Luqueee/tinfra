import { demoLanguage, fileUrl } from '../../lib/demos';
import type { Demo, DemoFile } from '../../types/demo';
import { ExternalLink } from '../shared/external-link';
import { CodeFigure } from './code-block';
import { CodeTabs } from './code-tabs';
import { markedLines, type Walkthrough } from './use-walkthrough';

type SourceProps = { demo: Demo; walk: Walkthrough };

function TabbedSource({ demo, walk }: SourceProps) {
  return (
    <>
      <CodeTabs
        tabs={demo.files.map((file) => ({
          name: file.language ?? '',
          label: file.name,
          source: file.content.trimEnd(),
          language: demoLanguage(file.name),
          marked: markedLines(walk.step, file),
        }))}
      />
      <p>
        On GitHub:
        {demo.files.map((file) => (
          <span key={file.name}>
            {' '}
            <ExternalLink href={fileUrl(demo, file)}>{file.name}</ExternalLink>
          </span>
        ))}
      </p>
    </>
  );
}

function FileDetails({ demo, walk, file, open }: SourceProps & { file: DemoFile; open: boolean }) {
  const url = fileUrl(demo, file);
  return (
    // A shared name keeps one file open at a time, with or without JavaScript.
    <details
      name={`demo-${demo.id}-files`}
      open={open || undefined}
      ref={(element) => {
        walk.files.current[file.name] = element;
      }}
    >
      <summary>{file.name}</summary>
      <CodeFigure
        source={file.content.trimEnd()}
        language={demoLanguage(file.name)}
        label={file.name}
        marked={markedLines(walk.step, file)}
      />
      {url && (
        <p>
          <ExternalLink href={url}>View {file.name} on GitHub</ExternalLink>
        </p>
      )}
    </details>
  );
}

export function DemoSource({ demo, walk }: SourceProps) {
  return (
    <>
      <h4>Source</h4>
      {demo.files.some((file) => file.language) ? (
        <TabbedSource demo={demo} walk={walk} />
      ) : (
        demo.files.map((file, index) => (
          <FileDetails key={file.name} demo={demo} walk={walk} file={file} open={index === 0} />
        ))
      )}
    </>
  );
}
