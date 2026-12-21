/**
 * HTTP content negotiation (`Accept: text/markdown`) and HTML-to-Markdown
 * conversion helpers for Cloudflare Pages Functions.
 */

export const CONTENT_SIGNAL_DIRECTIVE = 'ai-train=yes, search=yes, ai-input=yes';

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const RAW_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template', 'textarea', 'title']);

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'canvas', 'iframe', 'head']);

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'dd', 'details', 'dialog', 'div',
  'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'li', 'main', 'nav', 'ol',
  'p', 'pre', 'section', 'summary', 'table', 'ul',
]);

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  middot: '·',
  bull: '•',
  laquo: '«',
  raquo: '»',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  larr: '←',
  rarr: '→',
};

/**
 * Decodes common named and numeric HTML character references.
 */
export function decodeHtmlEntities(input) {
  if (!input || !input.includes('&')) return input || '';
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (full, entity) => {
    if (entity[0] === '#') {
      const isHex = entity[1] === 'x' || entity[1] === 'X';
      const code = Number.parseInt(isHex ? entity.slice(2) : entity.slice(1), isHex ? 16 : 10);
      if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return full;
    }
    const mapped = NAMED_ENTITIES[entity.toLowerCase()];
    return mapped !== undefined ? mapped : full;
  });
}

/**
 * Parses an HTTP `Accept` header and returns whether `text/markdown` is
 * explicitly requested with higher or equal preference than `text/html`.
 */
export function acceptsMarkdown(request) {
  if (!request || !['GET', 'HEAD'].includes(request.method)) return false;
  const accept = request.headers?.get?.('Accept') || '';
  if (!accept) return false;

  let markdownQ = null;
  let htmlQ = null;

  for (const rawRange of accept.split(',')) {
    const parts = rawRange.split(';');
    const mediaType = (parts[0] || '').trim().toLowerCase();
    if (!mediaType) continue;

    let q = 1;
    for (let i = 1; i < parts.length; i++) {
      const param = parts[i].trim();
      const match = param.match(/^q\s*=\s*(.+)$/i);
      if (match) {
        const parsed = Number.parseFloat(match[1]);
        q = Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 0;
        break;
      }
    }

    if (mediaType === 'text/markdown') {
      markdownQ = markdownQ === null ? q : Math.max(markdownQ, q);
    } else if (mediaType === 'text/html') {
      htmlQ = htmlQ === null ? q : Math.max(htmlQ, q);
    }
  }

  if (markdownQ === null || markdownQ <= 0) return false;
  if (htmlQ !== null && htmlQ > markdownQ) return false;
  return true;
}

/**
 * Estimates an approximate LLM token count for a Markdown document.
 */
export function estimateMarkdownTokens(markdown) {
  if (!markdown) return 0;
  let cjkCount = 0;
  for (let i = 0; i < markdown.length; i++) {
    const code = markdown.charCodeAt(i);
    if (
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount++;
    }
  }
  const nonCjkCount = markdown.length - cjkCount;
  return Math.max(1, Math.ceil(cjkCount + nonCjkCount / 4));
}

/**
 * Ensures `Vary` includes `Accept` without duplicating existing header tokens.
 */
export function appendVaryAccept(headers) {
  const existing = headers.get('Vary');
  if (!existing) {
    headers.set('Vary', 'Accept');
    return headers;
  }
  const tokens = existing.split(',').map(part => part.trim()).filter(Boolean);
  if (!tokens.some(token => token.toLowerCase() === 'accept')) {
    tokens.push('Accept');
    headers.set('Vary', tokens.join(', '));
  }
  return headers;
}

/**
 * Formats a YAML scalar string safely.
 */
