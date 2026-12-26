'use strict';
// RunnerBillGuard v1.0.0 — Compiled Zero-Dependency Single-File Node 24 GitHub Action Bundle
// Built deterministically by scripts/build-dist.mjs (0 external npm packages)
const __IS_DIRECT_EXEC__ = (require.main === module);
const __moduleFactories = Object.create(null);
const __moduleCache = Object.create(null);
function __req(id) {
  if (__moduleCache[id]) return __moduleCache[id].exports;
  const factory = __moduleFactories[id];
  if (!factory) throw new Error('Unknown bundled module: ' + id);
  const mod = { exports: {} };
  __moduleCache[id] = mod;
  factory(mod.exports, mod, __req);
  return mod.exports;
}

// ===== MODULE ./yaml-parser.mjs =====
__moduleFactories['./yaml-parser.mjs'] = function(exports, module, __req) {
// Pure-JS Deterministic YAML Parser for GitHub Actions Workflows (Zero Dependencies)
// Supports mappings, sequences (indented or flush), flow arrays/objects, block scalars (| / >),
// comments, quoted strings, YAML anchors/aliases, and exact 1-indexed line-number tracking.

/**
 * Strip YAML comment starting with `#` outside single/double quotes (per YAML spec: at col 0 or after whitespace).
 */
function stripYamlComment(line) {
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
function parseWorkflowYaml(text) {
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

exports.stripYamlComment = stripYamlComment;
exports.parseWorkflowYaml = parseWorkflowYaml;

};

// ===== MODULE ./pricing.mjs =====
__moduleFactories['./pricing.mjs'] = function(exports, module, __req) {
// Official GitHub Actions Runner Pricing Engine (2026 Current & Classic Rate Cards)
// Live-verified against GitHub Docs ("About billing for GitHub Actions" & "Actions runner pricing"):
//   - Effective Jan 1, 2026 ('2026'): GitHub reduced standard hosted runner rates:
//       ubuntu-latest (2-core x64): $0.006/min (ubuntu-slim 1-core: $0.002/min)
//       windows-latest (2-core x64): $0.010/min
//       macos-latest (3/4-core M1/Intel): $0.062/min (10.33x Linux)
//       Larger runners: Linux 4c $0.012, 8c $0.022, 16c $0.042, 32c $0.082, 64c $0.162, 96c $0.252
//                       Windows 4c $0.022, 8c $0.042, 16c $0.082, 32c $0.162, 64c $0.322, 96c $0.552
//                       macOS large (12-core) $0.077, macOS xlarge (M2 Pro) $0.102
//   - Classic / Pre-2026 Multiplier Card ('classic'):
//       ubuntu-latest: $0.008/min (1x), windows-latest: $0.016/min (2x), macos-latest: $0.080/min (10x)
//       (360-min default timeout hang on macos-latest = $28.80 classic / $22.32 2026)
//   - Shared Artifact Storage: $0.25 / GB-month (accrued hourly in GB-hours)

const PRICING_PROFILES = {
  '2026': {
    id: '2026',
    label: 'GitHub Actions Official 2026 Rate Card (Effective Jan 1, 2026)',
    storagePerGbMonth: 0.25,
    cachePerGbMonth: 0.07,
    rates: {
      'ubuntu-slim': 0.002,
      'ubuntu-arm': 0.005,
      'ubuntu-2core': 0.006,
      'ubuntu-4core': 0.012,
      'ubuntu-8core': 0.022,
      'ubuntu-16core': 0.042,
      'ubuntu-32core': 0.082,
      'ubuntu-64core': 0.162,
      'ubuntu-96core': 0.252,
      'windows-2core': 0.010,
      'windows-4core': 0.022,
      'windows-8core': 0.042,
      'windows-16core': 0.082,
      'windows-32core': 0.162,
      'windows-64core': 0.322,
      'windows-96core': 0.552,
      'macos-standard': 0.062,
      'macos-large': 0.077,
      'macos-xlarge': 0.102,
      'self-hosted': 0.0
    }
  },
  classic: {
    id: 'classic',
    label: 'GitHub Actions Classic 1x/2x/10x Rate Card ($0.008 / $0.016 / $0.080)',
    storagePerGbMonth: 0.25,
    cachePerGbMonth: 0.07,
    rates: {
      'ubuntu-slim': 0.004,
      'ubuntu-arm': 0.008,
      'ubuntu-2core': 0.008,
      'ubuntu-4core': 0.016,
      'ubuntu-8core': 0.032,
      'ubuntu-16core': 0.064,
      'ubuntu-32core': 0.128,
      'ubuntu-64core': 0.256,
      'ubuntu-96core': 0.384,
      'windows-2core': 0.016,
      'windows-4core': 0.032,
      'windows-8core': 0.064,
      'windows-16core': 0.128,
      'windows-32core': 0.256,
      'windows-64core': 0.512,
      'windows-96core': 0.768,
      'macos-standard': 0.080,
      'macos-large': 0.120,
      'macos-xlarge': 0.160,
      'self-hosted': 0.0
    }
  }
};

function getPricingProfile(profileName = '2026', customRates = null) {
  const key = String(profileName || '2026').toLowerCase().trim();
  const base =
    key === 'classic' || key === 'legacy' || key === 'legacy-2025' || key === '2025'
      ? PRICING_PROFILES.classic
      : PRICING_PROFILES['2026'];

  const rates = { ...base.rates };
  if (customRates && typeof customRates === 'object') {
    for (const [k, v] of Object.entries(customRates)) {
      const num = Number(v);
      if (Number.isFinite(num) && num >= 0) {
        rates[k] = num;
      }
    }
  }
  return {
    id: base.id,
    label: base.label,
    storagePerGbMonth: base.storagePerGbMonth,
    cachePerGbMonth: base.cachePerGbMonth,
    rates
  };
}

/**
 * Resolve a GitHub Actions `runs-on` label (string or array of labels) to OS class, tier, and USD/min rate.
 */
function resolveRunnerPricing(runsOn, pricingProfile) {
  const profile = pricingProfile || PRICING_PROFILES['2026'];
  const r = profile.rates;

  const labels = Array.isArray(runsOn)
    ? runsOn.map((x) => String(x || '').trim()).filter(Boolean)
    : typeof runsOn === 'string'
      ? [runsOn.trim()]
      : runsOn && typeof runsOn === 'object' && runsOn.labels
        ? (Array.isArray(runsOn.labels) ? runsOn.labels : [runsOn.labels]).map((x) => String(x || '').trim())
        : ['ubuntu-latest'];

  const joined = labels.join(' ').toLowerCase();

  // Exact custom rate override match first
  for (const label of labels) {
    const low = label.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(r, low)) {
      return {
        label,
        os: low.includes('macos') ? 'macos' : low.includes('windows') ? 'windows' : low.includes('self') ? 'self-hosted' : 'linux',
        tier: low,
        ratePerMin: r[low],
        multiplierVsUbuntu: r['ubuntu-2core'] > 0 ? Number((r[low] / r['ubuntu-2core']).toFixed(2)) : 1,
        isSelfHosted: low.includes('self-hosted'),
        isLargerRunner: /(4core|8core|16core|32core|64core|96core|large|xlarge)/i.test(low)
      };
    }
  }

  if (joined.includes('self-hosted')) {
    return {
      label: labels.join(', ') || 'self-hosted',
      os: 'self-hosted',
      tier: 'self-hosted',
      ratePerMin: r['self-hosted'],
      multiplierVsUbuntu: 0,
      isSelfHosted: true,
      isLargerRunner: false
    };
  }

  // Detect core size if larger runner label e.g. ubuntu-latest-16-cores, linux-8core, windows-32-core
  const coreMatch = joined.match(/\b(96|64|32|16|8|4)[\s_-]?cores?\b/);
  const cores = coreMatch ? Number(coreMatch[1]) : null;

  if (joined.includes('macos')) {
    if (/(?:^|[-_\s])(xlarge|xl|m2-?pro)(?:$|[-_\s])/i.test(joined)) {
      return makeRunnerInfo(labels[0], 'macos', 'macos-xlarge', r['macos-xlarge'], r['ubuntu-2core'], true);
    }
    if (/(?:^|[-_\s])(large|l)(?:$|[-_\s])/i.test(joined) || cores === 12) {
      return makeRunnerInfo(labels[0], 'macos', 'macos-large', r['macos-large'], r['ubuntu-2core'], true);
    }
    return makeRunnerInfo(labels[0], 'macos', 'macos-standard', r['macos-standard'], r['ubuntu-2core'], false);
  }

  if (joined.includes('windows')) {
    if (cores && r[`windows-${cores}core`] !== undefined) {
      return makeRunnerInfo(labels[0], 'windows', `windows-${cores}core`, r[`windows-${cores}core`], r['ubuntu-2core'], true);
    }
    return makeRunnerInfo(labels[0], 'windows', 'windows-2core', r['windows-2core'], r['ubuntu-2core'], false);
  }

  // Linux / Ubuntu (default)
  if (joined.includes('slim')) {
    return makeRunnerInfo(labels[0], 'linux', 'ubuntu-slim', r['ubuntu-slim'], r['ubuntu-2core'], false);
  }
  if (cores && r[`ubuntu-${cores}core`] !== undefined) {
    return makeRunnerInfo(labels[0], 'linux', `ubuntu-${cores}core`, r[`ubuntu-${cores}core`], r['ubuntu-2core'], true);
  }
  if (joined.includes('-arm') || joined.includes('arm64')) {
    return makeRunnerInfo(labels[0], 'linux', 'ubuntu-arm', r['ubuntu-arm'], r['ubuntu-2core'], false);
  }
  return makeRunnerInfo(labels[0] || 'ubuntu-latest', 'linux', 'ubuntu-2core', r['ubuntu-2core'], r['ubuntu-2core'], false);
}

function makeRunnerInfo(label, os, tier, ratePerMin, ubuntuRate, isLargerRunner) {
  return {
    label: label || tier,
    os,
    tier,
    ratePerMin,
    multiplierVsUbuntu: ubuntuRate > 0 ? Number((ratePerMin / ubuntuRate).toFixed(2)) : 1,
    isSelfHosted: false,
    isLargerRunner
  };
}

/**
 * Expand `strategy.matrix` into concrete combination count and runner list.
 */
function expandJobMatrix(job, pricingProfile) {
  const matrix = job?.strategy?.matrix;
  const rawRunsOn = job?.['runs-on'] || 'ubuntu-latest';

  if (!matrix || typeof matrix !== 'object') {
    const runner = resolveRunnerPricing(rawRunsOn, pricingProfile);
    return {
      totalLegs: 1,
      dimensions: {},
      runners: [runner],
      averageRatePerMin: runner.ratePerMin,
      maxRatePerMin: runner.ratePerMin,
      hasMacos: runner.os === 'macos',
      hasWindows: runner.os === 'windows',
      hasMultipleOs: false,
      osValues: [runner.label],
      nonOsProduct: 1
    };
  }

  const dims = {};
  const dimKeys = [];
  for (const [k, v] of Object.entries(matrix)) {
    if (k === 'include' || k === 'exclude') continue;
    if (Array.isArray(v) && v.length > 0) {
      dims[k] = v;
      dimKeys.push(k);
    }
  }

  // Generate Cartesian combinations (capped safely at 256 for worst-case malformed files)
  let combos = [{}];
  for (const k of dimKeys) {
    const next = [];
    for (const base of combos) {
      for (const val of dims[k]) {
        next.push({ ...base, [k]: val });
        if (next.length >= 256) break;
      }
      if (next.length >= 256) break;
    }
    combos = next;
  }

  // Apply `exclude`
  if (Array.isArray(matrix.exclude)) {
    combos = combos.filter((combo) => {
      return !matrix.exclude.some((ex) => {
        if (!ex || typeof ex !== 'object') return false;
        return Object.entries(ex).every(([ek, ev]) => String(combo[ek]) === String(ev));
      });
    });
  }

  // Apply `include` (add extra combinations if they don't match an existing combination)
  if (Array.isArray(matrix.include)) {
    for (const inc of matrix.include) {
      if (!inc || typeof inc !== 'object') continue;
      const matchesExisting = combos.some((combo) =>
        Object.entries(inc).every(([ik, iv]) => !(ik in combo) || String(combo[ik]) === String(iv))
      );
      if (!matchesExisting || dimKeys.length === 0) {
        combos.push({ ...inc });
      } else {
        // Enrich matching combos with extra keys from include
        for (const combo of combos) {
          const allMatch = Object.entries(inc).every(([ik, iv]) => !(ik in combo) || String(combo[ik]) === String(iv));
          if (allMatch) Object.assign(combo, inc);
        }
      }
    }
  }

  if (combos.length === 0) combos = [{}];

  // Resolve `runs-on: ${{ matrix.os }}` or static runner for each leg
  const matrixExprMatch = typeof rawRunsOn === 'string' ? rawRunsOn.match(/\$\{\{\s*matrix\.([A-Za-z0-9_-]+)\s*\}\}/) : null;
  const runners = combos.map((combo) => {
    if (matrixExprMatch) {
      const prop = matrixExprMatch[1];
      return resolveRunnerPricing(combo[prop] || 'ubuntu-latest', pricingProfile);
    }
    return resolveRunnerPricing(rawRunsOn, pricingProfile);
  });

  const totalRate = runners.reduce((sum, x) => sum + x.ratePerMin, 0);
  const maxRate = runners.reduce((m, x) => Math.max(m, x.ratePerMin), 0);
  const osSet = new Set(runners.map((x) => x.os));
  const osKey = matrixExprMatch ? matrixExprMatch[1] : (dims.os ? 'os' : dims.runner ? 'runner' : null);
  const nonOsProduct = dimKeys
    .filter((k) => k !== osKey)
    .reduce((prod, k) => prod * dims[k].length, 1);

  return {
    totalLegs: combos.length,
    dimensions: dims,
    runners,
    averageRatePerMin: Number((totalRate / runners.length).toFixed(5)),
    maxRatePerMin: maxRate,
    hasMacos: runners.some((x) => x.os === 'macos'),
    hasWindows: runners.some((x) => x.os === 'windows'),
    hasMultipleOs: osSet.size > 1,
    osValues: [...new Set(runners.map((x) => x.label))],
    nonOsProduct
  };
}

/**
 * Parse a 5-field POSIX cron expression (`min hour dom mon dow`) and compute exact monthly run count (30-day month).
 */
function parseCronRunsPerMonth(cronExpr) {
  if (typeof cronExpr !== 'string') return null;
  const parts = cronExpr.trim().split(/\s+/);
  if (parts.length !== 5) return null;

  const [minF, hourF, domF, monF, dowF] = parts;

  function countField(field, minVal, maxVal) {
    const rangeSize = maxVal - minVal + 1;
    const segments = field.split(',');
    const values = new Set();

    for (const seg of segments) {
      const trimmed = seg.trim();
      if (!trimmed) continue;

      let base = trimmed;
      let step = 1;
      if (trimmed.includes('/')) {
        const [b, s] = trimmed.split('/');
        base = b;
        step = Number(s);
        if (!Number.isInteger(step) || step <= 0) return null;
      }

      let start = minVal;
      let end = maxVal;
      if (base === '*') {
        start = minVal;
        end = maxVal;
      } else if (base.includes('-')) {
        const [a, b] = base.split('-').map(Number);
        if (!Number.isInteger(a) || !Number.isInteger(b)) return null;
        start = Math.max(minVal, a);
        end = Math.min(maxVal, b);
      } else {
        const single = Number(base);
        if (!Number.isInteger(single)) return null;
        start = single;
        end = trimmed.includes('/') ? maxVal : single;
      }

      for (let v = start; v <= end; v += step) {
        if (v >= minVal && v <= maxVal) values.add(v);
      }
    }
    return values.size > 0 ? Math.min(rangeSize, values.size) : null;
  }

  const minsPerHour = countField(minF, 0, 59);
  const hoursPerDay = countField(hourF, 0, 23);
  const domCount = countField(domF, 1, 31);
  const monCount = countField(monF, 1, 12);
  const dowCount = countField(dowF, 0, 6);

  if (minsPerHour === null || hoursPerDay === null || domCount === null || monCount === null || dowCount === null) {
    return null;
  }

  // GitHub Actions shortest effective schedule interval is 5 minutes (12 runs/hour max)
  const effectiveMinsPerHour = Math.min(12, minsPerHour);
  let daysPerMonth = 30;
  if (domF !== '*' && dowF === '*') {
    daysPerMonth = Math.min(30, domCount);
  } else if (domF === '*' && dowF !== '*') {
    daysPerMonth = (dowCount / 7) * 30;
  } else if (domF !== '*' && dowF !== '*') {
    // POSIX cron ORs dom and dow
    daysPerMonth = Math.min(30, domCount + (dowCount / 7) * 30);
  }

  const monthFactor = monCount / 12;
  const runsPerMonth = Math.round(effectiveMinsPerHour * hoursPerDay * daysPerMonth * monthFactor);
  const intervalMinutes = runsPerMonth > 0 ? Number(((30 * 24 * 60) / runsPerMonth).toFixed(1)) : 43200;

  return {
    cron: cronExpr.trim(),
    runsPerMonth,
    intervalMinutes,
    throttledByGitHub5MinFloor: minsPerHour > 12
  };
}

function roundUsd(amount) {
  return Math.round((Number(amount) + Number.EPSILON) * 100) / 100;
}

exports.getPricingProfile = getPricingProfile;
exports.resolveRunnerPricing = resolveRunnerPricing;
exports.expandJobMatrix = expandJobMatrix;
exports.parseCronRunsPerMonth = parseCronRunsPerMonth;
exports.roundUsd = roundUsd;
exports.PRICING_PROFILES = PRICING_PROFILES;

};

// ===== MODULE ./rules.mjs =====
__moduleFactories['./rules.mjs'] = function(exports, module, __req) {
// RunnerBillGuard — 10 Deterministic GitHub Actions FinOps Billing Traps (RBG-001 .. RBG-010)

const SEVERITY_ORDER = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1
};

function severityMeetsThreshold(severity, threshold) {
  const s = SEVERITY_ORDER[String(severity || 'low').toLowerCase()] || 0;
  const t = SEVERITY_ORDER[String(threshold || 'none').toLowerCase()] || 99;
  return s >= t;
}

const RULES = {
  'RBG-001': {
    id: 'RBG-001',
    title: 'Missing timeout-minutes (360-Minute Default Hang Billing Trap)',
    category: 'runaway-hang-protection',
    defaultSeverity: 'high',
    description:
      'GitHub Actions jobs default to timeout-minutes: 360 (6 full hours). A single hung test, stalled network call, or interactive prompt burns up to 360 billed runner minutes ($22.32 on 2026 macos-latest / $28.80 classic / $36.72 on macos-xlarge) per incident.',
    remediation:
      'Set an explicit tight `timeout-minutes` on every job (e.g., `timeout-minutes: 15` for CI/tests, `5` for linters/cron checks).'
  },
  'RBG-002': {
    id: 'RBG-002',
    title: 'Missing Concurrency Auto-Cancel on Pull Request / Push Workflow',
    category: 'duplicate-run-waste',
    defaultSeverity: 'high',
    description:
      'Without `concurrency` and `cancel-in-progress: true`, every rapid commit or force-push on an open Pull Request leaves obsolete workflow runs executing in parallel, wasting 25%–45% of billable PR runner minutes.',
    remediation:
      'Add a workflow-level `concurrency` group keyed by PR number or ref with `cancel-in-progress: true` (or `${{ github.ref != \'refs/heads/main\' }}` for main branch safety).'
  },
  'RBG-003': {
    id: 'RBG-003',
    title: 'Uncached Package Manager / Toolchain Dependency Installs',
    category: 'dependency-cache-waste',
    defaultSeverity: 'medium',
    description:
      'Running `setup-node`, `setup-python`, `setup-go` (cache disabled/legacy), or Cargo/package installs without built-in caching or `actions/cache` forces full network downloads and cold builds on every run, adding 1.5–4+ billed minutes per job.',
    remediation:
      'Enable built-in caching (`cache: npm` / `pnpm` / `yarn` / `pip` / `poetry`) on setup actions, or add `Swatinem/rust-cache@v2` / `actions/cache@v4`.'
  },
  'RBG-004': {
    id: 'RBG-004',
    title: 'Unfiltered push / pull_request Trigger Runs Heavy CI on Docs-Only Edits',
    category: 'trigger-path-waste',
    defaultSeverity: 'medium',
    description:
      'Workflows triggered on `push` or `pull_request` without `paths` or `paths-ignore` run full build/test matrices even when commits only edit `README.md`, `docs/**`, or `LICENSE` files.',
    remediation:
      'Add `paths-ignore` (`**.md`, `docs/**`, `LICENSE`) or narrow `paths` filters to `push` and `pull_request` triggers.'
  },
  'RBG-005': {
    id: 'RBG-005',
    title: 'Over-Provisioned macOS / Windows / Larger Runner for OS-Agnostic Steps',
    category: 'runner-right-sizing',
    defaultSeverity: 'critical',
    description:
      'macOS runners cost ~10x Linux per minute ($0.062 vs $0.006 in 2026; $0.080 vs $0.008 classic) and Windows runners cost ~1.7x–2x Linux. Running pure JS/TS/Python/Go lint, formatting, or cross-platform unit tests on macOS/Windows burns up to 90% unnecessary compute spend.',
    remediation:
      'Switch OS-agnostic lint, typecheck, and unit-test jobs to `ubuntu-latest` (or `ubuntu-slim` for lightweight scripts) and reserve macOS/Windows strictly for OS-native builds.'
  },
  'RBG-006': {
    id: 'RBG-006',
    title: 'Matrix Explosion Without fail-fast or With Redundant OS x Version Pairs',
    category: 'matrix-optimization',
    defaultSeverity: 'high',
    description:
      'Large `strategy.matrix` combinations multiply every billed minute (and GitHub rounds every individual matrix job up to the next full minute). Setting `fail-fast: false` or multiplying expensive macOS/Windows runners across every runtime version causes steep CI bill inflation.',
    remediation:
      'Keep `fail-fast: true` on PR gates, run the full runtime version matrix on `ubuntu-latest`, and restrict `macos-latest` / `windows-latest` legs to the latest LTS runtime using `exclude` or `include`.'
  },
  'RBG-007': {
    id: 'RBG-007',
    title: 'Artifact Retention Left at 90-Day Default (Storage Billing Leak)',
    category: 'storage-retention-leak',
    defaultSeverity: 'medium',
    description:
      'GitHub Actions retains uploaded artifacts for 90 days by default and bills shared artifact storage continuously at $0.25 / GB-month beyond plan allowances. Retaining CI logs, test traces, or preview bundles for 90 days instead of 7 days multiplies accrued storage by ~12.8x.',
    remediation:
      'Set `retention-days: 7` (or `3`–`14`) under `with:` on `actions/upload-artifact` steps for non-release CI builds.'
  },
  'RBG-008': {
    id: 'RBG-008',
    title: 'Redundant Full-History actions/checkout (fetch-depth: 0) on Non-Release Job',
    category: 'checkout-bloat',
    defaultSeverity: 'medium',
    description:
      'Setting `fetch-depth: 0` downloads the entire Git commit graph and pack history on every run, slowing runner startup and pushing short jobs across GitHub whole-minute rounding boundaries.',
    remediation:
      'Remove `fetch-depth: 0` (defaults to shallow `fetch-depth: 1`) on non-release jobs, or use `fetch-depth: 2` if only parent-commit diffing is needed.'
  },
  'RBG-009': {
    id: 'RBG-009',
    title: 'Unpinned Floating @main / @master Action Reference (Supply-Chain & Cache-Bust Risk)',
    category: 'action-pinning-risk',
    defaultSeverity: 'high',
    description:
      'Referencing third-party actions via mutable `@main`, `@master`, `@HEAD`, or `@latest` refs exposes CI to upstream supply-chain compromise, surprise breaking changes that cause expensive rerun loops, and runner tool-cache invalidation.',
    remediation:
      'Pin external actions to an immutable 40-character commit SHA (with version tag comment) or at minimum a tagged release (`@v4`).'
  },
  'RBG-010': {
    id: 'RBG-010',
    title: 'High-Frequency Scheduled Cron Workflow (Silent $200–$1,000+/mo Private Repo Bleed)',
    category: 'cron-schedule-bleed',
    defaultSeverity: 'critical',
    description:
      'Polling cron schedules running every 5–15 minutes trigger 2,880 to 8,640 workflow runs per month. Because GitHub rounds every job up to a whole minute, frequent private-repo crons silently burn $50–$1,000+/month even when nothing changed.',
    remediation:
      'Reduce cron cadence to hourly (`0 * * * *`) or 6-hourly (`0 */6 * * *`), or move sub-15-minute polling to event webhooks / lightweight serverless triggers.'
  }
};

exports.severityMeetsThreshold = severityMeetsThreshold;
exports.SEVERITY_ORDER = SEVERITY_ORDER;
exports.RULES = RULES;

};

