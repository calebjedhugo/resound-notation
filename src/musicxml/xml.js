/**
 * A small XML reader: just enough for MusicXML, with no DOM, so the importer
 * runs the same in Node, workers and browsers. Elements come back as
 * `{ name, attrs, children, text }`; comments, processing instructions and
 * the DOCTYPE are skipped.
 */
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decode(s) {
  if (s.indexOf('&') === -1) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body] !== undefined ? ENTITIES[body] : whole;
  });
}

const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parseAttrs(s) {
  const attrs = {};
  if (!s) return attrs;
  ATTR.lastIndex = 0;
  for (let m = ATTR.exec(s); m; m = ATTR.exec(s)) {
    attrs[m[1]] = decode(m[2] !== undefined ? m[2] : m[3]);
  }
  return attrs;
}

/** Index of the `>` that closes a tag, skipping any inside quotes. */
function tagEnd(src, from) {
  let quote = '';
  for (let i = from; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '>') return i;
  }
  throw new Error('XML: a tag is never closed.');
}

function doctypeEnd(src, from) {
  let depth = 0;
  for (let i = from; i < src.length; i += 1) {
    if (src[i] === '[') depth += 1;
    else if (src[i] === ']') depth -= 1;
    else if (src[i] === '>' && depth === 0) return i;
  }
  throw new Error('XML: the DOCTYPE is never closed.');
}

/**
 * @param {string} src
 * @returns {{name:string, attrs:Object, children:Array, text:string}} the root element
 */
export function parseXml(src) {
  const top = { name: '#document', attrs: {}, children: [], text: '' };
  const stack = [top];
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    const parent = stack[stack.length - 1];
    if (lt === -1) break;
    if (lt > i) parent.text += decode(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt);
      if (end === -1) throw new Error('XML: a comment is never closed.');
      i = end + 3;
    } else if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt);
      if (end === -1) throw new Error('XML: a CDATA section is never closed.');
      parent.text += src.slice(lt + 9, end);
      i = end + 3;
    } else if (src[lt + 1] === '?') {
      const end = src.indexOf('?>', lt);
      if (end === -1) throw new Error('XML: a processing instruction is never closed.');
      i = end + 2;
    } else if (src[lt + 1] === '!') {
      i = doctypeEnd(src, lt) + 1;
    } else if (src[lt + 1] === '/') {
      const end = tagEnd(src, lt);
      const name = src.slice(lt + 2, end).trim();
      if (stack.length === 1 || parent.name !== name) {
        throw new Error(`XML: </${name}> does not close <${parent.name}>.`);
      }
      stack.pop();
      i = end + 1;
    } else {
      const end = tagEnd(src, lt);
      const selfClosing = src[end - 1] === '/';
      const body = src.slice(lt + 1, selfClosing ? end - 1 : end);
      const space = body.search(/\s/);
      const el = {
        name: space === -1 ? body : body.slice(0, space),
        attrs: parseAttrs(space === -1 ? '' : body.slice(space)),
        children: [],
        text: '',
      };
      parent.children.push(el);
      if (!selfClosing) stack.push(el);
      i = end + 1;
    }
  }
  if (stack.length !== 1) throw new Error(`XML: <${stack[stack.length - 1].name}> is never closed.`);
  if (top.children.length === 0) throw new Error('XML: no root element.');
  return top.children[0];
}

export const child = (el, name) => el.children.find((c) => c.name === name);
export const childrenOf = (el, name) => el.children.filter((c) => c.name === name);
export const childText = (el, name) => {
  const c = child(el, name);
  return c ? c.text.trim() : undefined;
};
