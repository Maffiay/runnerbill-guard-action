// Pure-JS Deterministic YAML Parser for GitHub Actions Workflows (Zero Dependencies)
// Supports mappings, sequences (indented or flush), flow arrays/objects, block scalars (| / >),
// comments, quoted strings, YAML anchors/aliases, and exact 1-indexed line-number tracking.

/**
 * Strip YAML comment starting with `#` outside single/double quotes (per YAML spec: at col 0 or after whitespace).
 */
export function stripYamlComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inSingle) {
      if (ch === "'") {
        if (line[i + 1] === "'") {
          i++;
        } else {
          inSingle = false;
        }
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

/**
 * Find the first unquoted `:` that is followed by whitespace or end-of-string.
 */
function findMappingColon(str) {
  let inSingle = false;
  let inDouble = false;
  let bracketDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inSingle) {
      if (ch === "'") {
        if (str[i + 1] === "'") i++;
        else inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === '{') braceDepth++;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === ':' && bracketDepth === 0 && braceDepth === 0) {
      const next = str[i + 1];
      if (next === undefined || next === ' ' || next === '\t') {
        return i;
      }
    }
  }
  return -1;
}

function unquoteKey(raw) {
  const s = raw.trim();
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

function splitTopLevelCommas(str) {
  const parts = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let bracketDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inSingle) {
      current += ch;
      if (ch === "'") {
        if (str[i + 1] === "'") {
          current += str[++i];
        } else {
          inSingle = false;
        }
      }
      continue;
    }
    if (inDouble) {
      current += ch;
      if (ch === '\\' && i + 1 < str.length) {
        current += str[++i];
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      current += ch;
    } else if (ch === '"') {
      inDouble = true;
      current += ch;
    } else if (ch === '[') {
      bracketDepth++;
      current += ch;
    } else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      current += ch;
    } else if (ch === '{') {
      braceDepth++;
      current += ch;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      current += ch;
    } else if (ch === ',' && bracketDepth === 0 && braceDepth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() !== '') {
    parts.push(current.trim());
  }
  return parts;
}

function parseScalar(raw, anchors) {
  let s = raw.trim();
  if (!s) return null;

  // Handle alias *name
  if (/^\*[A-Za-z0-9_-]+$/.test(s)) {
    const name = s.slice(1);
    if (anchors && Object.prototype.hasOwnProperty.call(anchors, name)) {
      return structuredClone(anchors[name]);
    }
    return s;
  }

  // Handle inline anchor prefix &name value
  let anchorName = null;
  const anchorMatch = s.match(/^&([A-Za-z0-9_-]+)(?:\s+(.*))?$/);
  if (anchorMatch) {
    anchorName = anchorMatch[1];
    s = (anchorMatch[2] || '').trim();
    if (!s) return null;
  }

  let val;
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    val = inner ? splitTopLevelCommas(inner).map((item) => parseScalar(item, anchors)) : [];
  } else if (s.startsWith('{') && s.endsWith('}')) {
    const inner = s.slice(1, -1).trim();
    const obj = {};
    if (inner) {
      for (const entry of splitTopLevelCommas(inner)) {
        const colon = findMappingColon(entry);
        if (colon !== -1) {
          const k = unquoteKey(entry.slice(0, colon));
          const v = entry.slice(colon + 1).trim();
          obj[k] = parseScalar(v, anchors);
        }
      }
    }
    val = obj;
  } else if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    val = s.slice(1, -1).replace(/''/g, "'");
  } else if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      val = JSON.parse(s);
    } catch {
      val = s.slice(1, -1);
    }
  } else if (s === 'true' || s === 'True' || s === 'TRUE') {
    val = true;
  } else if (s === 'false' || s === 'False' || s === 'FALSE') {
    val = false;
  } else if (s === 'null' || s === 'Null' || s === 'NULL' || s === '~') {
    val = null;
  } else if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) {
    val = Number(s);
  } else {
    val = s;
  }

  if (anchorName && anchors) {
    anchors[anchorName] = structuredClone(val);
  }
  return val;
}

function getIndent(rawLine) {
  let count = 0;
  while (count < rawLine.length && rawLine[count] === ' ') count++;
  return count;
}