// ===== MODULE ./license.mjs =====
__moduleFactories['./license.mjs'] = function(exports, module, __req) {
// Air-Gapped ES256 (ECDSA P-256) Offline Pro License Verifier for RunnerBillGuard
// Zero outbound network calls, zero telemetry — SOC2 & enterprise FinOps safe.
const crypto = require('node:crypto');
const PRODUCT_ID = 'runnerbill-guard';
const TOKEN_PREFIX = 'RBGPRO-1.';

// Replaced deterministically by scripts/generate-pro-keys.mjs (PUBLIC KEY ONLY — safe for public repo)
const EMBEDDED_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEyzNgSIbdiUZmOEgnb39kZqDVJz0B
5q6fzHx7hFJvOLN54i9V5aBDNe2OKJrI4jMtGQzdqM0EjCLmowmS/N2kPA==
-----END PUBLIC KEY-----`;

const FREE_LIMITS = {
  maxWorkflows: 5,
  maxRepos: 1
};

function base64UrlToBuffer(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error('Invalid base64url encoding');
  }
  const padLen = (4 - (str.length % 4)) % 4;
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(base64, 'base64');
}

/**
 * Verify an offline ES256 RunnerBillGuard Pro license token.
 * Token format: RBGPRO-1.<base64url-json-payload>.<base64url-ieee-p1363-sig>
 */
function verifyLicenseKey(token, options = {}) {
  const publicKeyPem = options.publicKeyPem || EMBEDDED_PUBLIC_KEY_PEM;
  const repoOwner = (options.repoOwner || process.env.GITHUB_REPOSITORY_OWNER || '').toLowerCase();
  const now = options.now instanceof Date ? options.now : new Date();

  if (!token || typeof token !== 'string' || !token.trim()) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'No Pro license key provided — running Free Core tier (up to 5 workflows).'
    };
  }

  const trimmed = token.trim();
  if (!trimmed.startsWith(TOKEN_PREFIX)) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'Malformed license prefix (expected RBGPRO-1.<payload>.<signature>). Falling back to Free Core tier.'
    };
  }

  const body = trimmed.slice(TOKEN_PREFIX.length);
  const parts = body.split('.');
  if (parts.length !== 2) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'Malformed license structure. Falling back to Free Core tier.'
    };
  }

  const [payloadB64, sigB64] = parts;
  let payloadBuf;
  let sigBuf;
  try {
    payloadBuf = base64UrlToBuffer(payloadB64);
    sigBuf = base64UrlToBuffer(sigB64);
  } catch {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'Invalid base64url license token. Falling back to Free Core tier.'
    };
  }

  if (!publicKeyPem.includes('BEGIN PUBLIC KEY') || publicKeyPem.length < 100) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'Public verification key not configured in build.'
    };
  }

  let verified = false;
  try {
    const signingInput = Buffer.from(`${TOKEN_PREFIX}${payloadB64}`, 'utf8');
    verified = crypto.verify(
      'sha256',
      signingInput,
      { key: publicKeyPem, dsaEncoding: 'ieee-p1363' },
      sigBuf
    );
  } catch {
    verified = false;
  }

  if (!verified) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'Cryptographic ES256 signature verification failed. Falling back to Free Core tier.'
    };
  }

  let payload;
  try {
    payload = JSON.parse(payloadBuf.toString('utf8'));
  } catch {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'License payload JSON corrupted. Falling back to Free Core tier.'
    };
  }

  if (payload.product !== PRODUCT_ID) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: payload.keyId || null,
      org: null,
      reason: `License product mismatch (${payload.product || 'unknown'}). Falling back to Free Core tier.`
    };
  }

  if (!['team', 'org', 'agency', 'pro'].includes(String(payload.tier || '').toLowerCase())) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: payload.keyId || null,
      org: null,
      reason: 'Unsupported license tier. Falling back to Free Core tier.'
    };
  }

  if (payload.expiresAt) {
    const exp = new Date(payload.expiresAt);
    if (Number.isNaN(exp.getTime()) || now > exp) {
      return {
        valid: false,
        tier: 'free',
        isPro: false,
        keyId: payload.keyId || null,
        org: payload.org || null,
        reason: `License ${payload.keyId || ''} expired on ${payload.expiresAt}. Falling back to Free Core tier.`
      };
    }
  }

  if (payload.org && payload.org !== '*' && repoOwner) {
    const allowedOrgs = Array.isArray(payload.org)
      ? payload.org.map((o) => String(o).toLowerCase())
      : [String(payload.org).toLowerCase()];
    if (!allowedOrgs.includes(repoOwner)) {
      return {
        valid: false,
        tier: 'free',
        isPro: false,
        keyId: payload.keyId || null,
        org: payload.org,
        reason: `License ${payload.keyId || ''} is scoped to org "${allowedOrgs.join(', ')}", not "${repoOwner}".`
      };
    }
  }

  return {
    valid: true,
    tier: String(payload.tier).toLowerCase(),
    isPro: true,
    keyId: payload.keyId || 'PRO',
    org: payload.org || '*',
    issuedAt: payload.issuedAt || null,
    expiresAt: payload.expiresAt || null,
    reason: `Verified offline ES256 Pro license (${payload.tier}, keyId=${payload.keyId || 'PRO'}).`
  };
}

exports.verifyLicenseKey = verifyLicenseKey;
exports.PRODUCT_ID = PRODUCT_ID;
exports.TOKEN_PREFIX = TOKEN_PREFIX;
exports.EMBEDDED_PUBLIC_KEY_PEM = EMBEDDED_PUBLIC_KEY_PEM;
exports.FREE_LIMITS = FREE_LIMITS;

};

// ===== MODULE ./analyzer.mjs =====
__moduleFactories['./analyzer.mjs'] = function(exports, module, __req) {
// RunnerBillGuard — Deterministic 10-Rule Static FinOps Analyzer for .github/workflows/*.yml
const fs = require('node:fs');
const path = require('node:path');
const { parseWorkflowYaml } = __req('./yaml-parser.mjs');
const { getPricingProfile, resolveRunnerPricing, expandJobMatrix, parseCronRunsPerMonth, roundUsd } = __req('./pricing.mjs');
const { RULES } = __req('./rules.mjs');
const { FREE_LIMITS } = __req('./license.mjs');
const WORKFLOW_EXT_RE = /\.(ya?ml)$/i;

const MACOS_NATIVE_RE =
  /\b(xcode|xcodebuild|xcrun|swift\b|swiftc|pod\s+install|cocoapods|fastlane|brew\s+|codesign|notarytool|simctl|pkgbuild|productbuild|create-dmg|apple-actions|ios|macos-app|electron-builder|tauri|capacitor|react-native)\b/i;

const WINDOWS_NATIVE_RE =
  /\b(msbuild|devenv|choco\s+|chocolatey|winget|signtool|makensis|nsis|wix|candle\.exe|light\.exe|vswhere|vcvars|msvc|windows-sdk|electron-builder|tauri|winui|wpf|inno|setup-msbuild)\b/i;

const OS_AGNOSTIC_RE =
  /\b(eslint|prettier|biome|oxlint|stylelint|tsc\b|typecheck|npm\s+(ci|install|run|test)|yarn\s+|pnpm\s+|bun\s+|vitest|jest|mocha|node\s+--test|pytest|ruff|flake8|black\b|mypy|pylint|golangci-lint|go\s+(test|vet|fmt)|markdownlint|actionlint|yamllint|terraform\s+(fmt|validate)|hadolint|shellcheck)\b/i;

const HISTORY_NEEDED_RE =
  /\b(semantic-release|changesets|goreleaser|release-please|release-drafter|changelog|sonar|sonarqube|codeql|gitleaks|trufflehog|git\s+(log|rev-list|blame|describe|diff\s+origin|shortlog)|nx\s+affected|turbo\b.*--filter|version-bump|conventional-changelog)\b/i;

const FLOATING_REF_RE = /^@(main|master|head|develop|dev|latest|trunk|next)$/i;

/**
 * Normalize GitHub Actions `on:` block into `{ triggers: Record<string, any>, names: string[] }`.
 */
function normalizeTriggers(rawOn) {
  const triggers = {};
  if (typeof rawOn === 'string') {
    triggers[rawOn.trim()] = {};
  } else if (Array.isArray(rawOn)) {
    for (const item of rawOn) {
      if (typeof item === 'string' && item.trim()) {
        triggers[item.trim()] = {};
      }
    }
  } else if (rawOn && typeof rawOn === 'object') {
    for (const [k, v] of Object.entries(rawOn)) {
      triggers[k] = v && typeof v === 'object' ? v : {};
    }
  }
  return {
    triggers,
    names: Object.keys(triggers)
  };
}

/**
 * Discover `.github/workflows/*.yml` files across 1 or more repository paths (Free capped at 1 repo / 5 workflows).
 */
function discoverWorkflowFiles({ rootDir, workflowPath = '.github/workflows', repoPaths = [], isPro = false }) {
  const candidates = [];
  const seenAbs = new Set();

  const repoRoots =
    Array.isArray(repoPaths) && repoPaths.length > 0
      ? repoPaths.map((p) => path.resolve(rootDir, p))
      : [path.resolve(rootDir)];

  const allowedRepos = isPro ? repoRoots : repoRoots.slice(0, FREE_LIMITS.maxRepos);
  const truncatedRepos = Math.max(0, repoRoots.length - allowedRepos.length);

  for (const repoRoot of allowedRepos) {
    const repoName = path.basename(repoRoot);
    const targetPath = path.isAbsolute(workflowPath) ? workflowPath : path.join(repoRoot, workflowPath);

    if (!fs.existsSync(targetPath)) continue;
    const stat = fs.statSync(targetPath);

    if (stat.isFile()) {
      if (WORKFLOW_EXT_RE.test(targetPath) && !seenAbs.has(targetPath)) {
        seenAbs.add(targetPath);
        candidates.push({
          absPath: targetPath,
          repo: repoName,
          relPath: path.relative(repoRoot, targetPath).replace(/\\/g, '/')
        });
      }
    } else if (stat.isDirectory()) {
      const entries = fs.readdirSync(targetPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (!entry.isFile() || !WORKFLOW_EXT_RE.test(entry.name)) continue;
        const abs = path.join(targetPath, entry.name);
        if (!seenAbs.has(abs)) {
          seenAbs.add(abs);
          candidates.push({
            absPath: abs,
            repo: repoName,
            relPath: path.relative(repoRoot, abs).replace(/\\/g, '/')
          });
        }
      }
    }
  }

  const maxAllowed = isPro ? candidates.length : FREE_LIMITS.maxWorkflows;
  const files = candidates.slice(0, maxAllowed);
  const truncatedWorkflows = Math.max(0, candidates.length - files.length);

  return {
    totalDiscovered: candidates.length,
    files,
    truncatedWorkflows,
    truncatedRepos,
    reposScanned: allowedRepos.map((r) => path.basename(r))
  };
}

function estimateJobMinutes(job, fallbackMinutes) {
  const steps = Array.isArray(job?.steps) ? job.steps : [];
  if (steps.length === 0) return Math.max(1, Math.ceil(fallbackMinutes));
  const text = steps.map((s) => `${s?.name || ''} ${s?.uses || ''} ${s?.run || ''}`).join('\n').toLowerCase();

  let mins = Math.max(2, Math.min(12, Math.ceil(steps.length * 1.1)));
  if (/\b(docker\s+build|buildx|playwright|cypress|e2e|cargo\s+build|xcodebuild|gradle|maven)\b/.test(text)) {
    mins = Math.max(mins, 10);
  } else if (/\b(npm\s+run\s+build|next\s+build|vite\s+build|webpack|pytest|go\s+test|cargo\s+test)\b/.test(text)) {
    mins = Math.max(mins, 6);
  } else if (/\b(eslint|prettier|lint|typecheck|tsc|actionlint|yamllint)\b/.test(text) && steps.length <= 4) {
    mins = Math.min(mins, 4);
  }
  // Blend with user baseline fallback
  return Math.max(1, Math.ceil((mins + fallbackMinutes) / 2));
}

function isJobDeploymentOnly(job, triggerInfo) {
  const hasEnv = Boolean(job?.environment);
  const hasPr = Boolean(triggerInfo.triggers.pull_request || triggerInfo.triggers.pull_request_target);
  const pushCfg = triggerInfo.triggers.push;
  const tagOnlyPush = Boolean(pushCfg && (pushCfg.tags || pushCfg['tags-ignore']) && !pushCfg.branches);
  return hasEnv && !hasPr && (tagOnlyPush || !pushCfg);
}

function makeFinding({
  ruleId,
  severity,
  repo,
  file,
  line,
  col = 1,
  jobId = null,
  message,
  monthlyWasteMinUsd = 0,
  monthlyWasteMaxUsd = 0,
  singleHangExposureUsd = null,
  patchYaml = '',
  evidence = {}
}) {
  const rule = RULES[ruleId];
  return {
    ruleId,
    title: rule.title,
    category: rule.category,
    severity: severity || rule.defaultSeverity,
    repo,
    file,
    line: Math.max(1, Number(line) || 1),
    col: Math.max(1, Number(col) || 1),
    jobId,
    message,
    remediation: rule.remediation,
    monthlyWasteMinUsd: roundUsd(Math.max(0, monthlyWasteMinUsd)),
    monthlyWasteMaxUsd: roundUsd(Math.max(monthlyWasteMinUsd, monthlyWasteMaxUsd)),
    ...(singleHangExposureUsd !== null ? { singleHangExposureUsd: roundUsd(singleHangExposureUsd) } : {}),
    patchYaml,
    evidence
  };
}

/**
 * Analyze a single workflow YAML string against all 10 FinOps billing traps.
 */
function analyzeWorkflowContent({
  content,
  file = '.github/workflows/ci.yml',
  repo = 'local',
  pricingProfile = getPricingProfile('2026'),
  estimatedMonthlyRuns = 120,
  estimatedJobMinutes = 6,
  apiCalibration = null
}) {
  const parsed = parseWorkflowYaml(content);
  const wf = parsed.data || {};
  const lines = parsed.lines || {};
  const findings = [];

  const wfName = typeof wf.name === 'string' ? wf.name : path.basename(file);
  const triggerInfo = normalizeTriggers(wf.on);
  const jobsObj = wf.jobs && typeof wf.jobs === 'object' && !Array.isArray(wf.jobs) ? wf.jobs : {};
  const jobEntries = Object.entries(jobsObj);

  // Calibrate monthly run volume from optional Pro live GitHub API data if matched
  const calibrated =
    apiCalibration && (apiCalibration[file] || apiCalibration[path.basename(file)] || apiCalibration[wfName]);
  const monthlyRuns = calibrated?.monthlyRuns > 0 ? calibrated.monthlyRuns : estimatedMonthlyRuns;
  const calibrationSource = calibrated?.monthlyRuns > 0 ? 'github-api-30d' : 'static-heuristic';

  // Aggregate workflow-level job compute profile
  const jobProfiles = [];
  let workflowTotalCostPerRun = 0;
  let workflowTotalMatrixLegs = 0;
  let workflowHasMacos = false;
  let workflowHasWindows = false;
  let workflowHasHeavyStep = false;

  for (const [jobId, job] of jobEntries) {
    if (!job || typeof job !== 'object') continue;
    const isReusableCaller = typeof job.uses === 'string' && !job.steps;
    const matrix = expandJobMatrix(job, pricingProfile);
    const estMins = calibrated?.avgJobMinutes > 0 ? Math.ceil(calibrated.avgJobMinutes) : estimateJobMinutes(job, estimatedJobMinutes);
    const jobCostPerRun = matrix.runners.reduce((sum, r) => sum + r.ratePerMin * Math.ceil(estMins), 0);

    workflowTotalCostPerRun += jobCostPerRun;
    workflowTotalMatrixLegs += matrix.totalLegs;
    if (matrix.hasMacos) workflowHasMacos = true;
    if (matrix.hasWindows) workflowHasWindows = true;

    const steps = Array.isArray(job.steps) ? job.steps : [];
    const combinedJobText = `${wfName} ${jobId} ${job.name || ''} ${steps.map((s) => `${s?.name || ''} ${s?.uses || ''} ${s?.run || ''}`).join(' ')}`;
    if (
      steps.length >= 2 ||
      /\b(build|test|docker|compile|install|pytest|jest|vitest|cargo|go\s+test|npm\s+ci|webpack|next)\b/i.test(combinedJobText)
    ) {
      workflowHasHeavyStep = true;
    }

    jobProfiles.push({
      jobId,
      job,
      isReusableCaller,
      matrix,
      estMins,
      jobCostPerRun,
      steps,
      combinedJobText,
      line: lines[`jobs.${jobId}`] || 1
    });
  }

  // ===== RULE 10 (RBG-010): High-Frequency Scheduled Cron Bleed =====
  const schedules = Array.isArray(triggerInfo.triggers.schedule) ? triggerInfo.triggers.schedule : [];
  let highestCronRunsPerMonth = 0;

  for (let i = 0; i < schedules.length; i++) {
    const sched = schedules[i];
    const cronStr = typeof sched === 'string' ? sched : sched?.cron;
    const cronInfo = parseCronRunsPerMonth(cronStr);
    if (!cronInfo) continue;

    highestCronRunsPerMonth = Math.max(highestCronRunsPerMonth, cronInfo.runsPerMonth);

    // Trigger when cron runs every <= 30 min (>= 1440 runs/mo); Critical when <= 15 min (>= 2880 runs/mo)
    if (cronInfo.runsPerMonth >= 1440) {
      const cronLine = lines[`on.schedule.${i}.cron`] || lines[`on.schedule.${i}`] || lines['on.schedule'] || lines['on'] || 1;
      const effectiveCostPerRun = Math.max(workflowTotalCostPerRun, pricingProfile.rates['ubuntu-2core'] * 2);
      // Min assumes 1-2 min billed jobs; Max assumes estimated job duration across all jobs/matrix legs
      const minPerRun = jobProfiles.reduce(
        (sum, jp) => sum + jp.matrix.runners.reduce((s, r) => s + r.ratePerMin * Math.max(1, Math.min(2, jp.estMins)), 0),
        0
      ) || pricingProfile.rates['ubuntu-2core'];
      const maxPerRun = Math.max(minPerRun * 1.8, effectiveCostPerRun);

      // Savings comparing current cron vs 6-hourly (120 runs/mo) or hourly (720 runs/mo)
      const savingsFactorLow = Math.max(0.7, (cronInfo.runsPerMonth - 720) / cronInfo.runsPerMonth);
      const savingsFactorHigh = Math.max(0.85, (cronInfo.runsPerMonth - 120) / cronInfo.runsPerMonth);

      const wasteMin = cronInfo.runsPerMonth * minPerRun * savingsFactorLow;
      const wasteMax = cronInfo.runsPerMonth * maxPerRun * savingsFactorHigh;
      const severity = cronInfo.runsPerMonth >= 2880 ? 'critical' : 'high';

      findings.push(
        makeFinding({
          ruleId: 'RBG-010',
          severity,
          repo,
          file,
          line: cronLine,
          message: `Scheduled cron "${cronInfo.cron}" triggers ~${cronInfo.runsPerMonth.toLocaleString()} runs/month (every ~${cronInfo.intervalMinutes} min). On a private repo this silently burns $${roundUsd(wasteMin).toFixed(2)}–$${roundUsd(wasteMax).toFixed(2)}/month.`,
          monthlyWasteMinUsd: wasteMin,
          monthlyWasteMaxUsd: wasteMax,
          patchYaml: `on:\n  schedule:\n    # Reduced from '${cronInfo.cron}' (~${cronInfo.runsPerMonth.toLocaleString()} runs/mo) -> 120 runs/mo (~95%+ savings)\n    - cron: '0 */6 * * *'`,
          evidence: {
            cron: cronInfo.cron,
            runsPerMonth: cronInfo.runsPerMonth,
            intervalMinutes: cronInfo.intervalMinutes,
            throttledByGitHub5MinFloor: cronInfo.throttledByGitHub5MinFloor
          }
        })
      );
    }
  }

  // Effective run volume for push/PR-based rules
  const hasPrTrigger = Boolean(triggerInfo.triggers.pull_request || triggerInfo.triggers.pull_request_target);
  const hasPushTrigger = Boolean(triggerInfo.triggers.push);
  const isCronOnly = schedules.length > 0 && !hasPrTrigger && !hasPushTrigger;
  const effectiveMonthlyRuns = isCronOnly && highestCronRunsPerMonth > 0 ? highestCronRunsPerMonth : monthlyRuns;

  // ===== RULE 2 (RBG-002): Missing Concurrency Cancel-In-Progress on PR/Push =====
  if (hasPrTrigger || hasPushTrigger) {
    const topConc = wf.concurrency;
    const allJobsHaveConc =
      jobProfiles.length > 0 &&
      jobProfiles.every((jp) => jp.isReusableCaller || isJobDeploymentOnly(jp.job, triggerInfo) || Boolean(jp.job.concurrency));
    const allDeployOnly = jobProfiles.length > 0 && jobProfiles.every((jp) => isJobDeploymentOnly(jp.job, triggerInfo));

    if (!allDeployOnly && !allJobsHaveConc) {
      let hasCancelInProgress = false;
      if (topConc && typeof topConc === 'object') {
        const cip = topConc['cancel-in-progress'];
        if (cip === true || (typeof cip === 'string' && (cip.toLowerCase() === 'true' || cip.includes('${{')))) {
          hasCancelInProgress = true;
        }
      }

      if (!hasCancelInProgress) {
        const concLine = lines['concurrency'] || lines['on'] || 1;
        const baseMonthlySpend = workflowTotalCostPerRun * monthlyRuns;
        const wasteMin = Math.max(1.5, baseMonthlySpend * 0.2);
        const wasteMax = Math.max(wasteMin * 2, baseMonthlySpend * 0.42);
        const severity = hasPrTrigger || workflowHasMacos || workflowTotalMatrixLegs >= 3 ? 'high' : 'medium';

        findings.push(
          makeFinding({
            ruleId: 'RBG-002',
            severity,
            repo,
            file,
            line: concLine,
            message: topConc
              ? `Workflow defines \`concurrency\` without \`cancel-in-progress: true\`, leaving obsolete ${hasPrTrigger ? 'pull_request' : 'push'} runs burning duplicate runner minutes.`
              : `Workflow triggers on \`${hasPrTrigger ? 'pull_request' : 'push'}\` without \`concurrency: { cancel-in-progress: true }\`, wasting ~20%–42% of runner minutes on force-pushes & rapid commits.`,
            monthlyWasteMinUsd: wasteMin,
            monthlyWasteMaxUsd: wasteMax,
            patchYaml: `concurrency:\n  group: \${{ github.workflow }}-\${{ github.event.pull_request.number || github.ref }}\n  cancel-in-progress: true`,
            evidence: {
              triggers: triggerInfo.names,
              hasExistingConcurrency: Boolean(topConc),
              monthlyRuns,
              calibrationSource
            }
          })
        );
      }
    }
  }

  // ===== RULE 4 (RBG-004): Unfiltered push/pull_request Missing paths-ignore =====
  if ((hasPrTrigger || hasPushTrigger) && workflowHasHeavyStep) {
    const unfilteredTriggers = [];
    for (const trigName of ['push', 'pull_request', 'pull_request_target']) {
      if (!Object.prototype.hasOwnProperty.call(triggerInfo.triggers, trigName)) continue;
      const cfg = triggerInfo.triggers[trigName] || {};
      const hasPathsFilter = Boolean(cfg.paths || cfg['paths-ignore'] || cfg.tags);
      if (!hasPathsFilter) {
        unfilteredTriggers.push(trigName);
      }
    }

    if (unfilteredTriggers.length > 0) {
      const trigLine = lines[`on.${unfilteredTriggers[0]}`] || lines['on'] || 1;
      const baseMonthlySpend = workflowTotalCostPerRun * monthlyRuns;
      const wasteMin = Math.max(0.8, baseMonthlySpend * 0.1);
      const wasteMax = Math.max(wasteMin * 2, baseMonthlySpend * 0.22);
      const severity = workflowHasMacos || workflowTotalMatrixLegs >= 4 ? 'high' : 'medium';

      const patchBlocks = unfilteredTriggers
        .map(
          (t) =>
            `  ${t}:\n    paths-ignore:\n      - '**.md'\n      - 'docs/**'\n      - 'LICENSE'`
        )
        .join('\n');

      findings.push(
        makeFinding({
          ruleId: 'RBG-004',
          severity,
          repo,
          file,
          line: trigLine,
          message: `Trigger(s) \`${unfilteredTriggers.join(', ')}\` have no \`paths-ignore\` / \`paths\` filter — full CI runs on README.md & docs-only commits (~10%–22% avoidable runs).`,
          monthlyWasteMinUsd: wasteMin,
          monthlyWasteMaxUsd: wasteMax,
          patchYaml: `on:\n${patchBlocks}`,
          evidence: {
            unfilteredTriggers,
            workflowTotalCostPerRun: roundUsd(workflowTotalCostPerRun)
          }
        })
      );
    }
  }

  // ===== PER-JOB RULES: RBG-001, RBG-003, RBG-005, RBG-006, RBG-007, RBG-008, RBG-009 =====
  for (const jp of jobProfiles) {
    const { jobId, job, isReusableCaller, matrix, estMins, steps, combinedJobText, line: jobLine } = jp;
    if (isReusableCaller) continue;

    // --- RULE 1 (RBG-001): Missing timeout-minutes ---
    const rawTimeout = job['timeout-minutes'];
    const numericTimeout = typeof rawTimeout === 'number' ? rawTimeout : Number(rawTimeout);
    const hasValidTimeout = rawTimeout !== undefined && rawTimeout !== null && !Number.isNaN(numericTimeout) && numericTimeout > 0 && numericTimeout <= 120;

    if (!hasValidTimeout) {
      const hangMins = !Number.isNaN(numericTimeout) && numericTimeout > 120 ? numericTimeout : 360;
      const maxRunner = matrix.runners.reduce((a, b) => (b.ratePerMin > a.ratePerMin ? b : a), matrix.runners[0]);
      const singleHangExposure = hangMins * maxRunner.ratePerMin;
      const allLegsHangExposure = hangMins * matrix.runners.reduce((s, r) => s + r.ratePerMin, 0);
      // Expected monthly exposure: 0.5–2 hung jobs/mo (more realistic than assuming every run hangs!)
      const wasteMin = singleHangExposure * 0.5;
      const wasteMax = Math.max(singleHangExposure * 2, allLegsHangExposure * 0.5);
      const severity = matrix.hasMacos || matrix.runners.some((r) => r.isLargerRunner) ? 'high' : matrix.hasWindows ? 'high' : 'medium';
      const suggestedTimeout = Math.max(10, Math.min(30, estMins * 3));

      findings.push(
        makeFinding({
          ruleId: 'RBG-001',
          severity,
          repo,
          file,
          line: jobLine,
          jobId,
          message:
            rawTimeout !== undefined
              ? `Job \`${jobId}\` sets an oversized \`timeout-minutes: ${rawTimeout}\` (single hang burns $${roundUsd(singleHangExposure).toFixed(2)} on ${maxRunner.label} at $${maxRunner.ratePerMin}/min).`
              : `Job \`${jobId}\` omits \`timeout-minutes\` (defaults to 360 min = $${roundUsd(singleHangExposure).toFixed(2)} burned per hung ${maxRunner.label} job at $${maxRunner.ratePerMin}/min).`,
          monthlyWasteMinUsd: wasteMin,
          monthlyWasteMaxUsd: wasteMax,
          singleHangExposureUsd: singleHangExposure,
          patchYaml: `jobs:\n  ${jobId}:\n    timeout-minutes: ${suggestedTimeout}`,
          evidence: {
            jobId,
            defaultTimeoutMinutes: hangMins,
            maxRatePerMin: maxRunner.ratePerMin,
            runner: maxRunner.label,
            singleHangExposureUsd: roundUsd(singleHangExposure)
          }
        })
      );
    }

    // --- RULE 5 (RBG-005): Over-Provisioned macOS / Windows / Larger Runners for OS-Agnostic Steps ---
    const ubuntuRate = pricingProfile.rates['ubuntu-2core'];
    const hasMacosNative = MACOS_NATIVE_RE.test(combinedJobText);
    const hasWindowsNative = WINDOWS_NATIVE_RE.test(combinedJobText);
    const hasOsAgnostic = OS_AGNOSTIC_RE.test(combinedJobText);
    const isSingleExpensiveRunner =
      !matrix.hasMultipleOs &&
      (matrix.hasMacos || matrix.hasWindows || matrix.runners.some((r) => r.isLargerRunner && r.ratePerMin >= ubuntuRate * 3));
    const isLintOnlyMatrix =
      matrix.hasMultipleOs &&
      (matrix.hasMacos || matrix.hasWindows) &&
      /\b(lint|format|prettier|eslint|typecheck|tsc|markdownlint|actionlint|ruff|flake8)\b/i.test(combinedJobText) &&
      !hasMacosNative &&
      !hasWindowsNative;

    if (
      (isSingleExpensiveRunner &&
        ((matrix.hasMacos && !hasMacosNative) ||
          (matrix.hasWindows && !hasWindowsNative) ||
          (!matrix.hasMacos && !matrix.hasWindows && hasOsAgnostic && !/\b(docker|compile|rust|c\+\+|cmake|webpack|e2e)\b/i.test(combinedJobText)))) ||
      isLintOnlyMatrix
    ) {
      const runsOnLine = lines[`jobs.${jobId}.runs-on`] || jobLine;
      const expensiveDeltaPerMin = matrix.runners.reduce(
        (sum, r) => sum + Math.max(0, r.ratePerMin - ubuntuRate),
        0
      );
      const wasteMin = expensiveDeltaPerMin * Math.max(1, estMins * 0.7) * effectiveMonthlyRuns;
      const wasteMax = expensiveDeltaPerMin * Math.max(2, estMins * 1.3) * effectiveMonthlyRuns;
      const severity = matrix.hasMacos ? 'critical' : 'high';
      const primaryRunner = matrix.runners.find((r) => r.ratePerMin > ubuntuRate) || matrix.runners[0];

      findings.push(
        makeFinding({
          ruleId: 'RBG-005',
          severity,
          repo,
          file,
          line: runsOnLine,
          jobId,
          message: `Job \`${jobId}\` runs OS-agnostic steps on \`${primaryRunner.label}\` ($${primaryRunner.ratePerMin}/min, ${primaryRunner.multiplierVsUbuntu}x Linux) with no OS-native toolchain detected. Switching to \`ubuntu-latest\` ($${ubuntuRate}/min) saves ~$${roundUsd(wasteMin).toFixed(2)}–$${roundUsd(wasteMax).toFixed(2)}/month.`,
          monthlyWasteMinUsd: wasteMin,
          monthlyWasteMaxUsd: wasteMax,
          patchYaml: `jobs:\n  ${jobId}:\n    runs-on: ubuntu-latest # Replaces ${primaryRunner.label} ($${primaryRunner.ratePerMin}/min -> $${ubuntuRate}/min)`,
          evidence: {
            jobId,
            currentRunner: primaryRunner.label,
            currentRatePerMin: primaryRunner.ratePerMin,
            ubuntuRatePerMin: ubuntuRate,
            multiplierVsUbuntu: primaryRunner.multiplierVsUbuntu
          }
        })
      );
    }

    // --- RULE 6 (RBG-006): Matrix Explosion / fail-fast: false / Redundant OS x Version Pairs ---
    if (job.strategy && job.strategy.matrix) {
      const failFastExplicitFalse = job.strategy['fail-fast'] === false || String(job.strategy['fail-fast']).toLowerCase() === 'false';
      const redundantOsVersionMatrix = matrix.hasMultipleOs && (matrix.hasMacos || matrix.hasWindows) && matrix.nonOsProduct >= 2 && matrix.totalLegs >= 6;
      const largeUnconstrainedMatrix = matrix.totalLegs >= 8;
      const macosFailFastFalse = failFastExplicitFalse && matrix.totalLegs >= 4;

      if (redundantOsVersionMatrix || largeUnconstrainedMatrix || macosFailFastFalse) {
        const stratLine = lines[`jobs.${jobId}.strategy`] || lines[`jobs.${jobId}.strategy.matrix`] || jobLine;
        // Estimate waste from fail-fast: false (~25% PRs fail early, wasting remaining legs) + redundant macOS/Windows older-version legs
        const totalMatrixCostPerRun = matrix.runners.reduce((s, r) => s + r.ratePerMin * estMins, 0);
        let savingsFractionLow = 0.25;
        let savingsFractionHigh = 0.5;
        if (redundantOsVersionMatrix) {
          // Keeping all runtime versions on ubuntu + only latest runtime on macOS/Windows cuts expensive OS legs by (nonOsProduct-1)/nonOsProduct
          const expensiveCost = matrix.runners
            .filter((r) => r.os === 'macos' || r.os === 'windows')
            .reduce((s, r) => s + r.ratePerMin * estMins, 0);
          const trimRatio = (matrix.nonOsProduct - 1) / matrix.nonOsProduct;
          const trimShare = totalMatrixCostPerRun > 0 ? (expensiveCost * trimRatio) / totalMatrixCostPerRun : 0.35;
          savingsFractionLow = Math.max(0.25, trimShare * 0.85);
          savingsFractionHigh = Math.min(0.75, trimShare + (failFastExplicitFalse ? 0.18 : 0.1));
        }

        const wasteMin = totalMatrixCostPerRun * effectiveMonthlyRuns * savingsFractionLow;
        const wasteMax = totalMatrixCostPerRun * effectiveMonthlyRuns * savingsFractionHigh;
        const severity = wasteMax >= 50 || (matrix.hasMacos && failFastExplicitFalse) ? 'critical' : 'high';

        const reasons = [];
        if (failFastExplicitFalse) reasons.push('`fail-fast: false` keeps burning remaining matrix jobs after a failure');
        if (redundantOsVersionMatrix) reasons.push(`cross-multiplies ${matrix.osValues.join('/')} x ${matrix.nonOsProduct} runtime versions (${matrix.totalLegs} legs/run)`);
        if (largeUnconstrainedMatrix && !redundantOsVersionMatrix) reasons.push(`${matrix.totalLegs} matrix legs per run (each rounded up to whole minutes)`);

        findings.push(
          makeFinding({
            ruleId: 'RBG-006',
            severity,
            repo,
            file,
            line: stratLine,
            jobId,
            message: `Job \`${jobId}\` matrix explosion (${matrix.totalLegs} jobs/run): ${reasons.join('; ')}. Estimated waste: $${roundUsd(wasteMin).toFixed(2)}–$${roundUsd(wasteMax).toFixed(2)}/month.`,
            monthlyWasteMinUsd: wasteMin,
            monthlyWasteMaxUsd: wasteMax,
            patchYaml: `jobs:\n  ${jobId}:\n    strategy:\n      fail-fast: true\n      matrix:\n        # Run full version matrix on ubuntu-latest; restrict macos/windows to latest LTS via include/exclude\n        os: [ubuntu-latest]\n        include:\n          - os: macos-latest\n            node-version: 22`,
            evidence: {
              jobId,
              totalLegs: matrix.totalLegs,
              failFastExplicitFalse,
              hasMacos: matrix.hasMacos,
              nonOsProduct: matrix.nonOsProduct
            }
          })
        );
      }
    }

    // --- PER-STEP CHECKS: RBG-003, RBG-007, RBG-008, RBG-009 ---
    const jobHasExternalCacheAction = steps.some((s) =>
      /\b(actions\/cache|swatinem\/rust-cache|mozilla-actions\/sccache-action|gradle\/actions\/setup-gradle|actions-rs\/cache)\b/i.test(
        String(s?.uses || '')
      )
    );
    const flaggedCacheEcosystems = new Set();

    for (let sIdx = 0; sIdx < steps.length; sIdx++) {
      const step = steps[sIdx];
      if (!step || typeof step !== 'object') continue;
      const stepLine = lines[`jobs.${jobId}.steps.${sIdx}`] || jobLine;
      const uses = typeof step.uses === 'string' ? step.uses.trim() : '';
      const runCmd = typeof step.run === 'string' ? step.run : '';
      const withObj = step.with && typeof step.with === 'object' ? step.with : {};

      // --- RULE 3 (RBG-003): Uncached Dependency Installs ---
      if (!jobHasExternalCacheAction) {
        const isSetupNode = /^actions\/setup-node@/i.test(uses);
        const isSetupPython = /^actions\/setup-python@/i.test(uses);
        const isSetupGo = /^actions\/setup-go@/i.test(uses);
        const isSetupJava = /^actions\/setup-java@/i.test(uses);

        let missingCacheEco = null;
        let cachePatch = '';

        if (isSetupNode && !withObj.cache && !flaggedCacheEcosystems.has('node')) {
          missingCacheEco = 'Node.js (`actions/setup-node`)';
          const mgr = /\bpnpm\b/i.test(combinedJobText) ? 'pnpm' : /\byarn\b/i.test(combinedJobText) ? 'yarn' : 'npm';
          cachePatch = `- uses: ${uses}\n  with:\n    node-version: ${withObj['node-version'] || 22}\n    cache: '${mgr}'`;
          flaggedCacheEcosystems.add('node');
        } else if (isSetupPython && !withObj.cache && !flaggedCacheEcosystems.has('python')) {
          missingCacheEco = 'Python (`actions/setup-python`)';
          const mgr = /\bpoetry\b/i.test(combinedJobText) ? 'poetry' : /\bpipenv\b/i.test(combinedJobText) ? 'pipenv' : 'pip';
          cachePatch = `- uses: ${uses}\n  with:\n    python-version: '${withObj['python-version'] || '3.12'}'\n    cache: '${mgr}'`;
          flaggedCacheEcosystems.add('python');
        } else if (isSetupGo && !flaggedCacheEcosystems.has('go')) {
          const goMajorMatch = uses.match(/@v(\d+)/i);
          const goMajor = goMajorMatch ? Number(goMajorMatch[1]) : 0;
          const explicitlyDisabled = withObj.cache === false || String(withObj.cache).toLowerCase() === 'false';
          const legacyUncached = goMajor > 0 && goMajor < 4 && !withObj.cache;
          if (explicitlyDisabled || legacyUncached) {
            missingCacheEco = 'Go (`actions/setup-go`)';
            cachePatch = `- uses: actions/setup-go@v5\n  with:\n    go-version: '${withObj['go-version'] || '1.23'}'\n    cache: true`;
            flaggedCacheEcosystems.add('go');
          }
        } else if (isSetupJava && !withObj.cache && !flaggedCacheEcosystems.has('java')) {
          missingCacheEco = 'Java (`actions/setup-java`)';
          const mgr = /\bgradle\b/i.test(combinedJobText) ? 'gradle' : 'maven';
          cachePatch = `- uses: ${uses}\n  with:\n    distribution: '${withObj.distribution || 'temurin'}'\n    java-version: '${withObj['java-version'] || '21'}'\n    cache: '${mgr}'`;
          flaggedCacheEcosystems.add('java');
        } else if (
          (/\bcargo\s+(build|test|check|clippy|install|run)\b/i.test(runCmd) || /dtolnay\/rust-toolchain|actions-rs\/toolchain/i.test(uses)) &&
          !flaggedCacheEcosystems.has('cargo')
        ) {
          missingCacheEco = 'Rust/Cargo (`cargo` build without `Swatinem/rust-cache`)';
          cachePatch = `- uses: Swatinem/rust-cache@v2`;
          flaggedCacheEcosystems.add('cargo');
        }

        if (missingCacheEco) {
          const totalRate = matrix.runners.reduce((s, r) => s + r.ratePerMin, 0);
          // Uncached installs add ~1.5–4.0 billed minutes per run (Cargo adds 3–8 min!)
          const minAddedMins = missingCacheEco.startsWith('Rust') ? 3 : 1.5;
          const maxAddedMins = missingCacheEco.startsWith('Rust') ? 7 : 4.0;
          const wasteMin = totalRate * minAddedMins * effectiveMonthlyRuns;
          const wasteMax = totalRate * maxAddedMins * effectiveMonthlyRuns;
          const severity = matrix.hasMacos || matrix.hasWindows || wasteMax >= 15 ? 'high' : 'medium';

          findings.push(
            makeFinding({
              ruleId: 'RBG-003',
              severity,
              repo,
              file,
              line: stepLine,
              jobId,
              message: `Job \`${jobId}\` installs ${missingCacheEco} dependencies without caching (~${minAddedMins}–${maxAddedMins} wasted min/run across ${matrix.totalLegs} leg(s)).`,
              monthlyWasteMinUsd: wasteMin,
              monthlyWasteMaxUsd: wasteMax,
              patchYaml: cachePatch,
              evidence: {
                jobId,
                stepIndex: sIdx,
                ecosystem: missingCacheEco
              }
            })
          );
        }
      }

      // --- RULE 7 (RBG-007): Artifact Retention Left at Default 90 Days ---
      if (/^actions\/upload-artifact@/i.test(uses)) {
        const rawRetention = withObj['retention-days'];
        const retentionDays = rawRetention === undefined || rawRetention === null ? 90 : Number(rawRetention);
        if (Number.isNaN(retentionDays) || retentionDays > 14) {
          const effDays = Number.isNaN(retentionDays) ? 90 : retentionDays;
          const excessDays = Math.max(7, effDays - 7);
          // Conservative 50 MB (0.05 GB) to 250 MB (0.25 GB) per run × runs/day × excessDays × $0.25/GB-month
          const runsPerDay = Math.max(1, effectiveMonthlyRuns / 30);
          const avgStoredGbMin = runsPerDay * excessDays * 0.05;
          const avgStoredGbMax = runsPerDay * excessDays * 0.25;
          const storageRate = pricingProfile.storagePerGbMonth;
          const wasteMin = avgStoredGbMin * storageRate;
          const wasteMax = avgStoredGbMax * storageRate;
          const severity = effDays >= 30 || rawRetention === undefined ? 'high' : 'medium';

          findings.push(
            makeFinding({
              ruleId: 'RBG-007',
              severity,
              repo,
              file,
              line: stepLine,
              jobId,
              message:
                rawRetention === undefined
                  ? `Step \`${uses}\` in job \`${jobId}\` omits \`retention-days\` (defaults to 90 days @ $${storageRate}/GB-mo, accruing ~12.8x more artifact storage than 7-day retention).`
                  : `Step \`${uses}\` in job \`${jobId}\` sets \`retention-days: ${effDays}\` (> 14 days), causing unnecessary artifact storage billing @ $${storageRate}/GB-mo.`,
              monthlyWasteMinUsd: wasteMin,
              monthlyWasteMaxUsd: wasteMax,
              patchYaml: `- uses: ${uses}\n  with:\n    name: ${withObj.name || 'build-artifacts'}\n    path: ${withObj.path || 'dist/'}\n    retention-days: 7`,
              evidence: {
                jobId,
                stepIndex: sIdx,
                retentionDays: effDays,
                storageRatePerGbMonth: storageRate
              }
            })
          );
        }
      }

      // --- RULE 8 (RBG-008): Redundant Full-History actions/checkout (fetch-depth: 0) ---
      if (/^actions\/checkout@/i.test(uses)) {
        const fd = withObj['fetch-depth'];
        const isFullHistory = fd === 0 || String(fd).trim() === '0';
        const isReleaseWorkflow =
          Boolean(triggerInfo.triggers.release) ||
          Boolean(triggerInfo.triggers.push?.tags) ||
          HISTORY_NEEDED_RE.test(combinedJobText);

        if (isFullHistory && !isReleaseWorkflow) {
          const totalRate = matrix.runners.reduce((s, r) => s + r.ratePerMin, 0);
          // Full history clone adds ~0.5–2.0 billed minutes (often crossing whole-minute rounding!)
          const wasteMin = totalRate * 0.5 * effectiveMonthlyRuns;
          const wasteMax = totalRate * 2.0 * effectiveMonthlyRuns;

          findings.push(
            makeFinding({
              ruleId: 'RBG-008',
              severity: matrix.hasMacos ? 'high' : 'medium',
              repo,
              file,
              line: lines[`jobs.${jobId}.steps.${sIdx}.with.fetch-depth`] || stepLine,
              jobId,
              message: `Job \`${jobId}\` sets \`fetch-depth: 0\` (full Git history clone) on a non-release job, slowing startup and inflating billed minutes on every run.`,
              monthlyWasteMinUsd: wasteMin,
              monthlyWasteMaxUsd: wasteMax,
              patchYaml: `- uses: ${uses}\n  with:\n    fetch-depth: 1 # Shallow clone (remove fetch-depth: 0 on non-release CI jobs)`,
              evidence: {
                jobId,
                stepIndex: sIdx,
                fetchDepth: 0
              }
            })
          );
        }
      }

      // --- RULE 9 (RBG-009): Unpinned Floating @main / @master / @HEAD Action Refs ---
      if (uses && !uses.startsWith('./') && !uses.startsWith('docker://')) {
        const atIdx = uses.lastIndexOf('@');
        if (atIdx !== -1) {
          const actionSlug = uses.slice(0, atIdx);
          const ref = uses.slice(atIdx);
          if (FLOATING_REF_RE.test(ref)) {
            const totalRate = matrix.runners.reduce((s, r) => s + r.ratePerMin, 0);
            // Supply-chain risk + cache-bust/breaking-change rerun overhead (~5%–15% of job runs)
            const wasteMin = Math.max(0.5, totalRate * estMins * effectiveMonthlyRuns * 0.05);
            const wasteMax = Math.max(2.0, totalRate * estMins * effectiveMonthlyRuns * 0.15);

            findings.push(
              makeFinding({
                ruleId: 'RBG-009',
                severity: 'high',
                repo,
                file,
                line: stepLine,
                jobId,
                message: `Action \`${uses}\` uses floating branch ref \`${ref}\` — exposes CI to supply-chain hijacks, breaking-change rerun loops, and tool-cache busts.`,
                monthlyWasteMinUsd: wasteMin,
                monthlyWasteMaxUsd: wasteMax,
                patchYaml: `# Pin to a tagged release or immutable 40-char commit SHA:\n- uses: ${actionSlug}@v4 # TODO: replace with verified 40-char commit SHA`,
                evidence: {
                  jobId,
                  stepIndex: sIdx,
                  action: actionSlug,
                  ref
                }
              })
            );
          }
        }
      }
    }
  }

  // Compute deduplicated workflow monthly waste totals (sum of finding ranges, capped logically only if needed)
  const monthlyWasteMinUsd = roundUsd(findings.reduce((s, f) => s + f.monthlyWasteMinUsd, 0));
  const monthlyWasteMaxUsd = roundUsd(findings.reduce((s, f) => s + f.monthlyWasteMaxUsd, 0));

  return {
    repo,
    file,
    workflowName: wfName,
    triggers: triggerInfo.names,
    jobsCount: jobProfiles.length,
    totalMatrixLegs: workflowTotalMatrixLegs,
    estimatedMonthlyRuns: effectiveMonthlyRuns,
    calibrationSource,
    parseErrors: parsed.errors,
    monthlyWasteMinUsd,
    monthlyWasteMaxUsd,
    findings
  };
}

exports.normalizeTriggers = normalizeTriggers;
exports.discoverWorkflowFiles = discoverWorkflowFiles;
exports.analyzeWorkflowContent = analyzeWorkflowContent;

};

