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

export const PRICING_PROFILES = {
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

export function getPricingProfile(profileName = '2026', customRates = null) {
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
export function resolveRunnerPricing(runsOn, pricingProfile) {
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
export function expandJobMatrix(job, pricingProfile) {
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
export function parseCronRunsPerMonth(cronExpr) {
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

export function roundUsd(amount) {
  return Math.round((Number(amount) + Number.EPSILON) * 100) / 100;
}
