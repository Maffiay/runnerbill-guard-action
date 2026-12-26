// RunnerBillGuard Reporters — PR Annotations, Step Summary w/ 1-Click YAML Patches,
// JSON, Pro SARIF 2.1.0, Pro Org Multi-Repo CSV (formula-safe), & Pro SHA-256 Sealed Executive Report
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RULES, SEVERITY_ORDER } from './rules.mjs';
import { roundUsd } from './pricing.mjs';

export const ACTION_VERSION = '1.0.0';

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
export function formatGitHubAnnotation(finding, annotationMode = 'warning') {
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

export function computeFinOpsScore(findings) {
  let penalty = 0;
  for (const f of findings) {
    if (f.severity === 'critical') penalty += 20;
    else if (f.severity === 'high') penalty += 11;
    else if (f.severity === 'medium') penalty += 6;
    else penalty += 2;
  }
  return Math.max(0, 100 - penalty);
}

export function summarizeCounts(findings) {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, total: findings.length };
  for (const f of findings) {
    const sev = String(f.severity || 'low').toLowerCase();
    if (counts[sev] !== undefined) counts[sev]++;
  }
  return counts;
}

export function sortFindings(findings) {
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

export function formatUsd(n) {
  return `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Build rich Markdown summary for `$GITHUB_STEP_SUMMARY` and optional sticky PR comment.
 */
export function buildStepSummaryMarkdown(report) {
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
export function buildSarifReport(report) {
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
export function buildOrgAuditCsv(report) {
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
export function buildExecutiveFinOpsMarkdown(report) {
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

export function writeGitHubOutput(outputFile, kvMap) {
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

export function writeArtifacts(outputDir, report) {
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