function formatYamlValue(value) {
  const str = String(value).replace(/\r?\n/g, ' ').trim();
  return `"${str.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Builds YAML frontmatter block for Markdown responses.
 */
export function buildMarkdownFrontmatter({ title, description, url, image, agent } = {}) {
  const lines = ['---'];
  if (agent && (agent.instructions || agent.endpoint)) {
    lines.push('agent:');
    if (agent.instructions) lines.push(`  instructions: ${formatYamlValue(agent.instructions)}`);
    if (agent.endpoint) lines.push(`  endpoint: ${formatYamlValue(agent.endpoint)}`);
    if (agent.method) lines.push(`  method: ${formatYamlValue(agent.method)}`);
    if (agent.documentation) lines.push(`  documentation: ${formatYamlValue(agent.documentation)}`);
  }
  if (title) lines.push(`title: ${formatYamlValue(title)}`);
  if (description) lines.push(`description: ${formatYamlValue(description)}`);
  if (url) lines.push(`url: ${formatYamlValue(url)}`);
  if (image) lines.push(`image: ${formatYamlValue(image)}`);
  if (lines.length === 1) return '';
  lines.push('---');
  return lines.join('\n');
}

function parseAttributes(rawAttrs) {
  const attrs = {};
  const attrRegex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    const name = match[1].toLowerCase();
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[name] = decodeHtmlEntities(rawVal);
  }
  return attrs;
}

function parseHtml(html) {
  const root = { type: 'root', tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const len = html.length;
  let pos = 0;

  const current = () => stack[stack.length - 1];

  const pushText = text => {
    if (!text) return;
    current().children.push({ type: 'text', text: decodeHtmlEntities(text) });
  };

  while (pos < len) {
    const lt = html.indexOf('<', pos);
    if (lt === -1) {
      pushText(html.slice(pos));
      break;
    }
    if (lt > pos) {
      pushText(html.slice(pos, lt));
    }

    if (html.startsWith('<!--', lt)) {
      const commentEnd = html.indexOf('-->', lt + 4);
      pos = commentEnd === -1 ? len : commentEnd + 3;
      continue;
    }

    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const declEnd = html.indexOf('>', lt + 2);
      pos = declEnd === -1 ? len : declEnd + 1;
      continue;
    }

    // Find tag end '>' outside quotes.
    let quote = '';
    let gt = -1;
    for (let i = lt + 1; i < len; i++) {
      const ch = html[i];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        gt = i;
        break;
      }
    }
    if (gt === -1) {
      pushText(html.slice(lt));
      break;
    }

    const rawTag = html.slice(lt + 1, gt).trim();
    pos = gt + 1;
    if (!rawTag) continue;

    if (rawTag[0] === '/') {
      const closeTag = rawTag.slice(1).trim().toLowerCase();
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === closeTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const tagBody = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceIdx = tagBody.search(/\s/);
    const tag = (spaceIdx === -1 ? tagBody : tagBody.slice(0, spaceIdx)).toLowerCase();
    if (!/^[a-z0-9:-]+$/.test(tag)) {
      pushText(`<${rawTag}>`);
      continue;
    }
    const attrs = spaceIdx === -1 ? {} : parseAttributes(tagBody.slice(spaceIdx + 1));

    // Close implicit open list/table/paragraph tags when needed.
    if (tag === 'li' && current().tag === 'li') stack.pop();
    if ((tag === 'dt' || tag === 'dd') && (current().tag === 'dt' || current().tag === 'dd')) stack.pop();
    if (tag === 'p' && current().tag === 'p') stack.pop();

    const node = { type: 'element', tag, attrs, children: [] };
    current().children.push(node);

    if (RAW_TEXT_TAGS.has(tag) && !selfClosing) {
      const closePattern = new RegExp(`</${tag}\\s*>`, 'i');
      const rest = html.slice(pos);
      const closeMatch = closePattern.exec(rest);
      if (closeMatch) {
        const inner = rest.slice(0, closeMatch.index);
        if (inner) node.children.push({ type: 'text', text: decodeHtmlEntities(inner) });
        pos += closeMatch.index + closeMatch[0].length;
      }
      continue;
    }

    if (!selfClosing && !VOID_TAGS.has(tag)) {
      stack.push(node);
    }
  }

  return root;
}

function getClasses(node) {
  return (node.attrs.class || '').split(/\s+/).filter(Boolean);
}

function hasClass(node, className) {
  return getClasses(node).includes(className);
}

function findElements(node, predicate, out = []) {
  if (!node || node.type !== 'element' && node.type !== 'root') return out;
  if (node.type === 'element' && predicate(node)) out.push(node);
  for (const child of node.children || []) {
    findElements(child, predicate, out);
  }
  return out;
}

function getTextContent(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text;
  return (node.children || []).map(getTextContent).join('');
}

function extractMetadata(root, fallbackUrl) {
  const head = findElements(root, n => n.tag === 'head')[0] || root;
  const titleNode = findElements(head, n => n.tag === 'title')[0];
  const metas = findElements(head, n => n.tag === 'meta');
  const links = findElements(head, n => n.tag === 'link');

  const getMeta = (attrName, attrVal) => {
    const found = metas.find(m => (m.attrs[attrName] || '').toLowerCase() === attrVal.toLowerCase());
    return found?.attrs.content?.trim() || '';
  };

  const canonical = links.find(l =>
    (l.attrs.rel || '').toLowerCase().split(/\s+/).includes('canonical') && l.attrs.href
  )?.attrs.href?.trim() || '';

  const title = (titleNode ? getTextContent(titleNode).trim() : '') || getMeta('property', 'og:title');
  const description = getMeta('name', 'description') || getMeta('property', 'og:description');
  const url = canonical || getMeta('property', 'og:url') || fallbackUrl || '';
  const image = getMeta('property', 'og:image');

  const agentInstructions = getMeta('name', 'agent:instructions');
  const agentEndpoint = getMeta('name', 'agent:endpoint');
  const agentMethod = getMeta('name', 'agent:method');
  const agentDocumentation = getMeta('name', 'agent:documentation');
  const agent = (agentInstructions || agentEndpoint)
    ? {
        instructions: agentInstructions,
        endpoint: agentEndpoint,
        method: agentMethod,
        documentation: agentDocumentation,
      }
    : null;

  return { title, description, url, image, agent };
}

function shouldSkipNode(node, insideMain) {
  if (node.type !== 'element') return false;
  if (SKIP_TAGS.has(node.tag)) return true;
  if ((node.attrs['aria-hidden'] || '').toLowerCase() === 'true') return true;
  if (/display\s*:\s*none/i.test(node.attrs.style || '')) return true;

  const isHiddenAttr = Object.hasOwn(node.attrs, 'hidden');
  const isTabPanel = (node.attrs.role || '').toLowerCase() === 'tabpanel';
  if (isHiddenAttr && !isTabPanel) return true;

  if (hasClass(node, 'skip-link') || hasClass(node, 'sticky-contact') || hasClass(node, 'ai-demo-tabs')) {
    return true;
  }
  if (node.tag === 'header' && (hasClass(node, 'site-header') || !insideMain)) return true;
  if (node.tag === 'footer' && (hasClass(node, 'site-footer') || !insideMain)) return true;
  if (node.tag === 'nav' && !insideMain) return true;
  return false;
}

function collapseInlineText(text) {
  return text.replace(/[ \t\r\n]+/g, ' ');
}

function renderInline(nodes, ctx) {
  const parts = [];
  for (const child of nodes) {
    if (child.type === 'text') {
      const cleaned = collapseInlineText(child.text);
      if (cleaned) parts.push(cleaned);
      continue;
    }
    if (child.type !== 'element' || shouldSkipNode(child, ctx.insideMain)) continue;

    const tag = child.tag;
    if (tag === 'svg') continue;
    if (tag === 'br') {
      parts.push('  \n');
      continue;
    }
    if (tag === 'img') {
      const alt = (child.attrs.alt || '').trim();
      const src = (child.attrs.src || '').trim();
      if (alt && src) parts.push(`![${alt.replace(/\]/g, '\\]')}](${src})`);
      continue;
    }
    if (tag === 'input') {
      if ((child.attrs.type || '').toLowerCase() === 'checkbox') {
        parts.push(Object.hasOwn(child.attrs, 'checked') ? '[x] ' : '[ ] ');
      }
      continue;
    }

    const inner = renderInline(child.children, ctx);
    const trimmed = inner.trim();

    if (tag === 'code') {
      if (trimmed) parts.push(`\`${trimmed.replace(/`/g, '\\`')}\``);
      continue;
    }
    if (tag === 'strong' || tag === 'b') {
      if (trimmed) parts.push(` **${trimmed}** `);
      continue;
    }
    if (tag === 'em' || tag === 'i') {
      if (trimmed) parts.push(` *${trimmed}* `);
      continue;
    }
    if (tag === 'a') {
      const href = (child.attrs.href || '').trim();
      const label = trimmed || (child.attrs['aria-label'] || '').trim();
      if (!label) continue;
      if (!href || /^javascript:/i.test(href)) {
        parts.push(label);
      } else {
        parts.push(`[${label}](${href})`);
      }
      continue;
    }
    if (tag === 'small' || tag === 'span') {
      if (trimmed) {
        const leadingSpace = parts.length > 0 && !/\s$/.test(parts[parts.length - 1]) ? ' ' : '';
        parts.push(`${leadingSpace}${trimmed} `);
      }
      continue;
    }
    if (trimmed) {
      parts.push(inner);
    }
  }
  return parts.join('').replace(/[ \t]{2,}/g, ' ').replace(/ \n/g, '\n');
}

