// RunnerBillGuard Main GitHub Action & CLI Entrypoint (Zero Dependencies, Node 24)
import fs from 'node:fs';
import path from 'node:path';
import { severityMeetsThreshold } from './rules.mjs';
import { getPricingProfile, roundUsd } from './pricing.mjs';
import { verifyLicenseKey } from './license.mjs';
import { discoverWorkflowFiles, analyzeWorkflowContent } from './analyzer.mjs';
import { fetchWorkflowUsageCalibration, upsertPullRequestComment } from './github-api.mjs';
import {
  ACTION_VERSION,
  formatGitHubAnnotation,
  computeFinOpsScore,
  summarizeCounts,
  sortFindings,
  buildStepSummaryMarkdown,
  writeGitHubOutput,
  writeArtifacts
} from './reporters.mjs';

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
export async function runRunnerBillGuard(config = {}) {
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

export async function main() {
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