// ===== MODULE ./github-api.mjs =====
__moduleFactories['./github-api.mjs'] = function(exports, module, __req) {
// Optional Zero-Dependency GitHub REST API Integration (Node 24 Native fetch)
// 1. Pro Live Run-Frequency Calibration: reads recent 30-day workflow runs via GITHUB_TOKEN
// 2. Sticky PR FinOps Savings Comment: creates or updates a single PR comment (no spam!)

const COMMENT_MARKER = '<!-- runnerbill-guard-finops-comment -->';

/**
 * Fetch 30-day workflow run frequency and average billed duration from GitHub REST API (Pro opt-in).
 * Gracefully returns `{ enabled: false, reason, byWorkflow: {} }` on offline/403/429 without failing CI.
 */
async function fetchWorkflowUsageCalibration({
  owner,
  repo,
  token,
  apiBaseUrl = 'https://api.github.com',
  days = 30,
  timeoutMs = 8000
}) {
  if (!owner || !repo || !token) {
    return {
      enabled: false,
      reason: 'Missing owner/repo/token — using deterministic static run-volume heuristics.',
      byWorkflow: {}
    };
  }

  const sinceDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const base = apiBaseUrl.replace(/\/+$/, '');
  const url = `${base}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs?created=%3E%3D${sinceDate}&per_page=100`;

  try {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'RunnerBillGuard/1.0'
      },
      signal: AbortSignal.timeout(timeoutMs)
    });

    if (!res.ok) {
      return {
        enabled: false,
        reason: `GitHub API returned HTTP ${res.status} — gracefully fell back to static heuristics.`,
        byWorkflow: {}
      };
    }

    const data = await res.json();
    const runs = Array.isArray(data?.workflow_runs) ? data.workflow_runs : [];
    const totalCount = Number(data?.total_count) || runs.length;
    const scaleFactor = runs.length > 0 && totalCount > runs.length ? totalCount / runs.length : 1;

    const grouped = {};
    for (const run of runs) {
      const key = run.path || run.name || 'unknown';
      if (!grouped[key]) {
        grouped[key] = { sampledRuns: 0, totalMinutes: 0, durationSamples: 0 };
      }
      grouped[key].sampledRuns++;
      if (run.run_started_at && run.updated_at) {
        const diffMs = new Date(run.updated_at).getTime() - new Date(run.run_started_at).getTime();
        if (diffMs > 0 && diffMs < 6 * 3600 * 1000) {
          grouped[key].totalMinutes += Math.max(1, Math.ceil(diffMs / 60000));
          grouped[key].durationSamples++;
        }
      }
    }

    const byWorkflow = {};
    const monthScale = (30 / Math.max(1, days)) * scaleFactor;
    for (const [wfPath, stats] of Object.entries(grouped)) {
      const entry = {
        monthlyRuns: Math.max(1, Math.round(stats.sampledRuns * monthScale)),
        avgJobMinutes:
          stats.durationSamples > 0 ? Math.max(1, Math.ceil(stats.totalMinutes / stats.durationSamples)) : null
      };
      byWorkflow[wfPath] = entry;
      const baseName = wfPath.split('/').pop();
      if (baseName) byWorkflow[baseName] = entry;
    }

    return {
      enabled: true,
      sampledRuns: runs.length,
      totalRunsInWindow: totalCount,
      reason: `Calibrated from ${runs.length} live workflow runs (total ${totalCount} in last ${days}d).`,
      byWorkflow
    };
  } catch (err) {
    return {
      enabled: false,
      reason: `GitHub API calibration skipped (${err.message}). Using static heuristics.`,
      byWorkflow: {}
    };
  }
}

