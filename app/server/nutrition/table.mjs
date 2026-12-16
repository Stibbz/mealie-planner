import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';

export function parseSheetXml(sheetXml, shared) {
  const rows = [];
  for (const [, rowBody] of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const m of rowBody.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = m[1] ?? '', body = m[2] ?? '';
      const ref = /r="([A-Z]+)\d+"/.exec(attrs)?.[1];
      const col = ref ? [...ref].reduce((a, ch) => a * 26 + (ch.charCodeAt(0) - 64), 0) - 1 : cells.length;
      const type = /t="([^"]+)"/.exec(attrs)?.[1];
      let v;
      if (type === 'inlineStr') {
        v = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('');
      } else {
        v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '';
        if (type === 's') v = shared[Number(v)] ?? '';
      }
      cells[col] = unesc(v);
    }
    rows.push(cells);
  }
  return rows;
}

export function parseSharedStrings(xml) {
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map(m =>
    m[1] == null ? '' : unesc([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''))
  );
}

function unesc(s) {
  return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&amp;/g, '&');
}

export function parseCsv(text) {
  const delim = (text.split('\n')[0].match(/;/g)?.length ?? 0)
              > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

const DATA_RE = /\.(xlsx|xls|csv|tsv|txt)$/i;
const ZIP_DATA_RE = /\.(xlsx|xls|csv|tsv)$/i;

export function zipMembers(path) {
  return execFileSync('unzip', ['-Z1', path], { maxBuffer: 1 << 28 })
    .toString('utf8').split('\n').filter(Boolean);
}

export function extractFromZip(path, destDir) {
  const members = zipMembers(path);
  if (members.some(m => /^(\/|.*\.\.\/)/.test(m)))
    throw new Error(`refusing ${path}: archive contains absolute or traversing paths`);
  const data = members.filter(m => ZIP_DATA_RE.test(m) && !/__MACOSX|\/\._/.test(m));
  if (!data.length)
    throw new Error(`no spreadsheet inside ${path}. Contains: ${members.slice(0, 20).join(', ')}`);
  const prefer = data.filter(m => /\.(xlsx|xls)$/i.test(m));
  const pick = (prefer.length ? prefer : data)
    .sort((a, b) => (/nevo/i.test(b) ? 1 : 0) - (/nevo/i.test(a) ? 1 : 0))[0];
  if (data.length > 1)
    console.warn(`note: archive holds ${data.length} spreadsheets, using ${pick}`);
  mkdirSync(destDir, { recursive: true });
  execFileSync('unzip', ['-o', '-j', path, pick, '-d', destDir], { stdio: 'pipe' });
  const out = join(destDir, basename(pick));
  if (!existsSync(out)) throw new Error(`extraction of ${pick} produced nothing`);
  console.warn(`extracted ${pick} -> ${out}`);
  return out;
}

export function readTable(path, sheet = 1) {
  if (!existsSync(path)) throw new Error(`file does not exist: ${path}`);
  if (/\.zip$/i.test(path)) {
    const dest = join(dirname(path), basename(path).replace(/\.zip$/i, '') + '-extracted');
    return readTable(extractFromZip(path, dest), sheet);
  }
  const st = statSync(path);
  if (st.isDirectory()) throw new Error(`path is a directory, not a file: ${path}`);
  if (st.size === 0) throw new Error(`file is empty (0 bytes): ${path}`);

  if (/\.(csv|tsv|txt)$/i.test(path)) return parseCsv(readFileSync(path, 'utf8'));

  const magic = readFileSync(path).subarray(0, 4);
  if (!(magic[0] === 0x50 && magic[1] === 0x4b)) {
    const head = readFileSync(path, 'utf8').slice(0, 200);
    if (/[,;\t]/.test(head.split('\n')[0] ?? '')) {
      console.warn(`note: ${path} is not a zip but looks delimited; parsing as CSV`);
      return parseCsv(readFileSync(path, 'utf8'));
    }
    throw new Error(`not an .xlsx (no PK zip header) and not delimited text: ${path}`);
  }

  let names;
  try {
    names = execFileSync('unzip', ['-Z1', path], { maxBuffer: 1 << 28 }).toString('utf8').split('\n');
  } catch (e) {
    throw new Error(`cannot read ${path} as a zip archive: ${e.message}`);
  }
  const sheets = names.filter(n => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort();
  if (!sheets.length) {
    throw new Error(`no worksheets inside ${path}. Archive contains: ${names.filter(Boolean).slice(0, 15).join(', ')}`);
  }

  const unz = a => execFileSync('unzip', ['-p', path, a], { maxBuffer: 1 << 30 }).toString('utf8');
  let shared = [];
  if (names.includes('xl/sharedStrings.xml')) shared = parseSharedStrings(unz('xl/sharedStrings.xml'));

  const want = `xl/worksheets/sheet${sheet}.xml`;
  const pick = names.includes(want) ? want : sheets[0];
  if (sheets.length > 1) console.warn(`note: ${sheets.length} worksheets, reading ${pick} (pass a sheet number to change)`);
  return parseSheetXml(unz(pick), shared);
}
