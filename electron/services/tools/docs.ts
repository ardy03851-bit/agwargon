import fsp from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import { defineTool, ensureDir, humanBytes, pathExists } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pBool = (description: string) => ({ type: 'boolean', description });
const pNum = (description: string) => ({ type: 'number', description });

/* ------------------------------- PDF helpers ------------------------------ */
function wrapLine(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
    } else cur = (cur ? cur + ' ' : '') + w;
  }
  if (cur) lines.push(cur);
  return lines;
}

export const docTools = [
  defineTool({
    name: 'doc_pdf_create', category: 'Documents', risk: 'write', core: true,
    description: 'Create a styled PDF from Markdown-ish text. Supports headings, paragraphs, bullets and page breaks. Returns the file path.',
    params: S({
      path: pStr('Output .pdf path'),
      title: pStr('Document title'),
      content: pStr('Body text (markdown-lite)'),
      pageSize: pStr('A4 | LETTER. Default A4'),
      author: pStr('Author metadata'),
    }, ['path', 'content']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      const pdf = await PDFDocument.create();
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
      const isLetter = String(a.pageSize || 'A4').toUpperCase() === 'LETTER';
      const [W, H] = isLetter ? [612, 792] : [595, 842];
      const margin = 56;
      const maxWidth = W - margin * 2;
      let page = pdf.addPage([W, H]);
      let y = H - margin;
      pdf.setTitle(a.title || path.basename(file, '.pdf'));
      if (a.author) pdf.setAuthor(a.author);

      const ensure = (needed: number) => {
        if (y - needed < margin) { page = pdf.addPage([W, H]); y = H - margin; }
      };
      const draw = (text: string, size: number, isBold: boolean, color = rgb(0.12, 0.13, 0.16), indent = 0) => {
        const f = isBold ? bold : font;
        const maxChars = Math.floor((maxWidth - indent) / (size * 0.5));
        for (const line of wrapLine(text, maxChars)) {
          ensure(size + 6);
          page.drawText(line, { x: margin + indent, y: y - size, size, font: f, color });
          y -= size + 5;
        }
      };

      if (a.title) { draw(String(a.title), 22, true); y -= 8; }
      const lines = String(a.content).split('\n');
      for (const raw of lines) {
        const line = raw.replace(/\r$/, '');
        if (!line.trim()) { y -= 6; continue; }
        if (line.startsWith('### ')) draw(line.slice(4), 11.5, true);
        else if (line.startsWith('## ')) { y -= 4; draw(line.slice(3), 13.5, true); }
        else if (line.startsWith('# ')) { y -= 6; draw(line.slice(2), 17, true); }
        else if (/^[-*] /.test(line)) draw(`•  ${line.slice(2)}`, 10.5, false, rgb(0.16, 0.17, 0.2), 10);
        else if (/^\d+\. /.test(line)) draw(line, 10.5, false, rgb(0.16, 0.17, 0.2), 10);
        else if (line.startsWith('---')) { y -= 6; page.drawLine({ start: { x: margin, y }, end: { x: W - margin, y }, thickness: 0.6, color: rgb(0.8, 0.82, 0.85) }); y -= 10; }
        else draw(line.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`(.+?)`/g, '$1'), 10.5, false);
      }
      const bytes = await pdf.save();
      await ensureDir(path.dirname(file));
      await fsp.writeFile(file, bytes);
      return { path: file, pages: pdf.getPageCount(), bytes: bytes.length, human: humanBytes(bytes.length) };
    },
  }),
  defineTool({
    name: 'doc_pdf_info', category: 'Documents', risk: 'safe',
    description: 'Read PDF metadata: page count, title, author, page sizes.',
    params: S({ path: pStr('PDF file') }, ['path']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      const pdf = await PDFDocument.load(await fsp.readFile(file), { ignoreEncryption: true });
      const st = await fsp.stat(file);
      return {
        path: file, pages: pdf.getPageCount(), title: pdf.getTitle(), author: pdf.getAuthor(),
        subject: pdf.getSubject(), creator: pdf.getCreator(), bytes: st.size, human: humanBytes(st.size),
        pageSizes: pdf.getPages().slice(0, 6).map((p) => ({ w: Math.round(p.getWidth()), h: Math.round(p.getHeight()) })),
      };
    },
  }),
  defineTool({
    name: 'doc_pdf_merge', category: 'Documents', risk: 'write',
    description: 'Merge several PDFs into one document in the given order.',
    params: S({ inputs: { type: 'array', items: { type: 'string' }, description: 'PDF paths' }, output: pStr('Output PDF') }, ['inputs', 'output']),
    async run(a, ctx) {
      const out = await PDFDocument.create();
      let pages = 0;
      for (const input of a.inputs as string[]) {
        const src = await PDFDocument.load(await fsp.readFile(ctx.resolvePath(input)), { ignoreEncryption: true });
        const copied = await out.copyPages(src, src.getPageIndices());
        copied.forEach((p) => out.addPage(p));
        pages += copied.length;
      }
      const bytes = await out.save();
      const dest = ctx.resolvePath(a.output);
      await ensureDir(path.dirname(dest));
      await fsp.writeFile(dest, bytes);
      return { path: dest, pages, bytes: bytes.length };
    },
  }),
  defineTool({
    name: 'doc_pdf_split', category: 'Documents', risk: 'write',
    description: 'Extract a page range from a PDF into a new file (1-based, inclusive).',
    params: S({ path: pStr('Source PDF'), output: pStr('Output PDF'), from: pNum('First page'), to: pNum('Last page') }, ['path', 'output']),
    async run(a, ctx) {
      const src = await PDFDocument.load(await fsp.readFile(ctx.resolvePath(a.path)), { ignoreEncryption: true });
      const total = src.getPageCount();
      const from = Math.max(1, Number(a.from) || 1);
      const to = Math.min(total, Number(a.to) || total);
      if (from > to) throw new Error('Invalid range');
      const out = await PDFDocument.create();
      const indices = Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i);
      const copied = await out.copyPages(src, indices);
      copied.forEach((p) => out.addPage(p));
      const bytes = await out.save();
      const dest = ctx.resolvePath(a.output);
      await ensureDir(path.dirname(dest));
      await fsp.writeFile(dest, bytes);
      return { path: dest, pages: copied.length, range: `${from}-${to}` };
    },
  }),
  defineTool({
    name: 'doc_pdf_extract_text', category: 'Documents', risk: 'safe',
    description: 'Best-effort text extraction from a PDF. Works well on text-based PDFs generated by common tools; scanned PDFs need OCR.',
    params: S({ path: pStr('PDF file'), maxChars: pNum('Character cap, default 20000') }, ['path']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      const raw = await fsp.readFile(file);
      const text = raw.toString('latin1');
      const chunks: string[] = [];
      const streamRe = /stream\r?\n([\s\S]*?)endstream/g;
      let m: RegExpExecArray | null;
      while ((m = streamRe.exec(text)) && chunks.join('').length < (Number(a.maxChars) || 20000) * 2) {
        const body = m[1];
        if (!/(Tj|TJ)/.test(body)) continue;
        const parts: string[] = [];
        const tjRe = /\((?:\\.|[^\\()])*\)/g;
        let t: RegExpExecArray | null;
        while ((t = tjRe.exec(body))) {
          let s = t[0].slice(1, -1)
            .replace(/\\([nrt])/g, (_, c) => (c === 'n' ? '\n' : c === 'r' ? '' : '\t'))
            .replace(/\\([()\\])/g, '$1')
            .replace(/\\[0-7]{1,3}/g, ' ');
          if (s.trim()) parts.push(s);
        }
        if (parts.length) chunks.push(parts.join(' '));
      }
      const out = chunks.join('\n').replace(/[ \t]{2,}/g, ' ').trim();
      return { path: file, characters: out.length, text: out.slice(0, Number(a.maxChars) || 20000), note: out ? undefined : 'No embedded text found — the PDF is likely scanned images.' };
    },
  }),
  defineTool({
    name: 'doc_docx_create', category: 'Documents', risk: 'write', core: true,
    description: 'Create a Word .docx from Markdown-lite content with headings, bullets, numbered lists and bold text.',
    params: S({ path: pStr('Output .docx'), title: pStr('Title'), content: pStr('Markdown-lite body'), author: pStr('Author') }, ['path', 'content']),
    async run(a, ctx) {
      const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('docx');
      const children: any[] = [];
      if (a.title) children.push(new Paragraph({ text: String(a.title), heading: HeadingLevel.TITLE }));
      for (const raw of String(a.content).split('\n')) {
        const line = raw.trimEnd();
        if (!line.trim()) { children.push(new Paragraph('')); continue; }
        const inline = (txt: string) => txt.split(/(\*\*.+?\*\*)/g).filter(Boolean).map((part) =>
          part.startsWith('**') && part.endsWith('**')
            ? new TextRun({ text: part.slice(2, -2), bold: true })
            : new TextRun(part));
        if (line.startsWith('### ')) children.push(new Paragraph({ children: inline(line.slice(4)), heading: HeadingLevel.HEADING_3 }));
        else if (line.startsWith('## ')) children.push(new Paragraph({ children: inline(line.slice(3)), heading: HeadingLevel.HEADING_2 }));
        else if (line.startsWith('# ')) children.push(new Paragraph({ children: inline(line.slice(2)), heading: HeadingLevel.HEADING_1 }));
        else if (/^[-*] /.test(line)) children.push(new Paragraph({ children: inline(line.slice(2)), bullet: { level: 0 } }));
        else if (/^\d+\. /.test(line)) children.push(new Paragraph({ children: inline(line.replace(/^\d+\.\s*/, '')), numbering: undefined }));
        else children.push(new Paragraph({ children: inline(line) }));
      }
      const doc = new Document({
        creator: a.author || 'AGwargon',
        title: a.title || path.basename(a.path, '.docx'),
        sections: [{ children }],
      });
      const buf = await Packer.toBuffer(doc);
      const file = ctx.resolvePath(a.path);
      await ensureDir(path.dirname(file));
      await fsp.writeFile(file, buf);
      return { path: file, bytes: buf.length, human: humanBytes(buf.length) };
    },
  }),
  defineTool({
    name: 'doc_docx_read', category: 'Documents', risk: 'safe',
    description: 'Extract plain text from a .docx file, preserving paragraph breaks.',
    params: S({ path: pStr('.docx file'), maxChars: pNum('Character cap') }, ['path']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      const zip = await JSZip.loadAsync(await fsp.readFile(file));
      const doc = zip.file('word/document.xml');
      if (!doc) throw new Error('Not a valid .docx file');
      let xml = await doc.async('string');
      xml = xml.replace(/<w:p[ >]/g, '\n<w:p ').replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n');
      let text = xml.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
      text = text.replace(/\n{3,}/g, '\n\n').trim();
      const max = Number(a.maxChars) || 30000;
      return { path: file, characters: text.length, text: text.slice(0, max) };
    },
  }),
  defineTool({
    name: 'doc_xlsx_create', category: 'Documents', risk: 'write', core: true,
    description: 'Create an Excel .xlsx workbook from rows (array of arrays) or objects, with header styling and auto column widths.',
    params: S({
      path: pStr('Output .xlsx'),
      sheetName: pStr('Sheet name. Default Sheet1'),
      rows: { type: 'array', description: 'Rows: array of arrays, or array of objects', items: {} },
      headers: { type: 'array', items: { type: 'string' }, description: 'Explicit headers (optional)' },
      autoWidth: pBool('Auto-size columns. Default true.'),
    }, ['path', 'rows']),
    async run(a, ctx) {
      const ExcelJS = (await import('exceljs')).default ?? (await import('exceljs'));
      const wb = new (ExcelJS as any).Workbook();
      const ws = wb.addWorksheet(String(a.sheetName || 'Sheet1'));
      let rows: any[] = Array.isArray(a.rows) ? a.rows : [];
      let headers = (a.headers as string[] | undefined) || [];
      if (rows.length && !Array.isArray(rows[0])) {
        if (!headers.length) headers = Object.keys(rows[0]);
        rows = rows.map((r) => headers.map((h) => r[h] ?? ''));
      }
      if (headers.length) {
        ws.addRow(headers);
        ws.getRow(1).font = { bold: true, color: { argb: 'FFE8ECF2' } };
        ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B1F26' } };
      }
      for (const r of rows) ws.addRow(Array.isArray(r) ? r : [r]);
      if (a.autoWidth !== false) {
        ws.columns.forEach((col: any, i: number) => {
          let width = headers[i]?.length ?? 10;
          col.eachCell?.({ includeEmpty: false }, (cell: any) => {
            const len = String(cell.value ?? '').length;
            if (len > width) width = Math.min(len, 60);
          });
          col.width = width + 3;
        });
      }
      const buf = await wb.xlsx.writeBuffer();
      const file = ctx.resolvePath(a.path);
      await ensureDir(path.dirname(file));
      await fsp.writeFile(file, Buffer.from(buf));
      return { path: file, rows: rows.length, bytes: Buffer.from(buf).length };
    },
  }),
  defineTool({
    name: 'doc_xlsx_read', category: 'Documents', risk: 'safe',
    description: 'Read an Excel workbook into JSON rows per sheet.',
    params: S({ path: pStr('.xlsx file'), sheet: pStr('Sheet name (optional)'), maxRows: pNum('Row cap, default 500') }, ['path']),
    async run(a, ctx) {
      const ExcelJS = (await import('exceljs')).default ?? (await import('exceljs'));
      const wb = new (ExcelJS as any).Workbook();
      await wb.xlsx.readFile(ctx.resolvePath(a.path));
      const max = Number(a.maxRows) || 500;
      const out: Record<string, any[]> = {};
      wb.eachSheet((ws: any) => {
        if (a.sheet && ws.name !== a.sheet) return;
        const rows: any[] = [];
        let headers: string[] = [];
        ws.eachRow((row: any, i: number) => {
          if (i === 1) { headers = row.values.slice(1).map((v: any) => String(v ?? '')); return; }
          if (rows.length >= max) return;
          const values = row.values.slice(1);
          rows.push(Object.fromEntries(headers.map((h, idx) => [h || `col${idx + 1}`, values[idx] ?? null])));
        });
        out[ws.name] = rows;
      });
      return { path: a.path, sheets: Object.keys(out), data: out };
    },
  }),
  defineTool({
    name: 'doc_csv_to_json', category: 'Documents', risk: 'safe',
    description: 'Parse a CSV file into JSON rows, with configurable delimiter.',
    params: S({ path: pStr('CSV file'), delimiter: pStr('Delimiter, default comma'), limit: pNum('Row cap') }, ['path']),
    async run(a, ctx) {
      const text = await fsp.readFile(ctx.resolvePath(a.path), 'utf8');
      const delim = a.delimiter || ',';
      const rows = parseCsv(text, delim);
      if (!rows.length) return { rows: [] };
      const headers = rows[0];
      const limit = Number(a.limit) || 2000;
      const data = rows.slice(1, limit + 1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
      return { headers, count: data.length, rows: data };
    },
  }),
  defineTool({
    name: 'doc_json_to_csv', category: 'Documents', risk: 'write',
    description: 'Write JSON rows (array of objects) to a CSV file.',
    params: S({ path: pStr('Output CSV'), rows: { type: 'array', items: { type: 'object' } }, headers: { type: 'array', items: { type: 'string' } } }, ['path', 'rows']),
    async run(a, ctx) {
      const rows = a.rows as any[];
      const headers = (a.headers as string[]) || [...new Set(rows.flatMap((r) => Object.keys(r)))];
      const esc = (v: any) => {
        const s = v == null ? '' : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const csv = [headers.map(esc).join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
      const file = ctx.resolvePath(a.path);
      await ensureDir(path.dirname(file));
      await fsp.writeFile(file, csv, 'utf8');
      return { path: file, rows: rows.length, bytes: Buffer.byteLength(csv) };
    },
  }),
  defineTool({
    name: 'doc_markdown_to_html', category: 'Documents', risk: 'write',
    description: 'Convert Markdown to a standalone, styled HTML document.',
    params: S({ markdown: pStr('Markdown source'), output: pStr('Optional output .html path'), title: pStr('Document title') }, ['markdown']),
    async run(a, ctx) {
      const { marked } = await import('marked');
      const body = await marked.parse(String(a.markdown), { async: true });
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${a.title || 'Document'}</title><style>body{max-width:760px;margin:48px auto;padding:0 24px;font-family:ui-sans-serif,system-ui,sans-serif;line-height:1.7;color:#1c2027;background:#fff}pre{background:#f5f6f8;padding:14px;border-radius:8px;overflow:auto}code{font-family:ui-monospace,monospace;font-size:.9em}h1,h2,h3{letter-spacing:-.02em;line-height:1.25}table{border-collapse:collapse;width:100%}td,th{border:1px solid #dfe3e9;padding:6px 10px;text-align:left}blockquote{border-left:3px solid #d0d5dd;margin-left:0;padding-left:16px;color:#555}</style></head><body>${body}</body></html>`;
      if (a.output) {
        const file = ctx.resolvePath(a.output);
        await ensureDir(path.dirname(file));
        await fsp.writeFile(file, html, 'utf8');
        return { path: file, bytes: Buffer.byteLength(html) };
      }
      return { html };
    },
  }),
  defineTool({
    name: 'doc_text_extract', category: 'Documents', risk: 'safe',
    description: 'Extract readable text from HTML, XML, JSON, logs or markdown files.',
    params: S({ path: pStr('File'), maxChars: pNum('Cap, default 20000') }, ['path']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      let text = await fsp.readFile(file, 'utf8');
      if (/\.(html?|xhtml)$/i.test(file)) {
        text = text
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
          .replace(/[ \t]{2,}/g, ' ')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }
      return { path: file, characters: text.length, text: text.slice(0, Number(a.maxChars) || 20000) };
    },
  }),
  defineTool({
    name: 'doc_markdown_toc', category: 'Documents', risk: 'safe',
    description: 'Generate a table of contents from Markdown headings with anchor links.',
    params: S({ markdown: pStr('Markdown source') }, ['markdown']),
    async run(a) {
      const lines = String(a.markdown).split('\n');
      const items: string[] = [];
      for (const line of lines) {
        const m = line.match(/^(#{1,4})\s+(.+)$/);
        if (m) {
          const level = m[1].length;
          const title = m[2].trim();
          const anchor = title.toLowerCase().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-');
          items.push(`${'  '.repeat(level - 1)}- [${title}](#${anchor})`);
        }
      }
      return { toc: items.join('\n'), headings: items.length };
    },
  }),
];

function parseCsv(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v !== ''));
}