/**
 * Create or update a sticky Pull Request FinOps savings comment using GITHUB_TOKEN.
 */
async function upsertPullRequestComment({
  owner,
  repo,
  prNumber,
  token,
  body,
  apiBaseUrl = 'https://api.github.com',
  timeoutMs = 8000
}) {
  if (!owner || !repo || !prNumber || !token) {
    return { posted: false, reason: 'PR number or github-token not available.' };
  }

  const base = apiBaseUrl.replace(/\/+$/, '');
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'RunnerBillGuard/1.0'
  };
  const markedBody = `${COMMENT_MARKER}\n${body}`;

  try {
    const listUrl = `${base}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${prNumber}/comments?per_page=50`;
    const listRes = await fetch(listUrl, { headers, signal: AbortSignal.timeout(timeoutMs) });
    let existingId = null;

    if (listRes.ok) {
      const comments = await listRes.json();
      if (Array.isArray(comments)) {
        const match = comments.find((c) => typeof c?.body === 'string' && c.body.includes(COMMENT_MARKER));
        if (match?.id) existingId = match.id;
      }
    }

    const writeUrl = existingId
      ? `${base}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/comments/${existingId}`
      : `${base}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${prNumber}/comments`;

    const writeRes = await fetch(writeUrl, {
      method: existingId ? 'PATCH' : 'POST',
      headers,
      body: JSON.stringify({ body: markedBody }),
      signal: AbortSignal.timeout(timeoutMs)
    });

    if (!writeRes.ok) {
      return { posted: false, reason: `PR comment API returned HTTP ${writeRes.status}.` };
    }
    const created = await writeRes.json();
    return {
      posted: true,
      updated: Boolean(existingId),
      commentId: created?.id || existingId,
      url: created?.html_url || ''
    };
  } catch (err) {
    return { posted: false, reason: `PR comment skipped (${err.message}).` };
  }
}