function isBlockScalarHeader(valStr) {
  return /^[|>][+-]?\d*$/.test(valStr.trim());
}

/**
 * Parse YAML workflow text into `{ data, lines, errors }`.
 * `lines` maps dot-paths (e.g. `jobs.build`, `jobs.build.steps.2`, `on.schedule.0.cron`) to 1-indexed line numbers.
 */
export function parseWorkflowYaml(text) {
  const rawLines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const linesMap = Object.create(null);
  const errors = [];
  const anchors = Object.create(null);

  // Build tokenized non-empty lines while retaining original rawLines for block scalars
  const entries = [];
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    if (raw.includes('\t') && /^\s*\t/.test(raw)) {
      errors.push({ line: i + 1, message: 'Leading tab indentation detected in YAML (spaces required).' });
    }
    const stripped = stripYamlComment(raw);
    const trimmed = stripped.trim();
    if (!trimmed || trimmed === '---' || trimmed === '...') continue;
    entries.push({
      rawIndex: i,
      lineNo: i + 1,
      indent: getIndent(raw),
      text: trimmed,
      raw
    });
  }

  let idx = 0;

  function consumeBlockScalar(parentIndent, headerRawIndex, headerStr) {
    const isFolded = headerStr.trim().startsWith('>');
    const chomp = headerStr.includes('-') ? 'strip' : headerStr.includes('+') ? 'keep' : 'clip';
    const collected = [];
    let blockIndent = null;
    let r = headerRawIndex + 1;

    while (r < rawLines.length) {
      const line = rawLines[r];
      const isBlank = line.trim() === '';
      const ind = getIndent(line);
      if (!isBlank && ind <= parentIndent) {
        break;
      }
      if (!isBlank && blockIndent === null) {
        blockIndent = ind;
      }
      collected.push(isBlank ? '' : line.slice(blockIndent ?? (parentIndent + 1)));
      r++;
    }

    // Advance `idx` past all tokenized entries consumed inside the block scalar
    while (idx < entries.length && entries[idx].rawIndex < r) {
      idx++;
    }

    let result = isFolded ? collected.join(' ').replace(/\s+/g, ' ') : collected.join('\n');
    if (chomp === 'strip') {
      result = result.replace(/\n+$/, '');
    } else if (chomp === 'clip') {
      result = result.replace(/\n+$/, '') + (result.length > 0 ? '\n' : '');
    }
    return result;
  }

  function joinPath(prefix, key) {
    return prefix ? `${prefix}.${key}` : String(key);
  }

  function parseNode(minIndent, pathPrefix) {
    if (idx >= entries.length) return null;
    const first = entries[idx];
    if (first.indent < minIndent) return null;

    if (first.text === '-' || first.text.startsWith('- ')) {
      return parseSequence(first.indent, pathPrefix);
    }
    return parseMapping(first.indent, pathPrefix);
  }

  function parseSequence(seqIndent, pathPrefix) {
    const arr = [];
    while (idx < entries.length) {
      const entry = entries[idx];
      if (entry.indent < seqIndent) break;
      if (entry.indent > seqIndent) break;
      if (!(entry.text === '-' || entry.text.startsWith('- '))) break;

      const itemIndex = arr.length;
      const itemPath = joinPath(pathPrefix, itemIndex);
      linesMap[itemPath] = entry.lineNo;

      const afterDash = entry.text === '-' ? '' : entry.text.slice(2).trim();
      idx++;

      if (!afterDash) {
        // Value starts on subsequent deeper line
        if (idx < entries.length && entries[idx].indent > seqIndent) {
          arr.push(parseNode(entries[idx].indent, itemPath));
        } else {
          arr.push(null);
        }
        continue;
      }

      if (isBlockScalarHeader(afterDash)) {
        arr.push(consumeBlockScalar(seqIndent, entry.rawIndex, afterDash));
        continue;
      }

      // Check if `- key: value` inline object item
      const colon = findMappingColon(afterDash);
      if (colon !== -1 && !afterDash.startsWith('{') && !afterDash.startsWith('[')) {
        const obj = {};
        const k = unquoteKey(afterDash.slice(0, colon));
        const valRaw = afterDash.slice(colon + 1).trim();
        const keyPath = joinPath(itemPath, k);
        linesMap[keyPath] = entry.lineNo;

        const virtualIndent = seqIndent + 2;
        if (valRaw === '') {
          if (idx < entries.length && entries[idx].indent > virtualIndent) {
            obj[k] = parseNode(entries[idx].indent, keyPath);
          } else if (
            idx < entries.length &&
            entries[idx].indent === virtualIndent &&
            (entries[idx].text === '-' || entries[idx].text.startsWith('- '))
          ) {
            obj[k] = parseSequence(virtualIndent, keyPath);
          } else {
            obj[k] = null;
          }
        } else if (isBlockScalarHeader(valRaw)) {
          obj[k] = consumeBlockScalar(virtualIndent, entry.rawIndex, valRaw);
        } else {
          obj[k] = parseScalar(valRaw, anchors);
        }

        // Parse sibling keys of this inline mapping item (at indent > seqIndent)
        if (idx < entries.length && entries[idx].indent > seqIndent) {
          const siblingIndent = entries[idx].indent;
          const rest = parseMapping(siblingIndent, itemPath);
          if (rest && typeof rest === 'object' && !Array.isArray(rest)) {
            Object.assign(obj, rest);
          }
        }
        arr.push(obj);
      } else {
        arr.push(parseScalar(afterDash, anchors));
      }
    }
    return arr;
  }

  function parseMapping(mapIndent, pathPrefix) {
    const obj = {};
    while (idx < entries.length) {
      const entry = entries[idx];
      if (entry.indent < mapIndent) break;
      if (entry.indent > mapIndent) {
        // Unexpected extra indent — skip safely rather than infinite-looping
        errors.push({ line: entry.lineNo, message: `Unexpected indentation at line ${entry.lineNo}: ${entry.text}` });
        idx++;
        continue;
      }
      if (entry.text === '-' || entry.text.startsWith('- ')) {
        break;
      }

      const colon = findMappingColon(entry.text);
      if (colon === -1) {
        errors.push({ line: entry.lineNo, message: `Expected mapping key:value at line ${entry.lineNo}: ${entry.text}` });
        idx++;
        continue;
      }

      const key = unquoteKey(entry.text.slice(0, colon));
      const valRaw = entry.text.slice(colon + 1).trim();
      const keyPath = joinPath(pathPrefix, key);
      linesMap[keyPath] = entry.lineNo;
      idx++;

      let anchorName = null;
      let effectiveValRaw = valRaw;
      const anchorOnly = valRaw.match(/^&([A-Za-z0-9_-]+)$/);
      if (anchorOnly) {
        anchorName = anchorOnly[1];
        effectiveValRaw = '';
      }

      let value;
      if (effectiveValRaw === '') {
        if (idx < entries.length && entries[idx].indent > mapIndent) {
          value = parseNode(entries[idx].indent, keyPath);
        } else if (
          idx < entries.length &&
          entries[idx].indent === mapIndent &&
          (entries[idx].text === '-' || entries[idx].text.startsWith('- '))
        ) {
          // YAML allows block sequence items flush with their mapping key
          value = parseSequence(mapIndent, keyPath);
        } else {
          value = null;
        }
      } else if (isBlockScalarHeader(effectiveValRaw)) {
        value = consumeBlockScalar(mapIndent, entry.rawIndex, effectiveValRaw);
      } else {
        value = parseScalar(effectiveValRaw, anchors);
      }

      if (anchorName && value !== null) {
        anchors[anchorName] = structuredClone(value);
      }

      // Support YAML merge key `<<: *anchor`
      if (key === '<<' && value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [mk, mv] of Object.entries(value)) {
          if (!Object.prototype.hasOwnProperty.call(obj, mk)) {
            obj[mk] = mv;
          }
        }
      } else {
        obj[key] = value;
      }
    }
    return obj;
  }

  const data = entries.length > 0 ? parseNode(entries[0].indent, '') : {};
  return {
    data: data && typeof data === 'object' ? data : {},
    lines: linesMap,
    errors
  };
}
