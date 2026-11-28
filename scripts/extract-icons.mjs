// Statically read Vue's compiled SVG literals. Never execute downloaded code.
import { parse } from 'acorn';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
const file = 'research/home.js';
const source = await fs.readFile(file, 'utf8');
const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
const vars = new Map();
const functions = new Map();
function walk(n, visit) {
  if (!n || typeof n !== 'object') return;
  visit(n);
  for (const [k, v] of Object.entries(n)) {
    if (k === 'start' || k === 'end') continue;
    if (Array.isArray(v)) v.forEach(x => walk(x, visit));
    else if (v && typeof v === 'object') walk(v, visit);
  }
}
for (const statement of ast.body) {
  if (statement.type === 'VariableDeclaration') for (const d of statement.declarations) vars.set(d.id.name, d.init);
  if (statement.type === 'FunctionDeclaration') functions.set(statement.id.name, statement);
}
const xml = s => String(s).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const attrs = o => Object.entries(o).filter(([k]) => !['class', 't', 'p-id', 'width', 'height'].includes(k)).map(([k, v]) => ` ${k}="${xml(v)}"`).join('');
function value(n, depth = 0) {
  if (!n || depth > 12) throw Error('Not a static literal');
  if (n.type === 'Literal') return n.value;
  if (n.type === 'Identifier') return value(vars.get(n.name), depth + 1);
  if (n.type === 'ArrayExpression') return n.elements.map(x => value(x, depth + 1)).join('');
  if (n.type === 'ObjectExpression') return Object.fromEntries(n.properties.map(p => [p.key.name ?? p.key.value, value(p.value, depth + 1)]));
  if (n.type === 'CallExpression' && n.callee.name === 'kt') return value(n.arguments[0], depth + 1);
  if (n.type === 'CallExpression' && n.callee.name === 'I') {
    const tag = value(n.arguments[0], depth + 1);
    if (!['path', 'g', 'rect', 'circle', 'ellipse', 'defs', 'clipPath', 'mask', 'polygon', 'line', 'title'].includes(tag)) throw Error('Unsupported SVG element');
    const a = value(n.arguments[1], depth + 1);
    const attributes = Object.entries(a).map(([k,v]) => ` ${k}="${xml(v)}"`).join('');
    return `<${tag}${attributes}>${n.arguments[2]?.type === 'Literal' && n.arguments[2].value === null ? '' : value(n.arguments[2], depth + 1)}</${tag}>`;
  }
  throw Error('Not a static SVG');
}
const output = [];
const pending = [];
await fs.mkdir('research/extracted', { recursive: true });
for (const [name, fn] of functions) {
  walk(fn.body, n => {
    if (n.type !== 'CallExpression' || n.callee.name !== 'S' || n.arguments[0]?.value !== 'svg') return;
    try {
      const a = value(n.arguments[1]); const inner = value(n.arguments[2]);
      if (!inner || !a.viewBox) return;
      a.xmlns = 'http://www.w3.org/2000/svg';
      const svg = `<svg${attrs(a)}>${inner}</svg>`;
      const components = [];
      for (const [k, v] of vars) if (v && /\["render",/.test(source.slice(v.start,v.end)) && source.slice(v.start,v.end).includes(`"render",${name}]`)) components.push(k);
      const usage = components.flatMap(id => Array.from(source.matchAll(new RegExp(`([A-Za-z][A-Za-z0-9]+):${id.replaceAll('$','\\$')}[,}]`, 'g')), m => m[1]));
      const filename = `${output.length}-${name}.svg`;
      output.push({ name, filename, components, usage, viewBox: a.viewBox });
      pending.push(fs.writeFile(`research/extracted/${filename}`, svg));
    } catch { /* Dynamic components are deliberately excluded. */ }
  });
}
await Promise.all(pending);
await fs.writeFile('research/extracted/index.json', JSON.stringify(output, null, 2));
console.log(JSON.stringify(output));
console.log('source SHA256', createHash('sha256').update(source).digest('hex'));