exports.fetchWorkflowUsageCalibration = fetchWorkflowUsageCalibration;
exports.upsertPullRequestComment = upsertPullRequestComment;
exports.COMMENT_MARKER = COMMENT_MARKER;

};

// ===== MODULE ./reporters.mjs =====
__moduleFactories['./reporters.mjs'] = function(exports, module, __req) {
// RunnerBillGuard Reporters — PR Annotations, Step Summary w/ 1-Click YAML Patches,
// JSON, Pro SARIF 2.1.0, Pro Org Multi-Repo CSV (formula-safe), & Pro SHA-256 Sealed Executive Report
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { RULES, SEVERITY_ORDER } = __req('./rules.mjs');
const { roundUsd } = __req('./pricing.mjs');
const ACTION_VERSION = '1.0.0';

function escapeGitHubCommandValue(val) {
  return String(val ?? '')
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
}

function escapeGitHubCommandProp(val) {
  return escapeGitHubCommandValue(val).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

/**
 * Emit GitHub Actions workflow command annotation (`::warning` / `::error`).
 * Defaults to `::warning` for FinOps advisories and `::error` only when explicitly requested as fail-level critical.
 */
function formatGitHubAnnotation(finding, annotationMode = 'warning') {
  const level =
    annotationMode === 'severity' && finding.severity === 'critical'
      ? 'error'
      : 'warning';
  const props = [];
  if (finding.file) props.push(`file=${escapeGitHubCommandProp(finding.file)}`);
  if (finding.line) props.push(`line=${Number(finding.line) || 1}`);
  if (finding.col) props.push(`col=${Number(finding.col) || 1}`);
  props.push(`title=${escapeGitHubCommandProp(`[${finding.ruleId}] Est. ${formatUsd(finding.monthlyWasteMinUsd)}-${formatUsd(finding.monthlyWasteMaxUsd)}/mo`)}`);
  return `::${level} ${props.join(',')}::${escapeGitHubCommandValue(finding.message)}`;
}

function computeFinOpsScore(findings) {
  let penalty = 0;
  for (const f of findings) {
    if (f.severity === 'critical') penalty += 20;
    else if (f.severity === 'high') penalty += 11;
    else if (f.severity === 'medium') penalty += 6;
    else penalty += 2;
  }
  return Math.max(0, 100 - penalty);
}

function summarizeCounts(findings) {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, total: findings.length };
  for (const f of findings) {
    const sev = String(f.severity || 'low').toLowerCase();
    if (counts[sev] !== undefined) counts[sev]++;
  }
  return counts;
}

function sortFindings(findings) {
  return [...findings].sort((a, b) => {
    const sevDiff = (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0);
    if (sevDiff !== 0) return sevDiff;
    const costDiff = (b.monthlyWasteMaxUsd || 0) - (a.monthlyWasteMaxUsd || 0);
    if (costDiff !== 0) return costDiff;
    const fDiff = String(a.file || '').localeCompare(String(b.file || ''));
    if (fDiff !== 0) return fDiff;
    return (a.line || 0) - (b.line || 0);
  });
}

function formatUsd(n) {
  return `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Build rich Markdown summary for `$GITHUB_STEP_SUMMARY` and optional sticky PR comment.
 */
function buildStepSummaryMarkdown(report) {
  const { status, score, counts, totals, pricingProfile, license, discovery, findings, metadata, apiCalibration } = report;
  const badge = status === 'pass' ? 'PASS' : 'FAIL';

  const lines = [
    `# RunnerBillGuard — GitHub Actions CI FinOps Cost Audit (${badge})`,
    '',
    `| Metric | Value |`,
    `| :--- | :--- |`,
    `| **Gate Status** | **${badge}** (FinOps Efficiency Score: **${score}/100**) |`,
    `| **Estimated Monthly CI Waste** | **${formatUsd(totals.monthlyWasteMinUsd)} – ${formatUsd(totals.monthlyWasteMaxUsd)} / mo** (Annualized: **${formatUsd(totals.annualWasteMinUsd)} – ${formatUsd(totals.annualWasteMaxUsd)} / yr**) |`,
    `| **Workflows / Jobs Scanned** | ${discovery.filesScanned} workflow(s) across ${discovery.reposScanned.length} repo(s), ${totals.jobsScanned} job(s) |`,
    `| **Findings** | **${counts.total}** (Critical: ${counts.critical}, High: ${counts.high}, Medium: ${counts.medium}, Low: ${counts.low}) |`,
    `| **Pricing Rate Card** | \`${pricingProfile.id}\` — ${pricingProfile.label} |`,
    `| **Run-Volume Source** | ${apiCalibration?.enabled ? `Live GitHub Actions API (${apiCalibration.sampledRuns} runs sampled)` : 'Deterministic static heuristic'} |`,
    `| **License Tier** | \`${license.tier.toUpperCase()}\`${license.keyId ? ` (\`${license.keyId}\`)` : ' (Offline Free Core)'} |`,
    `| **Timestamp (UTC)** | \`${metadata.timestamp}\` |`,
    ''
  ];

  if (discovery.truncatedWorkflows > 0 || discovery.truncatedRepos > 0) {
    lines.push(
      `> **Free Core Limit Reached**: Skipped ${discovery.truncatedWorkflows} workflow(s) and ${discovery.truncatedRepos} repo(s). Unlock unlimited org-wide multi-repo FinOps audits, SARIF 2.1.0, CFO CSV registers, SHA-256 Executive Reports, and Live API run-volume calibration with an air-gapped ES256 Pro Team/Org License ($29 one-time, zero telemetry).`,
      ''
    );
  }

  if (findings.length > 0) {
    lines.push(
      '## Detected Billing Traps',
      '',
      '| Severity | Rule | Location | Est. Monthly Waste | Summary |',
      '| :--- | :--- | :--- | :---: | :--- |'
    );
    for (const f of findings.slice(0, 40)) {
      const loc = `${f.file}:${f.line}`;
      const waste = `${formatUsd(f.monthlyWasteMinUsd)}–${formatUsd(f.monthlyWasteMaxUsd)}`;
      const msg = String(f.message).replace(/\|/g, '\\|');
      lines.push(`| **${f.severity.toUpperCase()}** | \`${f.ruleId}\` | \`${loc}\` | **${waste}** | ${msg} |`);
    }
    if (findings.length > 40) {
      lines.push('', `_...and ${findings.length - 40} additional findings in the JSON/SARIF/CSV report._`);
    }

    lines.push('', '## 1-Click YAML Patch Suggestions', '');
    for (const f of findings.slice(0, 15)) {
      if (!f.patchYaml) continue;
      lines.push(
        `<details>`,
        `<summary><strong>[${f.ruleId}]</strong> <code>${f.file}:${f.line}</code>${f.jobId ? ` (job: <code>${f.jobId}</code>)` : ''} — Save ~<strong>${formatUsd(f.monthlyWasteMinUsd)}–${formatUsd(f.monthlyWasteMaxUsd)}/mo</strong></summary>`,
        '',
        '```yaml',
        f.patchYaml,
        '```',
        '',
        `</details>`,
        ''
      );
    }
  } else {
    lines.push(
      '## Detected Billing Traps',
      '',
      'No GitHub Actions billing traps detected — your workflows are FinOps-optimized!',
      ''
    );
  }

  if (!license.isPro) {
    lines.push(
      '---',
      '**Want Org-Wide Multi-Repo FinOps CSVs, SARIF 2.1.0 Security Tab Integration, Live API Calibration & SHA-256 Executive Cost Reports?**',
      'Unlock unlimited repos & workflows with a **$29 one-time air-gapped ES256 Team/Org License** (`secrets.RUNNERBILL_GUARD_LICENSE`) — zero subscriptions, zero outbound telemetry.',
      ''
    );
  }

  return lines.join('\n');
}