function renderTable(tableNode, ctx) {
  const rows = findElements(tableNode, n => n.tag === 'tr' && !shouldSkipNode(n, ctx.insideMain));
  if (rows.length === 0) return '';
  const matrix = rows.map(row =>
    row.children
      .filter(c => c.type === 'element' && (c.tag === 'th' || c.tag === 'td'))
      .map(cell => renderInline(cell.children, ctx).trim().replace(/\|/g, '\\|').replace(/\n+/g, ' '))
  ).filter(r => r.length > 0);
  if (matrix.length === 0) return '';

  const colCount = Math.max(...matrix.map(r => r.length));
  const padRow = row => `| ${Array.from({ length: colCount }, (_, idx) => row[idx] || '').join(' | ')} |`;
  const lines = [
    padRow(matrix[0]),
    `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`,
    ...matrix.slice(1).map(padRow),
  ];
  return lines.join('\n');
}

function renderList(listNode, ordered, ctx) {
  const items = listNode.children.filter(c => c.type === 'element' && c.tag === 'li' && !shouldSkipNode(c, ctx.insideMain));
  const indent = '  '.repeat(ctx.listDepth);
  const lines = [];

  items.forEach((li, index) => {
    const bullet = ordered ? `${index + 1}. ` : '- ';
    const inlineParts = [];
    const nestedBlocks = [];

    for (const child of li.children) {
      if (child.type === 'element' && (child.tag === 'ul' || child.tag === 'ol')) {
        nestedBlocks.push(renderList(child, child.tag === 'ol', { ...ctx, listDepth: ctx.listDepth + 1 }));
      } else if (child.type === 'element' && BLOCK_TAGS.has(child.tag) && !['p', 'h3', 'h4'].includes(child.tag)) {
        const sub = renderBlock(child, { ...ctx, listDepth: ctx.listDepth + 1 }).trim();
        if (sub) nestedBlocks.push(sub);
      } else if (child.type === 'element' && (child.tag === 'p' || child.tag === 'h3' || child.tag === 'h4')) {
        const text = renderInline(child.children, ctx).trim();
        if (text) {
          if (child.tag === 'h3' || child.tag === 'h4') {
            inlineParts.push(`**${text}**`);
          } else {
            inlineParts.push(text);
          }
        }
      } else {
        const text = renderInline([child], ctx).trim();
        if (text) inlineParts.push(text);
      }
    }

    const headLine = inlineParts.join(' ').replace(/\s+/g, ' ').trim();
    if (headLine) lines.push(`${indent}${bullet}${headLine}`);
    for (const nested of nestedBlocks) {
      if (nested) lines.push(nested);
    }
  });

  return lines.join('\n');
}

