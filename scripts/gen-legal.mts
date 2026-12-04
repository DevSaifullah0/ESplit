// Writes the public pages site/privacy.md and site/terms.md (GitHub Pages)
// from src/legal/documents.ts, the copy the app shows. Run: npm run legal
import { writeFileSync } from 'node:fs';
import { privacyPolicy, termsOfService, type LegalBlock, type LegalDoc } from '../src/legal/documents.ts';

const block = (b: LegalBlock) => (typeof b === 'string' ? b : b.list.map(i => `- ${i}`).join('\n'));

function toMarkdown(d: LegalDoc, permalink: string): string {
  return [
    `---\ntitle: ESplit ${d.title}\npermalink: ${permalink}\n---`,
    `# ESplit ${d.title}`,
    `**Effective date:** ${d.effective}`,
    ...d.intro.map(block),
    ...d.sections.flatMap(s => [`## ${s.heading}`, ...s.blocks.map(block)]),
    '',
  ].join('\n\n');
}

writeFileSync(new URL('../site/privacy.md', import.meta.url), toMarkdown(privacyPolicy, '/privacy/'));
writeFileSync(new URL('../site/terms.md', import.meta.url), toMarkdown(termsOfService, '/terms/'));
console.log('Wrote site/privacy.md and site/terms.md');