function sarifLevel(severity) {
  if (severity === 'critical') return 'error';
  if (severity === 'high' || severity === 'medium') return 'warning';
  return 'note';
}

/**
 * Build valid SARIF 2.1.0 document for GitHub Code Scanning / Security tab (Pro).
 */
function buildSarifReport(report) {
  const usedRuleIds = new Set(report.findings.map((f) => f.ruleId));
  const rulesList = Object.values(RULES)
    .filter((r) => usedRuleIds.size === 0 || usedRuleIds.has(r.id))
    .map((r) => ({
      id: r.id,
      name: r.id.replace(/-/g, ''),
      shortDescription: { text: r.title },
      fullDescription: { text: r.description },
      help: { text: `Category: ${r.category}\nRemediation: ${r.remediation}` },
      defaultConfiguration: { level: sarifLevel(r.defaultSeverity) },
      properties: {
        tags: ['finops', 'cost-optimization', 'github-actions', r.category],
        precision: 'high',
        'security-severity':
          r.defaultSeverity === 'critical' ? '8.5' : r.defaultSeverity === 'high' ? '6.8' : '4.5'
      }
    }));

  const results = report.findings.map((f) => ({
    ruleId: f.ruleId,
    level: sarifLevel(f.severity),
    message: {
      text: `${f.message} Estimated monthly waste: ${formatUsd(f.monthlyWasteMinUsd)}-${formatUsd(f.monthlyWasteMaxUsd)}/mo.`
    },
    locations: [
      {
        physicalLocation: {
          artifactLocation: {
            uri: String(f.file || '.github/workflows/ci.yml').replace(/\\/g, '/')
          },
          region: {
            startLine: Math.max(1, Number(f.line) || 1),
            startColumn: Math.max(1, Number(f.col) || 1)
          }
        }
      }
    ]
  }));

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'RunnerBillGuard',
            version: ACTION_VERSION,
            informationUri: 'https://github.com/Maffiay/runnerbill-guard-action',
            rules: rulesList
          }
        },
        results
      }
    ]
  };
}

