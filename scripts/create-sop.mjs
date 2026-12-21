import { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun, Table, TableRow, TableCell, WidthType, Header, Footer, PageNumber, AlignmentType, ExternalHyperlink } from 'docx';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync('docs/SOP.md', 'utf8').split(/\r?\n/);
const children = [];
const headings = [];
for (const line of source) {
  if (line.startsWith('## ')) headings.push(line.slice(3));
}
const clean = (text) => text.replace(/\*\*/g, '').replace(/`/g, '');
function textParagraph(text, options = {}) {
  return new Paragraph({ children: [new TextRun({ text: clean(text), ...options })], spacing: { after: 120, line: 280 } });
}
children.push(new Paragraph({ text: 'RELEASEDESK', heading: HeadingLevel.TITLE }));
children.push(new Paragraph({ text: 'Frontend CI/CD | Standard Operating Procedure', heading: HeadingLevel.SUBTITLE }));
children.push(textParagraph('GitHub Actions: development and test | Jenkins: production'));
children.push(textParagraph('Version 1.1 | Updated 17 November 2026 | Reference implementation'));
children.push(textParagraph('Account-specific credentials and infrastructure must be configured before remote delivery. Setup illustrations are labeled; they are not evidence of live deployments.'));
children.push(new Paragraph({ text: 'Contents', heading: HeadingLevel.HEADING_1, pageBreakBefore: true }));
for (const heading of headings) children.push(textParagraph(heading));
let inCode = false;
let tableLines = [];
const flushTable = () => {
  if (!tableLines.length) return;
  const rows = tableLines.filter((line) => !/^\|[\s:|-]+\|$/.test(line)).map((line, rowIndex) => new TableRow({
    tableHeader: rowIndex === 0,
    children: line.split('|').slice(1, -1).map((cell) => new TableCell({
      children: [textParagraph(cell.trim(), { bold: rowIndex === 0, size: 19 })],
      shading: { fill: rowIndex === 0 ? 'E6F1EB' : 'FFFFFF' },
      margins: { top: 90, bottom: 90, left: 100, right: 100 },
    })),
  }));
  children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
  children.push(textParagraph(''));
  tableLines = [];
};
for (const line of source) {
  if (line.startsWith('```')) { flushTable(); inCode = !inCode; continue; }
  if (inCode) {
    children.push(new Paragraph({ children: [new TextRun({ text: line || ' ', font: 'Consolas', size: 16 })], spacing: { after: 0, line: 220 }, shading: { fill: 'F0F3F5' }, keepNext: false }));
    continue;
  }
  if (line.startsWith('|')) { tableLines.push(line); continue; }
  flushTable();
  if (!line.trim()) continue;
  if (line.startsWith('# ')) continue;
  const heading = /^(#{2,4}) (.+)$/.exec(line);
  if (heading) {
    children.push(new Paragraph({ text: clean(heading[2]), heading: heading[1].length === 2 ? HeadingLevel.HEADING_1 : heading[1].length === 3 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3, pageBreakBefore: heading[1].length === 2, spacing: { before: 240, after: 160 } }));
    continue;
  }
  const image = /^!\[(.+)\]\((.+)\)$/.exec(line);
  if (image) {
    const data = readFileSync(resolve('docs', image[2]));
    const pixelWidth = data.readUInt32BE(16);
    const pixelHeight = data.readUInt32BE(20);
    const scale = Math.min(620 / pixelWidth, 660 / pixelHeight);
    children.push(new Paragraph({ children: [new ImageRun({ type: 'png', data, transformation: { width: Math.round(pixelWidth * scale), height: Math.round(pixelHeight * scale) }, altText: { title: image[1], description: image[1], name: image[1] } })], alignment: AlignmentType.CENTER, spacing: { before: 160, after: 120 } }));
    children.push(textParagraph(image[1], { italics: true, size: 19, color: '61747D' }));
    continue;
  }
  if (line.startsWith('- ')) {
    children.push(new Paragraph({ children: [new TextRun(clean(line.slice(2)))], bullet: { level: 0 }, spacing: { after: 100 } }));
    continue;
  }
  if (/^https:\/\//.test(line)) {
    children.push(new Paragraph({ children: [new ExternalHyperlink({ children: [new TextRun({ text: line, style: 'Hyperlink', size: 19 })], link: line })], spacing: { after: 100 } }));
    continue;
  }
  children.push(textParagraph(line));
}
flushTable();
const doc = new Document({
  creator: 'ReleaseDesk project', title: 'ReleaseDesk Frontend CI/CD SOP', description: 'Illustrated GitHub Actions and Jenkins delivery procedure',
  styles: {
    default: { document: { run: { font: 'Calibri', size: 22, color: '263740' } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 32, bold: true, color: '146C51' }, paragraph: { keepNext: true } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 26, bold: true, color: '263740' }, paragraph: { keepNext: true } },
    ],
  },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 900, bottom: 900, left: 900, right: 900 } } },
    headers: { default: new Header({ children: [textParagraph('RELEASEDESK / FRONTEND DELIVERY SOP', { size: 17, color: '61747D' })] }) },
    footers: { default: new Footer({ children: [new Paragraph({ children: [new TextRun({ text: 'Reference implementation | Page ', size: 17 }), new TextRun({ children: [PageNumber.CURRENT], size: 17 })], alignment: AlignmentType.RIGHT })] }) },
    children,
  }],
});
const buffer = await Packer.toBuffer(doc);
writeFileSync('docs/ReleaseDesk-CI-CD-SOP.docx', buffer);
console.log(`Created docs/ReleaseDesk-CI-CD-SOP.docx (${Math.round(buffer.length / 1024)} KB; ${headings.length} procedure sections).`);