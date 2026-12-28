// The first screen of /projects/nestlet, as Markdown so the page and its Markdown copy share it.
import python from '../../content/examples/nestlet/run-command/main.py.txt?raw';
import go from '../../content/examples/nestlet/run-command/main.go.txt?raw';
import cli from '../../content/examples/nestlet/run-command/main.sh.txt?raw';
import typescript from '../../content/examples/nestlet/run-command/main.mts.txt?raw';

const fence = (language: string, tab: string, title: string, source: string) =>
  `\`\`\`\`${language}${title && ` title="${title}"`} tab="${tab}"\n${source.trimEnd()}\n\`\`\`\``;

export const nestletIntro = `**Disposable Linux machines, from your code.**

Nestlet starts a Linux microVM with its own kernel, runs your commands in it and throws it away. It is experimental and makes no promise of isolating hostile code.

${fence('ts', 'TypeScript', 'main.mts', typescript)}

${fence('py', 'Python', 'main.py', python)}

${fence('go', 'Go', 'main.go', go)}

${fence('sh', 'CLI', 'main.sh', cli)}

Install the SDK for your language, or the CLI:

${fence('sh', 'TypeScript', '', 'npm install nestlet        # Node.js 24 to run the .mts example')}

${fence('sh', 'Python', '', 'pip install nestlet        # Python 3.11 or later')}

${fence('sh', 'Go', '', 'go get github.com/Luqueee/nestlet/sdks/go/src        # Go 1.26 or later')}

${fence('sh', 'CLI', '', 'curl -fsSL https://github.com/Luqueee/nestlet/releases/latest/download/install.sh | sh\nnestlet daemon install --user        # Linux')}

- **Linux x86-64 with KVM:** the SDKs run machines inside your process, with no daemon. The CLI uses a local host.
- **macOS on Apple silicon:** needs the Nestlet host. No snapshots, forks or shared directories; tested on one Mac.
- **Windows x86-64:** needs the Nestlet host, with the TypeScript SDK or the CLI. Tested on Windows Server in a virtual machine only.

[Check your computer](/docs/nestlet/compatibility) before you install.
`;