function renderDefinitionList(dlNode, ctx) {
  const lines = [];
  const entries = [];
  for (const child of dlNode.children) {
    if (child.type !== 'element' || shouldSkipNode(child, ctx.insideMain)) continue;
    if (child.tag === 'div') {
      entries.push(...child.children);
    } else {
      entries.push(child);
    }
  }
  let pendingTerm = '';
  for (const item of entries) {
    if (item.type !== 'element') continue;
    if (item.tag === 'dt') {
      pendingTerm = renderInline(item.children, ctx).trim();
    } else if (item.tag === 'dd') {
      const desc = renderInline(item.children, ctx).trim();
      if (pendingTerm && desc) {
        lines.push(`- **${pendingTerm}**: ${desc}`);
      } else if (desc) {
        lines.push(`- ${desc}`);
      }
      pendingTerm = '';
    }
  }
  return lines.join('\n');
}

function renderBlock(node, ctx) {
  if (node.type === 'text') {
    const cleaned = collapseInlineText(node.text).trim();
    return cleaned ? `${cleaned}\n\n` : '';
  }
  if (node.type !== 'element' || shouldSkipNode(node, ctx.insideMain)) return '';

  const nextCtx = node.tag === 'main' || node.tag === 'article'
    ? { ...ctx, insideMain: true }
    : ctx;

  if (/^h[1-6]$/.test(node.tag)) {
    const level = Number(node.tag[1]);
    const text = renderInline(node.children, nextCtx).trim().replace(/\s+/g, ' ');
    return text ? `${'#'.repeat(level)} ${text}\n\n` : '';
  }

  if (node.tag === 'hr') return '---\n\n';

  if (node.tag === 'svg') {
    const titleNode = findElements(node, n => n.tag === 'title')[0];
    const descNode = findElements(node, n => n.tag === 'desc')[0];
    const titleText = titleNode ? collapseInlineText(getTextContent(titleNode)).trim() : '';
    const descText = descNode ? collapseInlineText(getTextContent(descNode)).trim() : '';
    if (!descText) return '';
    return titleText ? `**${titleText}**：${descText}\n\n` : `${descText}\n\n`;
  }

  if (node.tag === 'pre') {
    const raw = getTextContent(node).replace(/^\n+|\n+$/g, '');
    return raw ? `\`\`\`\n${raw}\n\`\`\`\n\n` : '';
  }

  if (node.tag === 'blockquote') {
    const inner = renderBlocks(node.children, nextCtx).trim();
    if (!inner) return '';
    return `${inner.split('\n').map(line => (line ? `> ${line}` : '>')).join('\n')}\n\n`;
  }

  if (node.tag === 'ul' || node.tag === 'ol') {
    const rendered = renderList(node, node.tag === 'ol', nextCtx);
    return rendered ? `${rendered}\n\n` : '';
  }

  if (node.tag === 'dl') {
    const rendered = renderDefinitionList(node, nextCtx);
    return rendered ? `${rendered}\n\n` : '';
  }

  if (node.tag === 'table') {
    const rendered = renderTable(node, nextCtx);
    return rendered ? `${rendered}\n\n` : '';
  }

  if (node.tag === 'details') {
    const summaryNode = node.children.find(c => c.type === 'element' && c.tag === 'summary');
    const summaryText = summaryNode ? renderInline(summaryNode.children, nextCtx).trim() : '';
    const rest = node.children.filter(c => c !== summaryNode);
    const body = renderBlocks(rest, nextCtx).trim();
    const parts = [];
    if (summaryText) parts.push(`### ${summaryText}`);
    if (body) parts.push(body);
    return parts.length ? `${parts.join('\n\n')}\n\n` : '';
  }

  if (node.tag === 'fieldset') {
    const legendNode = node.children.find(c => c.type === 'element' && c.tag === 'legend');
    const legendText = legendNode ? renderInline(legendNode.children, nextCtx).trim() : '';
    const choices = node.children
      .filter(c => c !== legendNode)
      .map(c => {
        if (c.type === 'element' && c.tag === 'label') {
          const text = renderInline(c.children, nextCtx).trim();
          return text ? `- ${text}` : '';
        }
        return renderBlock(c, nextCtx).trim();
      })
      .filter(Boolean);
    const lines = [];
    if (legendText) lines.push(`**${legendText}**`);
    if (choices.length) lines.push(choices.join('\n'));
    return lines.length ? `${lines.join('\n\n')}\n\n` : '';
  }

  if (node.tag === 'button') {
    const text = renderInline(node.children, nextCtx).trim();
    if (!text) return '';
    return hasClass(node, 'workflow-step-card') ? `- ${text}\n` : `${text}\n\n`;
  }

  if (node.tag === 'p' || node.tag === 'address') {
    const text = renderInline(node.children, nextCtx).trim();
    return text ? `${text}\n\n` : '';
  }

  if (node.tag === 'figure' || node.tag === 'figcaption') {
    const inner = renderBlocks(node.children, nextCtx).trim();
    return inner ? `${inner}\n\n` : '';
  }

  if (node.tag === 'img') {
    const alt = (node.attrs.alt || '').trim();
    const src = (node.attrs.src || '').trim();
    return alt && src ? `![${alt.replace(/\]/g, '\\]')}](${src})\n\n` : '';
  }

  if (BLOCK_TAGS.has(node.tag) || node.tag === 'body') {
    const rendered = renderBlocks(node.children, nextCtx).trim();
    return rendered ? `${rendered}\n\n` : '';
  }

  const inline = renderInline([node], nextCtx).trim();
  return inline ? `${inline}\n\n` : '';
}

