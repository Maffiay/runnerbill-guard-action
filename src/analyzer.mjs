// RunnerBillGuard — Deterministic 10-Rule Static FinOps Analyzer for .github/workflows/*.yml
import fs from 'node:fs';
import path from 'node:path';
import { parseWorkflowYaml } from './yaml-parser.mjs';
import {
  getPricingProfile,
  resolveRunnerPricing,
  expandJobMatrix,
  parseCronRunsPerMonth,
  roundUsd
} from './pricing.mjs';
import { RULES } from './rules.mjs';
import { FREE_LIMITS } from './license.mjs';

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
export function normalizeTriggers(rawOn) {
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
export function discoverWorkflowFiles({ rootDir, workflowPath = '.github/workflows', repoPaths = [], isPro = false }) {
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
export function analyzeWorkflowContent({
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