function escapeCsvCell(value) {
  let str = String(value ?? '');
  // Neutralize Excel / Google Sheets / LibreOffice CSV formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Build RFC-4180 Multi-Repo FinOps CSV Register (Pro).
 */
function buildOrgAuditCsv(report) {
  const headers = [
    'Repository',
    'Workflow_File',
    'Line',
    'Job_ID',
    'Rule_ID',
    'Severity',
    'Category',
    'Est_Monthly_Waste_Min_USD',
    'Est_Monthly_Waste_Max_USD',
    'Est_Annual_Waste_Max_USD',
    'Pricing_Profile',
    'Message',
    'Remediation'
  ];

  const rows = [headers.map(escapeCsvCell).join(',')];
  for (const f of report.findings) {
    rows.push(
      [
        f.repo || report.metadata.repository,
        f.file,
        f.line,
        f.jobId || '(workflow)',
        f.ruleId,
        f.severity.toUpperCase(),
        f.category,
        f.monthlyWasteMinUsd.toFixed(2),
        f.monthlyWasteMaxUsd.toFixed(2),
        roundUsd(f.monthlyWasteMaxUsd * 12).toFixed(2),
        report.pricingProfile.id,
        f.message,
        f.remediation
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return rows.join('\n') + '\n';
}

/**
 * Build SHA-256 Sealed Executive FinOps Report for CTO/VP Eng/Finance (Pro).
 */
function buildExecutiveFinOpsMarkdown(report) {
  const canonicalPayload = JSON.stringify({
    tool: `RunnerBillGuard@${ACTION_VERSION}`,
    metadata: report.metadata,
    pricingProfile: report.pricingProfile.id,
    status: report.status,
    score: report.score,
    totals: report.totals,
    counts: report.counts,
    findings: report.findings.map((f) => ({
      repo: f.repo,
      file: f.file,
      line: f.line,
      ruleId: f.ruleId,
      severity: f.severity,
      monthlyWasteMinUsd: f.monthlyWasteMinUsd,
      monthlyWasteMaxUsd: f.monthlyWasteMaxUsd
    }))
  });
  const integritySeal = crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');

  // Group waste by repository + workflow
  const byWorkflow = new Map();
  for (const wf of report.workflows || []) {
    const key = `${wf.repo}/${wf.file}`;
    byWorkflow.set(key, {
      repo: wf.repo,
      file: wf.file,
      jobsCount: wf.jobsCount,
      findingsCount: wf.findings.length,
      minUsd: wf.monthlyWasteMinUsd,
      maxUsd: wf.monthlyWasteMaxUsd
    });
  }
  const rankedWorkflows = [...byWorkflow.values()].sort((a, b) => b.maxUsd - a.maxUsd);

  const paybackDays =
    report.totals.monthlyWasteMaxUsd > 0
      ? Math.max(1, Math.ceil((29 / report.totals.monthlyWasteMaxUsd) * 30))
      : null;

  const lines = [
    '# RunnerBillGuard Pro — Executive GitHub Actions FinOps Audit Report',
    '',
    '> Generated 100% offline with air-gapped ES256 license verification (zero external telemetry). Designed for Engineering Leadership & FinOps monthly cloud-cost governance.',
    '',
    '## 1. Audit Metadata & Integrity Seal',
    '',
    '| Field | Value |',
    '| :--- | :--- |',
    `| **Tool & Version** | \`RunnerBillGuard v${ACTION_VERSION}\` |`,
    `| **License Verification** | \`${report.license.tier.toUpperCase()}\` (\`${report.license.keyId || 'N/A'}\`, Offline ES256) |`,
    `| **Timestamp (UTC)** | \`${report.metadata.timestamp}\` |`,
    `| **Primary Repository** | \`${report.metadata.repository}\` |`,
    `| **Git Commit SHA** | \`${report.metadata.sha}\` |`,
    `| **Pricing Rate Card** | \`${report.pricingProfile.id}\` (${report.pricingProfile.label}) |`,
    `| **Report SHA-256 Seal** | \`sha256:${integritySeal}\` |`,
    '',
    '## 2. Executive Financial Impact Summary',
    '',
    '| Financial KPI | Conservative (Min) | Upper-Bound (Max) |',
    '| :--- | :---: | :---: |',
    `| **Estimated Monthly CI Waste** | **${formatUsd(report.totals.monthlyWasteMinUsd)} / mo** | **${formatUsd(report.totals.monthlyWasteMaxUsd)} / mo** |`,
    `| **Estimated Annualized CI Savings** | **${formatUsd(report.totals.annualWasteMinUsd)} / yr** | **${formatUsd(report.totals.annualWasteMaxUsd)} / yr** |`,
    `| **FinOps Efficiency Score** | **${report.score} / 100** | Status: **${report.status.toUpperCase()}** |`,
    ...(paybackDays ? [`| **Tool Payback Horizon ($29 Pro Org)** | ~${paybackDays} day(s) of saved runner spend | Zero recurring SaaS fee |`] : []),
    '',
    '## 3. Workflow Waste Leaderboard',
    '',
    '| Repository | Workflow | Jobs | Traps | Est. Monthly Waste |',
    '| :--- | :--- | :---: | :---: | :---: |'
  ];

  for (const wf of rankedWorkflows) {
    lines.push(
      `| \`${wf.repo}\` | \`${wf.file}\` | ${wf.jobsCount} | ${wf.findingsCount} | **${formatUsd(wf.minUsd)}–${formatUsd(wf.maxUsd)}/mo** |`
    );
  }

  lines.push(
    '',
    '## 4. Prioritized Remediation Playbook (1-Click YAML Patches)',
    ''
  );

  for (const f of report.findings.slice(0, 25)) {
    lines.push(
      `### [${f.ruleId}] ${f.title} — \`${f.file}:${f.line}\` (${f.severity.toUpperCase()})`,
      `- **Estimated Monthly Savings**: ${formatUsd(f.monthlyWasteMinUsd)} – ${formatUsd(f.monthlyWasteMaxUsd)} / month`,
      `- **Finding**: ${f.message}`,
      `- **Remediation**: ${f.remediation}`,
      ''
    );
    if (f.patchYaml) {
      lines.push('```yaml', f.patchYaml, '```', '');
    }
  }

  lines.push(
    '## 5. Methodology & Transparency Disclosure',
    '',
    '- **Runner Rates**: Uses official GitHub Docs per-minute rates (`2026` effective Jan 1, 2026: Linux 2-core `$0.006/min`, Windows 2-core `$0.010/min`, macOS `$0.062/min`, plus larger runners and `$0.25/GB-month` artifact storage; optional `classic` pre-2026 `$0.008/$0.016/$0.080` rate card via `pricing-profile: classic`).',
    '- **Public vs. Private Repositories**: Standard GitHub-hosted runners are free on public repositories (larger runners are always billed). Dollar estimates reflect private-repository overage billing beyond plan allowances.',
    '- **Estimation Range**: Static audits model conservative-to-upper run durations and frequencies unless `use-api-calibration: true` is enabled with `GITHUB_TOKEN` to ingest real 30-day run history.',
    '',
    '---',
    `_Cryptographic Integrity Seal: \`sha256:${integritySeal}\`_`,
    ''
  );

  return { markdown: lines.join('\n'), integritySeal };
}

function writeGitHubOutput(outputFile, kvMap) {
  if (!outputFile) return;
  const lines = [];
  for (const [key, val] of Object.entries(kvMap)) {
    const str = String(val ?? '');
    if (str.includes('\n')) {
      const delim = `EOF_${crypto.randomBytes(8).toString('hex')}`;
      lines.push(`${key}<<${delim}`, str, delim);
    } else {
      lines.push(`${key}=${str}`);
    }
  }
  fs.appendFileSync(outputFile, lines.join('\n') + '\n', 'utf8');
}

function writeArtifacts(outputDir, report) {
  fs.mkdirSync(outputDir, { recursive: true });
  const paths = {
    reportPath: path.join(outputDir, 'runnerbill-guard-report.json'),
    sarifPath: '',
    csvPath: '',
    executiveReportPath: '',
    executiveSeal: ''
  };

  fs.writeFileSync(paths.reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

  if (report.license.isPro) {
    paths.sarifPath = path.join(outputDir, 'runnerbill-guard.sarif');
    fs.writeFileSync(paths.sarifPath, JSON.stringify(buildSarifReport(report), null, 2) + '\n', 'utf8');

    paths.csvPath = path.join(outputDir, 'runnerbill-guard-org-audit.csv');
    fs.writeFileSync(paths.csvPath, buildOrgAuditCsv(report), 'utf8');

    const { markdown, integritySeal } = buildExecutiveFinOpsMarkdown(report);
    paths.executiveReportPath = path.join(outputDir, 'runnerbill-guard-executive-report.md');
    paths.executiveSeal = integritySeal;
    fs.writeFileSync(paths.executiveReportPath, markdown, 'utf8');
  }

  return paths;
}

exports.formatGitHubAnnotation = formatGitHubAnnotation;
exports.computeFinOpsScore = computeFinOpsScore;
exports.summarizeCounts = summarizeCounts;
exports.sortFindings = sortFindings;
exports.formatUsd = formatUsd;
exports.buildStepSummaryMarkdown = buildStepSummaryMarkdown;
exports.buildSarifReport = buildSarifReport;
exports.buildOrgAuditCsv = buildOrgAuditCsv;
exports.buildExecutiveFinOpsMarkdown = buildExecutiveFinOpsMarkdown;
exports.writeGitHubOutput = writeGitHubOutput;
exports.writeArtifacts = writeArtifacts;
exports.ACTION_VERSION = ACTION_VERSION;

};

// ===== MODULE ./index.mjs =====
__moduleFactories['./index.mjs'] = function(exports, module, __req) {
// RunnerBillGuard Main GitHub Action & CLI Entrypoint (Zero Dependencies, Node 24)
const fs = require('node:fs');
const path = require('node:path');
const { severityMeetsThreshold } = __req('./rules.mjs');
const { getPricingProfile, roundUsd } = __req('./pricing.mjs');
const { verifyLicenseKey } = __req('./license.mjs');
const { discoverWorkflowFiles, analyzeWorkflowContent } = __req('./analyzer.mjs');
const { fetchWorkflowUsageCalibration, upsertPullRequestComment } = __req('./github-api.mjs');
const { ACTION_VERSION, formatGitHubAnnotation, computeFinOpsScore, summarizeCounts, sortFindings, buildStepSummaryMarkdown, writeGitHubOutput, writeArtifacts } = __req('./reporters.mjs');
function getInput(name, fallback = '') {
  const envKey = `INPUT_${name.replace(/ /g, '_').toUpperCase()}`;
  const envKeyUnderscore = `INPUT_${name.replace(/[- ]/g, '_').toUpperCase()}`;
  const raw = process.env[envKey] ?? process.env[envKeyUnderscore];
  if (raw === undefined || raw === '') return fallback;
  return String(raw).trim();
}

function getBoolInput(name, fallback = false) {
  const val = getInput(name, '');
  if (!val) return fallback;
  return ['true', '1', 'yes', 'on'].includes(val.toLowerCase());
}

function getNumInput(name, fallback) {
  const val = getInput(name, '');
  if (!val) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function getListInput(name) {
  const raw = getInput(name, '');
  if (!raw) return [];
  return raw
    .split(/[\r\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function resolvePrNumberFromEvent() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath || !fs.existsSync(eventPath)) return null;
  try {
    const evt = JSON.parse(fs.readFileSync(eventPath, 'utf8'));
    return evt?.pull_request?.number || evt?.issue?.number || null;
  } catch {
    return null;
  }
}

/**
 * Programmatic core runner for both GitHub Action execution and automated testing.
 */
async function runRunnerBillGuard(config = {}) {
  const rootDir = path.resolve(config.rootDir || process.env.GITHUB_WORKSPACE || process.cwd());
  const workflowPath = config.workflowPath ?? getInput('workflow-path', '.github/workflows');
  const repoPaths = config.repoPaths ?? getListInput('repo-paths');
  const pricingProfileName = config.pricingProfile ?? getInput('pricing-profile', '2026');
  const customRatesRaw = config.customRatesJson ?? getInput('custom-rates-json', '');
  const estimatedMonthlyRuns = Math.max(1, config.estimatedMonthlyRuns ?? getNumInput('estimated-monthly-runs', 120));
  const estimatedJobMinutes = Math.max(1, config.estimatedJobMinutes ?? getNumInput('estimated-job-minutes', 6));
  const failOn = String(config.failOn ?? getInput('fail-on', 'none')).toLowerCase();
  const maxMonthlyWasteUsd = config.maxMonthlyWasteUsd ?? getNumInput('max-monthly-waste-usd', 0);
  const annotationMode = String(config.annotationMode ?? getInput('annotation-mode', 'warning')).toLowerCase();
  const outputDir = path.resolve(rootDir, config.outputDir ?? getInput('output-dir', '.runnerbill-guard-report'));
  const postPrComment = config.postPrComment ?? getBoolInput('post-pr-comment', false);
  const useApiCalibration = config.useApiCalibration ?? getBoolInput('use-api-calibration', false);
  const githubToken = config.githubToken ?? (getInput('github-token', '') || process.env.GITHUB_TOKEN || '');
  const apiBaseUrl = config.apiBaseUrl || process.env.GITHUB_API_URL || 'https://api.github.com';
  const licenseKey = config.licenseKey ?? (getInput('license-key', '') || process.env.RUNNERBILL_GUARD_LICENSE || '');
  const now = config.now instanceof Date ? config.now : new Date();

  let customRates = null;
  if (customRatesRaw) {
    if (typeof customRatesRaw === 'object') {
      customRates = customRatesRaw;
    } else {
      try {
        customRates = JSON.parse(customRatesRaw);
      } catch {
        customRates = null;
      }
    }
  }
  const pricingProfile = getPricingProfile(pricingProfileName, customRates);

  const license = verifyLicenseKey(licenseKey, {
    publicKeyPem: config.publicKeyPem,
    repoOwner: config.repoOwner || process.env.GITHUB_REPOSITORY_OWNER || '',
    now
  });

  // Optional Pro GitHub Actions API run-frequency calibration
  const repoSlug = config.repository || process.env.GITHUB_REPOSITORY || '';
  const [owner, repoName] = repoSlug.includes('/') ? repoSlug.split('/') : ['', path.basename(rootDir)];
  let apiCalibration = { enabled: false, reason: 'Static FinOps analysis mode.', byWorkflow: {} };
  if (useApiCalibration && license.isPro && owner && repoName && githubToken) {
    apiCalibration = await fetchWorkflowUsageCalibration({
      owner,
      repo: repoName,
      token: githubToken,
      apiBaseUrl
    });
  } else if (useApiCalibration && !license.isPro) {
    apiCalibration = {
      enabled: false,
      reason: 'Live GitHub API run-volume calibration requires a Pro Team/Org license key.',
      byWorkflow: {}
    };
  }

  // Discover & analyze workflows
  const discovery = discoverWorkflowFiles({
    rootDir,
    workflowPath,
    repoPaths,
    isPro: license.isPro
  });

  const workflows = [];
  const rawFindings = [];
  let jobsScanned = 0;

  for (const wfFile of discovery.files) {
    const content = fs.readFileSync(wfFile.absPath, 'utf8');
    const res = analyzeWorkflowContent({
      content,
      file: wfFile.relPath,
      repo: wfFile.repo,
      pricingProfile,
      estimatedMonthlyRuns,
      estimatedJobMinutes,
      apiCalibration: apiCalibration.byWorkflow
    });
    workflows.push(res);
    jobsScanned += res.jobsCount;
    rawFindings.push(...res.findings);
  }

  const findings = sortFindings(rawFindings);
  const counts = summarizeCounts(findings);
  const score = computeFinOpsScore(findings);

  const monthlyWasteMinUsd = roundUsd(findings.reduce((s, f) => s + f.monthlyWasteMinUsd, 0));
  const monthlyWasteMaxUsd = roundUsd(findings.reduce((s, f) => s + f.monthlyWasteMaxUsd, 0));
  const annualWasteMinUsd = roundUsd(monthlyWasteMinUsd * 12);
  const annualWasteMaxUsd = roundUsd(monthlyWasteMaxUsd * 12);

  const severityFail =
    failOn !== 'none' &&
    findings.some((f) => severityMeetsThreshold(f.severity, failOn));
  const budgetGateEnabled = license.isPro && maxMonthlyWasteUsd > 0;
  const budgetFail = budgetGateEnabled && monthlyWasteMaxUsd > maxMonthlyWasteUsd;
  const shouldFail = severityFail || budgetFail;
  const status = shouldFail ? 'fail' : 'pass';

  const metadata = {
    version: ACTION_VERSION,
    timestamp: now.toISOString(),
    repository: repoSlug || path.basename(rootDir),
    sha: process.env.GITHUB_SHA || 'local-dev',
    ref: process.env.GITHUB_REF || 'local',
    workflow: process.env.GITHUB_WORKFLOW || 'RunnerBillGuard CLI',
    runId: process.env.GITHUB_RUN_ID || 'local-run',
    actor: process.env.GITHUB_ACTOR || 'local'
  };

  const report = {
    schema: 'runnerbill-guard/report/v1',
    status,
    score,
    failOn,
    budgetGate: {
      enabled: budgetGateEnabled,
      maxMonthlyWasteUsd: budgetGateEnabled ? maxMonthlyWasteUsd : 0,
      breached: budgetFail
    },
    counts,
    totals: {
      jobsScanned,
      monthlyWasteMinUsd,
      monthlyWasteMaxUsd,
      annualWasteMinUsd,
      annualWasteMaxUsd
    },
    pricingProfile,
    license,
    metadata,
    apiCalibration: {
      enabled: apiCalibration.enabled,
      sampledRuns: apiCalibration.sampledRuns || 0,
      reason: apiCalibration.reason
    },
    discovery: {
      totalDiscovered: discovery.totalDiscovered,
      filesScanned: discovery.files.length,
      truncatedWorkflows: discovery.truncatedWorkflows,
      truncatedRepos: discovery.truncatedRepos,
      reposScanned: discovery.reposScanned,
      files: discovery.files.map((f) => `${f.repo}/${f.relPath}`)
    },
    workflows,
    findings
  };

  const artifacts = writeArtifacts(outputDir, report);
  const summaryMarkdown = buildStepSummaryMarkdown(report);
  const annotations = findings.map((f) => formatGitHubAnnotation(f, annotationMode));

  // Optional sticky PR savings comment
  let prCommentResult = { posted: false, reason: 'PR comments disabled.' };
  const prNumber = config.prNumber ?? resolvePrNumberFromEvent();
  if (postPrComment && prNumber && owner && repoName && githubToken) {
    prCommentResult = await upsertPullRequestComment({
      owner,
      repo: repoName,
      prNumber,
      token: githubToken,
      body: summaryMarkdown,
      apiBaseUrl
    });
  }

  return {
    report,
    artifacts,
    summaryMarkdown,
    annotations,
    prCommentResult,
    exitCode: shouldFail ? 1 : 0
  };
}

async function main() {
  const result = await runRunnerBillGuard();
  const { report, artifacts, summaryMarkdown, annotations, prCommentResult, exitCode } = result;

  // Print clean CI summary header (NEVER log raw license key or GitHub token!)
  console.log(`RunnerBillGuard v${ACTION_VERSION} | Tier: ${report.license.tier.toUpperCase()} | Pricing: ${report.pricingProfile.id} | ${report.license.reason}`);
  console.log(
    `Scanned ${report.discovery.filesScanned} workflow(s) (${report.totals.jobsScanned} job(s)). Score: ${report.score}/100 | Findings: ${report.counts.total} (Critical=${report.counts.critical}, High=${report.counts.high}, Medium=${report.counts.medium}) | Est. Waste: $${report.totals.monthlyWasteMinUsd}-$${report.totals.monthlyWasteMaxUsd}/mo.`
  );
  if (prCommentResult.posted) {
    console.log(`Sticky PR FinOps comment ${prCommentResult.updated ? 'updated' : 'created'} (id=${prCommentResult.commentId}).`);
  }

  for (const line of annotations) {
    console.log(line);
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summaryMarkdown + '\n', 'utf8');
  }

  if (process.env.GITHUB_OUTPUT) {
    writeGitHubOutput(process.env.GITHUB_OUTPUT, {
      status: report.status,
      score: report.score,
      'findings-count': report.counts.total,
      'critical-count': report.counts.critical,
      'high-count': report.counts.high,
      'workflows-scanned': report.discovery.filesScanned,
      'monthly-waste-min-usd': report.totals.monthlyWasteMinUsd,
      'monthly-waste-max-usd': report.totals.monthlyWasteMaxUsd,
      'annual-waste-max-usd': report.totals.annualWasteMaxUsd,
      'license-tier': report.license.tier,
      'report-path': artifacts.reportPath,
      'sarif-path': artifacts.sarifPath || '',
      'csv-path': artifacts.csvPath || '',
      'executive-report-path': artifacts.executiveReportPath || ''
    });
  }

  if (exitCode !== 0) {
    process.exitCode = exitCode;
  }
}

// Auto-execute when invoked directly (Node ESM or bundled CJS)
const isBundledDirect = typeof __IS_DIRECT_EXEC__ !== 'undefined' && __IS_DIRECT_EXEC__;
const isDirectEsm =
  typeof __IS_DIRECT_EXEC__ === 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase().endsWith('index.mjs');

if (isBundledDirect || isDirectEsm) {
  main().catch((err) => {
    console.error(`::error title=RunnerBillGuard Fatal Error::${err.message}`);
    process.exitCode = 1;
  });
}

exports.runRunnerBillGuard = runRunnerBillGuard;
exports.main = main;

};

module.exports = __req('./index.mjs');