function renderBlocks(nodes, ctx) {
  const chunks = [];
  let inlineBuffer = [];

  const flushInline = () => {
    if (inlineBuffer.length === 0) return;
    const text = renderInline(inlineBuffer, ctx).trim();
    inlineBuffer = [];
    if (text) chunks.push(`${text}\n\n`);
  };

  for (const node of nodes) {
    if (node.type === 'element' && shouldSkipNode(node, ctx.insideMain)) continue;
    const isBlockElement = node.type === 'element' && (BLOCK_TAGS.has(node.tag) || node.tag === 'button' || node.tag === 'body' || node.tag === 'svg');
    if (isBlockElement) {
      flushInline();
      const rendered = renderBlock(node, ctx);
      if (rendered) chunks.push(rendered);
    } else {
      inlineBuffer.push(node);
    }
  }
  flushInline();
  return chunks.join('');
}

/**
 * Converts an HTML document string into clean Markdown with optional YAML frontmatter.
 */
export function htmlToMarkdown(html, { url = '', includeFrontmatter = true } = {}) {
  const root = parseHtml(String(html || ''));
  const metadata = extractMetadata(root, url);
  const mainNode = findElements(root, n => n.tag === 'main')[0];
  const bodyNode = findElements(root, n => n.tag === 'body')[0];
  const contentRoot = mainNode || bodyNode || root;
  const ctx = { insideMain: Boolean(mainNode), listDepth: 0 };

  let body = renderBlocks(contentRoot.children || [], ctx)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!body && metadata.title) {
    body = `# ${metadata.title}`;
  }

  const frontmatter = includeFrontmatter ? buildMarkdownFrontmatter(metadata) : '';
  if (frontmatter && body) return `${frontmatter}\n\n${body}\n`;
  if (frontmatter) return `${frontmatter}\n`;
  return body ? `${body}\n` : '';
}

/**
 * Builds a `text/markdown; charset=utf-8` Response with token metadata and Vary: Accept.
 */
export function createMarkdownResponse(
  markdown,
  baseHeaders = undefined,
  { status = 200, head = false, contentSignal = CONTENT_SIGNAL_DIRECTIVE } = {},
) {
  const body = markdown || '';
  const headers = new Headers(baseHeaders);
  headers.delete('Content-Length');
  headers.delete('Content-Encoding');
  headers.delete('ETag');
  headers.set('Content-Type', 'text/markdown; charset=utf-8');
  headers.set('x-markdown-tokens', String(estimateMarkdownTokens(body)));
  if (contentSignal) headers.set('Content-Signal', contentSignal);
  appendVaryAccept(headers);

  return new Response(head ? null : body, { status, headers });
}

/**
 * Converts an HTML Response into Markdown when the client negotiates `Accept: text/markdown`.
 */
export async function convertHtmlResponseToMarkdown(
  request,
  response,
  { url = request?.url || '', contentSignal = CONTENT_SIGNAL_DIRECTIVE } = {},
) {
  if (!response || !acceptsMarkdown(request)) return response;
  if (!response.ok) return response;
  const contentType = (response.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.startsWith('text/html')) return response;

  const html = await response.text();
  const markdown = htmlToMarkdown(html, { url });
  return createMarkdownResponse(markdown, response.headers, {
    status: response.status,
    head: request.method === 'HEAD',
    contentSignal,
  });
}
