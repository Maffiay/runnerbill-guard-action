// Comprehensive RunnerBillGuard Test Suite (Zero External Dependencies — node --test)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { parseWorkflowYaml } from '../src/yaml-parser.mjs';
import { getPricingProfile, resolveRunnerPricing, expandJobMatrix, parseCronRunsPerMonth } from '../src/pricing.mjs';
import { verifyLicenseKey, EMBEDDED_PUBLIC_KEY_PEM } from '../src/license.mjs';
import { analyzeWorkflowContent } from '../src/analyzer.mjs';
import { buildOrgAuditCsv, buildSarifReport } from '../src/reporters.mjs';
import { runRunnerBillGuard } from '../src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const actionDir = path.resolve(__dirname, '..');
const distPath = path.join(actionDir, 'dist', 'index.js');
const examplesDir = path.join(actionDir, 'examples');

function toBase64Url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function makeTestKeypairAndToken(payloadOverrides = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const payload = {
    product: 'runnerbill-guard',
    tier: 'team',
    keyId: 'RBG-TEST-001',
    org: '*',
    maxRepos: -1,
    issuedAt: '2026-12-26',
    expiresAt: null,
    ...payloadOverrides
  };
  const payloadB64 = toBase64Url(Buffer.from(JSON.stringify(payload), 'utf8'));
  const sig = crypto.sign('sha256', Buffer.from(`RBGPRO-1.${payloadB64}`, 'utf8'), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363'
  });
  return {
    publicKeyPem: pubPem,
    token: `RBGPRO-1.${payloadB64}.${toBase64Url(sig)}`
  };
}

function makeTempDir(prefix = 'rbg-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function walkAllFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walkAllFiles(abs, out);
    else if (entry.isFile()) out.push(abs);
  }
  return out;
}

test('1. Pure-JS YAML parser handles mappings, flush/indented sequences, flow arrays, block scalars, comments, anchors & line numbers', () => {
  const sample = `
# Workflow comment
name: Sample CI # inline comment
on:
  push:
    branches:
    - main
    - release
  pull_request: [opened, synchronize]
  schedule:
    - cron: '*/10 * * * *' # every 10 min

concurrency: { group: ci-group, cancel-in-progress: true }

jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - name: Run Script
        run: |
          echo "hello # not a comment"
          npm test
`;
  const parsed = parseWorkflowYaml(sample);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.data.name, 'Sample CI');
  assert.deepEqual(parsed.data.on.push.branches, ['main', 'release']);
  assert.deepEqual(parsed.data.on.pull_request, ['opened', 'synchronize']);
  assert.equal(parsed.data.on.schedule[0].cron, '*/10 * * * *');
  assert.equal(parsed.data.concurrency['cancel-in-progress'], true);
  assert.equal(parsed.data.jobs.build['timeout-minutes'], 15);
  assert.equal(parsed.data.jobs.build.steps[0].with['fetch-depth'], 0);
  assert.match(parsed.data.jobs.build.steps[1].run, /hello # not a comment/);
  assert.ok(parsed.lines['jobs.build'] > 10);
  assert.ok(parsed.lines['on.schedule.0.cron'] > 5);
});

test('2. Official 2026 & Classic GitHub runner pricing math, larger runners, matrix expansion & cron frequency', () => {
  // 2026 Official Jan 1, 2026 rates
  const p2026 = getPricingProfile('2026');
  assert.equal(resolveRunnerPricing('ubuntu-latest', p2026).ratePerMin, 0.006);
  assert.equal(resolveRunnerPricing('ubuntu-slim', p2026).ratePerMin, 0.002);
  assert.equal(resolveRunnerPricing('windows-latest', p2026).ratePerMin, 0.010);
  assert.equal(resolveRunnerPricing('macos-latest', p2026).ratePerMin, 0.062);
  assert.equal(resolveRunnerPricing('macos-latest-large', p2026).ratePerMin, 0.077);
  assert.equal(resolveRunnerPricing('macos-latest-xlarge', p2026).ratePerMin, 0.102);
  assert.equal(resolveRunnerPricing('ubuntu-latest-16-cores', p2026).ratePerMin, 0.042);
  assert.equal(p2026.storagePerGbMonth, 0.25);

  // Classic 1x/2x/10x rates ($0.008 / $0.016 / $0.080 -> 360 min hung macOS job = $28.80!)
  const pClassic = getPricingProfile('classic');
  assert.equal(resolveRunnerPricing('ubuntu-latest', pClassic).ratePerMin, 0.008);
  assert.equal(resolveRunnerPricing('windows-latest', pClassic).ratePerMin, 0.016);
  const macClassic = resolveRunnerPricing('macos-latest', pClassic);
  assert.equal(macClassic.ratePerMin, 0.08);
  assert.equal(macClassic.multiplierVsUbuntu, 10);
  assert.equal(Number((360 * macClassic.ratePerMin).toFixed(2)), 28.8);

  // Matrix expansion with exclude & include
  const mat = expandJobMatrix(
    {
      'runs-on': '${{ matrix.os }}',
      strategy: {
        matrix: {
          os: ['ubuntu-latest', 'macos-latest'],
          node: [18, 20, 22],
          exclude: [{ os: 'macos-latest', node: 18 }]
        }
      }
    },
    p2026
  );
  assert.equal(mat.totalLegs, 5);
  assert.equal(mat.hasMacos, true);
  assert.equal(mat.hasMultipleOs, true);

  // Cron math
  assert.equal(parseCronRunsPerMonth('*/5 * * * *').runsPerMonth, 8640);
  assert.equal(parseCronRunsPerMonth('*/15 * * * *').runsPerMonth, 2880);
  assert.equal(parseCronRunsPerMonth('0 */6 * * *').runsPerMonth, 120);
  assert.equal(parseCronRunsPerMonth('* * * * *').throttledByGitHub5MinFloor, true);
  assert.equal(parseCronRunsPerMonth('* * * * *').runsPerMonth, 8640);
});

test('3. All 10 FinOps billing traps (RBG-001..RBG-010) trigger accurately with USD waste ranges & 1-click YAML patches', async () => {
  const tmpOut = makeTempDir('rbg-all10-');
  const res2026 = await runRunnerBillGuard({
    rootDir: path.join(examplesDir, 'wasteful-repo'),
    pricingProfile: '2026',
    outputDir: tmpOut
  });

  const hitRules = new Set(res2026.report.findings.map((f) => f.ruleId));
  for (let i = 1; i <= 10; i++) {
    const id = `RBG-${String(i).padStart(3, '0')}`;
    assert.ok(hitRules.has(id), `Expected rule ${id} to trigger, got: ${[...hitRules].join(', ')}`);
  }

  assert.ok(res2026.report.totals.monthlyWasteMinUsd > 100, 'Wasteful repo should exceed $100/mo min waste');
  assert.ok(res2026.report.totals.monthlyWasteMaxUsd > res2026.report.totals.monthlyWasteMinUsd);
  assert.ok(res2026.report.findings.every((f) => typeof f.patchYaml === 'string' && f.patchYaml.length > 10));

  // Verify Classic rate card shows exact $28.80 single-hang exposure on macos-latest missing timeout
  const resClassic = await runRunnerBillGuard({
    rootDir: path.join(examplesDir, 'wasteful-repo'),
    pricingProfile: 'classic',
    outputDir: tmpOut
  });
  const macHang = resClassic.report.findings.find((f) => f.ruleId === 'RBG-001' && f.jobId === 'lint-on-macos');
  assert.ok(macHang, 'Must find RBG-001 on lint-on-macos');
  assert.equal(macHang.singleHangExposureUsd, 28.8);

  // Also test Cargo & Go uncached rules directly
  const cargoGoYaml = `
name: Rust and Go
on: workflow_dispatch
jobs:
  rust-go:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-go@v5
        with:
          go-version: '1.23'
          cache: false
      - run: cargo test
`;
  const cgRes = analyzeWorkflowContent({ content: cargoGoYaml, file: '.github/workflows/rust-go.yml' });
  const cgRbg3 = cgRes.findings.filter((f) => f.ruleId === 'RBG-003');
  assert.equal(cgRbg3.length, 2, 'Should catch both Go cache:false and uncached Cargo');

  fs.rmSync(tmpOut, { recursive: true, force: true });
});

test('4. Optimized fixture passes 100/100 + anti-false-positive guards (xcodebuild, setup-go@v5 default cache, release fetch-depth:0, reusable caller)', async () => {
  const tmpOut = makeTempDir('rbg-clean-');
  const cleanRes = await runRunnerBillGuard({
    rootDir: path.join(examplesDir, 'optimized-repo'),
    failOn: 'medium',
    outputDir: tmpOut
  });
  assert.equal(cleanRes.report.status, 'pass');
  assert.equal(cleanRes.report.score, 100);
  assert.equal(cleanRes.report.counts.total, 0);
  assert.equal(cleanRes.report.totals.monthlyWasteMaxUsd, 0);
  assert.equal(cleanRes.exitCode, 0);

  // Legitimate macOS Xcode build + Go v5 default cache + release fetch-depth:0 + reusable caller -> 0 findings!
  const legitYaml = `
name: Release iOS & Go
on:
  release:
    types: [published]
jobs:
  call-shared:
    uses: org/repo/.github/workflows/shared.yml@v1
  ios-release:
    runs-on: macos-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-go@v5
        with:
          go-version: '1.23'
      - name: Build iOS App
        run: xcodebuild -scheme App archive
`;
  const legitRes = analyzeWorkflowContent({ content: legitYaml, file: '.github/workflows/release.yml' });
  assert.equal(legitRes.findings.length, 0, `Expected 0 false positives, got: ${legitRes.findings.map((f) => f.ruleId).join(', ')}`);

  fs.rmSync(tmpOut, { recursive: true, force: true });
});

test('5. Offline ES256 Pro license verification: empty, valid, tampered, wrong key, expired, product mismatch & org scoping', () => {
  const free = verifyLicenseKey('');
  assert.equal(free.isPro, false);
  assert.equal(free.tier, 'free');

  const { publicKeyPem, token } = makeTestKeypairAndToken({ tier: 'team', keyId: 'RBG-TEAM-42' });
  const ok = verifyLicenseKey(token, { publicKeyPem });
  assert.equal(ok.valid, true);
  assert.equal(ok.isPro, true);
  assert.equal(ok.tier, 'team');
  assert.equal(ok.keyId, 'RBG-TEAM-42');

  // Tampered payload rejected
  const parts = token.split('.');
  const fakePayload = toBase64Url(Buffer.from(JSON.stringify({ product: 'runnerbill-guard', tier: 'agency', keyId: 'HACK' })));
  const tampered = verifyLicenseKey(`${parts[0]}.${fakePayload}.${parts[2]}`, { publicKeyPem });
  assert.equal(tampered.valid, false);
  assert.equal(tampered.isPro, false);

  // Wrong public key rejected
  const other = makeTestKeypairAndToken();
  assert.equal(verifyLicenseKey(token, { publicKeyPem: other.publicKeyPem }).valid, false);

  // Wrong product ID rejected
  const wrongProd = makeTestKeypairAndToken({ product: 'paypage-guard' });
  assert.equal(verifyLicenseKey(wrongProd.token, { publicKeyPem: wrongProd.publicKeyPem }).valid, false);

  // Expired token rejected
  const exp = makeTestKeypairAndToken({ expiresAt: '2025-01-01' });
  const expRes = verifyLicenseKey(exp.token, { publicKeyPem: exp.publicKeyPem, now: new Date('2026-12-26T00:00:00Z') });
  assert.equal(expRes.valid, false);
  assert.match(expRes.reason, /expired/i);

  // Org-scoped enforcement
  const scoped = makeTestKeypairAndToken({ org: 'acme-corp' });
  assert.equal(verifyLicenseKey(scoped.token, { publicKeyPem: scoped.publicKeyPem, repoOwner: 'ACME-CORP' }).isPro, true);
  assert.equal(verifyLicenseKey(scoped.token, { publicKeyPem: scoped.publicKeyPem, repoOwner: 'other-org' }).isPro, false);
});

test('6. Free Core caps at 5 workflows & 1 repo while Pro unlocks unlimited org repos, SARIF 2.1.0, CSV, SHA-256 Executive Report & Budget Gate', async () => {
  const tmp = makeTempDir('rbg-gating-');
  const repoA = path.join(tmp, 'repo-a');
  const repoB = path.join(tmp, 'repo-b');
  fs.mkdirSync(path.join(repoA, '.github', 'workflows'), { recursive: true });
  fs.mkdirSync(path.join(repoB, '.github', 'workflows'), { recursive: true });

  const wfBody = `name: WF\non: push\njobs:\n  t:\n    runs-on: macos-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test\n`;
  for (let i = 1; i <= 6; i++) {
    fs.writeFileSync(path.join(repoA, '.github', 'workflows', `wf-${i}.yml`), wfBody, 'utf8');
  }
  fs.writeFileSync(path.join(repoB, '.github', 'workflows', 'wf-b.yml'), wfBody, 'utf8');

  // Free Core run
  const freeRes = await runRunnerBillGuard({
    rootDir: tmp,
    repoPaths: ['repo-a', 'repo-b'],
    outputDir: path.join(tmp, 'out-free')
  });
  assert.equal(freeRes.report.license.isPro, false);
  assert.equal(freeRes.report.discovery.filesScanned, 5);
  assert.equal(freeRes.report.discovery.truncatedWorkflows, 1);
  assert.equal(freeRes.report.discovery.truncatedRepos, 1);
  assert.equal(freeRes.artifacts.sarifPath, '');
  assert.equal(freeRes.artifacts.csvPath, '');
  assert.equal(freeRes.artifacts.executiveReportPath, '');
  assert.match(freeRes.summaryMarkdown, /Free Core Limit Reached/);

  // Pro run with budget gate
  const { publicKeyPem, token } = makeTestKeypairAndToken({ tier: 'org', keyId: 'RBG-ORG-99' });
  const proRes = await runRunnerBillGuard({
    rootDir: tmp,
    repoPaths: ['repo-a', 'repo-b'],
    maxMonthlyWasteUsd: 50,
    outputDir: path.join(tmp, 'out-pro'),
    licenseKey: token,
    publicKeyPem
  });
  assert.equal(proRes.report.license.isPro, true);
  assert.equal(proRes.report.discovery.filesScanned, 7);
  assert.equal(proRes.report.discovery.truncatedWorkflows, 0);
  assert.equal(proRes.report.discovery.truncatedRepos, 0);
  assert.equal(proRes.report.budgetGate.breached, true);
  assert.equal(proRes.report.status, 'fail');
  assert.equal(proRes.exitCode, 1);

  assert.ok(fs.existsSync(proRes.artifacts.sarifPath));
  assert.ok(fs.existsSync(proRes.artifacts.csvPath));
  assert.ok(fs.existsSync(proRes.artifacts.executiveReportPath));

  const sarif = JSON.parse(fs.readFileSync(proRes.artifacts.sarifPath, 'utf8'));
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].tool.driver.name, 'RunnerBillGuard');
  assert.equal(sarif.runs[0].results.length, proRes.report.findings.length);

  const execMd = fs.readFileSync(proRes.artifacts.executiveReportPath, 'utf8');
  assert.match(execMd, /sha256:[a-f0-9]{64}/);
  assert.match(execMd, /repo-a/);
  assert.match(execMd, /repo-b/);

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('7. Org CSV reporter neutralizes spreadsheet formula injection (=, +, -, @)', () => {
  const csv = buildOrgAuditCsv({
    metadata: { repository: '=HYPERLINK("http://evil")' },
    pricingProfile: { id: '2026' },
    findings: [
      {
        repo: '=CMD|calc',
        file: '.github/workflows/ci.yml',
        line: 5,
        jobId: '+SUM(1,2)',
        ruleId: 'RBG-001',
        severity: 'high',
        category: 'runaway-hang-protection',
        monthlyWasteMinUsd: 10,
        monthlyWasteMaxUsd: 30,
        message: '@malicious formula',
        remediation: '-add timeout'
      }
    ]
  });
  assert.match(csv, /'=CMD\|calc/);
  assert.match(csv, /'\+SUM\(1,2\)/);
  assert.match(csv, /'@malicious formula/);
  assert.match(csv, /'-add timeout/);
});

test('8. Optional GitHub REST API integration: Pro 30-day calibration & sticky PR comment POST/PATCH upsert', async () => {
  const comments = [];
  let postCount = 0;
  let patchCount = 0;

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url.includes('/actions/runs')) {
        const runs = Array.from({ length: 10 }, () => ({
          path: '.github/workflows/ci-bleed.yml',
          name: 'Wasteful CI Pipeline (Demo Fixture)',
          run_started_at: '2026-12-20T10:00:00Z',
          updated_at: '2026-12-20T10:08:00Z'
        }));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ total_count: 300, workflow_runs: runs }));
        return;
      }
      if (req.method === 'GET' && req.url.includes('/issues/77/comments')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(comments));
        return;
      }
      if (req.method === 'POST' && req.url.includes('/issues/77/comments')) {
        postCount++;
        const parsed = JSON.parse(body);
        const created = { id: 9001, body: parsed.body, html_url: 'https://github.com/org/repo/pull/77#issuecomment-9001' };
        comments.push(created);
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(created));
        return;
      }
      if (req.method === 'PATCH' && req.url.includes('/issues/comments/9001')) {
        patchCount++;
        const parsed = JSON.parse(body);
        comments[0].body = parsed.body;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(comments[0]));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const apiBaseUrl = `http://127.0.0.1:${port}`;
  const outDir = makeTempDir('rbg-api-');
  const { publicKeyPem, token } = makeTestKeypairAndToken({ tier: 'team', keyId: 'RBG-API-01' });

  try {
    const run1 = await runRunnerBillGuard({
      rootDir: path.join(examplesDir, 'wasteful-repo'),
      repository: 'acme/demo-app',
      prNumber: 77,
      postPrComment: true,
      useApiCalibration: true,
      githubToken: 'ghs_mock_token_for_local_test',
      apiBaseUrl,
      outputDir: outDir,
      licenseKey: token,
      publicKeyPem
    });
    assert.equal(run1.report.apiCalibration.enabled, true);
    assert.equal(run1.report.workflows[0].estimatedMonthlyRuns, 300);
    assert.equal(run1.prCommentResult.posted, true);
    assert.equal(run1.prCommentResult.updated, false);
    assert.equal(postCount, 1);

    // Second run updates the sticky comment via PATCH instead of creating a duplicate
    const run2 = await runRunnerBillGuard({
      rootDir: path.join(examplesDir, 'wasteful-repo'),
      repository: 'acme/demo-app',
      prNumber: 77,
      postPrComment: true,
      useApiCalibration: true,
      githubToken: 'ghs_mock_token_for_local_test',
      apiBaseUrl,
      outputDir: outDir,
      licenseKey: token,
      publicKeyPem
    });
    assert.equal(run2.prCommentResult.posted, true);
    assert.equal(run2.prCommentResult.updated, true);
    assert.equal(postCount, 1);
    assert.equal(patchCount, 1);
  } finally {
    server.close();
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('9. Compiled single-file dist/index.js child-process E2E with GITHUB_OUTPUT, GITHUB_STEP_SUMMARY & secret-safe license handling', () => {
  assert.ok(fs.existsSync(distPath), 'dist/index.js must exist before running E2E test');
  execFileSync(process.execPath, ['--check', distPath]);

  const tmp = makeTempDir('rbg-dist-e2e-');
  const ghOut = path.join(tmp, 'gh_output.txt');
  const ghSum = path.join(tmp, 'gh_summary.md');
  const outDir = path.join(tmp, 'artifacts');
  fs.writeFileSync(ghOut, '', 'utf8');
  fs.writeFileSync(ghSum, '', 'utf8');

  // E2E Case A: Wasteful repo via compiled dist/index.js (verify unverified or supplied key never leaks to stdout)
  const suppliedKey = (process.env.RUNNERBILL_GUARD_TEST_LICENSE || '').trim();
  const { token: unverifiedTestToken } = makeTestKeypairAndToken({ tier: 'team', keyId: 'RBG-E2E-UNVERIFIED' });
  const testLicenseInput = suppliedKey || unverifiedTestToken;

  const procFail = spawnSync(process.execPath, [distPath], {
    cwd: path.join(examplesDir, 'wasteful-repo'),
    env: {
      ...process.env,
      GITHUB_WORKSPACE: path.join(examplesDir, 'wasteful-repo'),
      GITHUB_OUTPUT: ghOut,
      GITHUB_STEP_SUMMARY: ghSum,
      GITHUB_REPOSITORY: 'Maffiay/demo-saas',
      GITHUB_SHA: 'deadbeef1234',
      'INPUT_PRICING-PROFILE': '2026',
      'INPUT_FAIL-ON': 'critical',
      'INPUT_OUTPUT-DIR': outDir,
      'INPUT_LICENSE-KEY': testLicenseInput
    },
    encoding: 'utf8'
  });

  assert.equal(procFail.status, 1, `Expected exit code 1 on wasteful repo with fail-on=critical. stderr: ${procFail.stderr}`);
  assert.match(procFail.stdout, /::warning file=\.github\/workflows\/ci-bleed\.yml/);
  assert.ok(!procFail.stdout.includes(testLicenseInput), 'SECURITY: raw license key must NEVER appear in stdout');

  const outText = fs.readFileSync(ghOut, 'utf8');
  assert.match(outText, /status=fail/);
  assert.match(outText, /report-path=.+runnerbill-guard-report\.json/);
  if (suppliedKey) {
    assert.match(procFail.stdout, /Tier: (TEAM|ORG|AGENCY|PRO)/);
    assert.match(outText, /license-tier=(team|org|agency|pro)/);
    assert.match(outText, /sarif-path=.+runnerbill-guard\.sarif/);
    assert.match(outText, /csv-path=.+runnerbill-guard-org-audit\.csv/);
    assert.match(outText, /executive-report-path=.+runnerbill-guard-executive-report\.md/);
  } else {
    assert.match(procFail.stdout, /Tier: FREE/);
    assert.match(outText, /license-tier=free/);
  }

  const sumText = fs.readFileSync(ghSum, 'utf8');
  assert.match(sumText, /RunnerBillGuard — GitHub Actions CI FinOps Cost Audit/);
  assert.match(sumText, /1-Click YAML Patch Suggestions/);
  assert.match(sumText, /RBG-010/);

  // E2E Case B: Optimized repo via compiled dist/index.js on Free Core tier (no license key)
  const procPass = spawnSync(process.execPath, [distPath], {
    cwd: path.join(examplesDir, 'optimized-repo'),
    env: {
      ...process.env,
      GITHUB_WORKSPACE: path.join(examplesDir, 'optimized-repo'),
      'INPUT_FAIL-ON': 'medium',
      'INPUT_OUTPUT-DIR': path.join(tmp, 'artifacts-pass'),
      'INPUT_LICENSE-KEY': ''
    },
    encoding: 'utf8'
  });

  assert.equal(procPass.status, 0, `Expected exit code 0 on optimized repo. stdout: ${procPass.stdout}`);
  assert.match(procPass.stdout, /Tier: FREE/);
  assert.match(procPass.stdout, /Score: 100\/100/);

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('10. Zero-secret / zero-private-key leak audit across entire public repo + manifest & embedded P-256 public key verification', () => {
  // Verify public repo has zero private keys, zero real RBGPRO tokens, zero API secrets
  const allPublicFiles = walkAllFiles(actionDir).filter((p) => !p.includes(`${path.sep}.git${path.sep}`));
  assert.ok(allPublicFiles.length >= 10, 'Public repo should contain source, dist, manifest, docs, tests, fixtures');

  const forbiddenPatterns = [
    /BEGIN (?:EC |RSA |OPENSSH )?PRIVATE KEY/,
    /RBGPRO-1\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/,
    /\bghp_[A-Za-z0-9]{20,}\b/,
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
    /\bsk_live_[A-Za-z0-9]{20,}\b/,
    /\bapify_api_[A-Za-z0-9]{20,}\b/
  ];

  for (const abs of allPublicFiles) {
    const rel = path.relative(actionDir, abs);
    const content = fs.readFileSync(abs, 'utf8');
    for (const pat of forbiddenPatterns) {
      assert.ok(!pat.test(content), `SECRET LEAK DETECTED in public repo file ${rel} matching ${pat}`);
    }
  }

  // Verify manifest hygiene (action.yml, package.json, LICENSE)
  const actionYml = fs.readFileSync(path.join(actionDir, 'action.yml'), 'utf8');
  assert.ok(!actionYml.includes('\t'), 'action.yml must not contain raw tab characters');
  assert.match(actionYml, /using:\s*'node24'/);
  assert.match(actionYml, /main:\s*'dist\/index\.js'/);

  const pkg = JSON.parse(fs.readFileSync(path.join(actionDir, 'package.json'), 'utf8'));
  assert.equal(Object.keys(pkg.dependencies || {}).length, 0);
  assert.equal(Object.keys(pkg.devDependencies || {}).length, 0);

  const licenseTxt = fs.readFileSync(path.join(actionDir, 'LICENSE'), 'utf8');
  assert.match(licenseTxt, /MIT License/);

  // Verify embedded ES256 verification key is a valid SPKI P-256 PUBLIC key (never a private key)
  assert.match(EMBEDDED_PUBLIC_KEY_PEM, /-----BEGIN PUBLIC KEY-----/);
  assert.ok(!/PRIVATE KEY/.test(EMBEDDED_PUBLIC_KEY_PEM), 'Embedded key must NEVER be a private key');
  const pubKeyObj = crypto.createPublicKey(EMBEDDED_PUBLIC_KEY_PEM);
  assert.equal(pubKeyObj.asymmetricKeyType, 'ec');
  assert.equal(pubKeyObj.asymmetricKeyDetails.namedCurve, 'prime256v1');

  // Verify embedded public key rejects tokens signed by any untrusted ephemeral keypair
  const { token: untrustedToken } = makeTestKeypairAndToken({ tier: 'agency', keyId: 'RBG-UNTRUSTED-001' });
  const rejected = verifyLicenseKey(untrustedToken, { publicKeyPem: EMBEDDED_PUBLIC_KEY_PEM });
  assert.equal(rejected.valid, false);
  assert.equal(rejected.isPro, false);
});

test('11. GitHub Pages playground (docs/index.html) is zero-CDN, leak-free, checkout-wired, README-linked & pure 21-line MIT LICENSE', () => {
  const docsDir = path.join(actionDir, 'docs');
  const indexPath = path.join(docsDir, 'index.html');
  const nojekyllPath = path.join(docsDir, '.nojekyll');

  assert.equal(fs.existsSync(indexPath), true, 'Missing docs/index.html');
  assert.equal(fs.existsSync(nojekyllPath), true, 'Missing docs/.nojekyll');

  // Pure 21-line SPDX MIT LICENSE untouched
  const licText = fs.readFileSync(path.join(actionDir, 'LICENSE'), 'utf8');
  const licLines = licText.trimEnd().split(/\r?\n/);
  assert.equal(licLines.length, 21, `Expected pure 21-line SPDX MIT LICENSE, got ${licLines.length} lines`);
  assert.equal(licLines[0], 'MIT License');
  assert.match(licText, /Permission is hereby granted, free of charge/);

  // README live demo link + live checkout links preserved
  const readme = fs.readFileSync(path.join(actionDir, 'README.md'), 'utf8');
  assert.ok(readme.includes('https://maffiay.github.io/runnerbill-guard-action/'), 'README missing Live Interactive Demo link');
  assert.ok(readme.includes('https://mbd.pub/o/bread/YZaZmZ1ubQ=='), 'README missing Single Tool Pro checkout link');
  assert.ok(readme.includes('https://mbd.pub/o/bread/YZaZmZ1vZA=='), 'README missing All-5 DevOps Suite checkout link');

  const html = fs.readFileSync(indexPath, 'utf8');
  assert.ok(html.startsWith('<!DOCTYPE html>'), 'docs/index.html must start with <!DOCTYPE html>');
  assert.ok(html.includes('href="data:image/svg+xml,'), 'docs/index.html must include inline SVG favicon');

  // Zero external CDNs or network asset dependencies
  assert.ok(!/<script[^>]+src=/i.test(html), 'Zero external script tags allowed in docs/index.html');
  assert.ok(!/<link[^>]+href=["']https?:/i.test(html), 'Zero external stylesheet/font links allowed in docs/index.html');
  assert.ok(!/fonts\.googleapis|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|tailwindcss\.com/i.test(html), 'Zero external CDN URLs allowed');
  assert.ok(!/url\(\s*['"]?https?:/i.test(html), 'Zero external CSS url() allowed');
  assert.ok(!/\.\.\/src\//.test(html), 'Zero ../src/ path escapes allowed in docs/index.html');

  // Zero secrets, placeholders, or local Windows paths
  const privKeyRe = new RegExp(`BEGIN (?:EC |RSA |OPENSSH )?PRIVATE ${'KEY'}`);
  assert.ok(!privKeyRe.test(html), 'Private key leaked in docs/index.html');
  assert.ok(!/RBGPRO-1\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/.test(html), 'Signed license token leaked in docs/index.html');
  assert.ok(!/[A-Za-z]:\\\\Users\\\\|[dDcC]:\\\\/.test(html), 'Local Windows path leaked in docs/index.html');
  assert.ok(!/\b(?:TODO|FIXME|PLACEHOLDER|lorem ipsum)\b/i.test(html), 'Unfinished placeholder found in docs/index.html');

  // Required conversion links & core RunnerBillGuard rules/rates present
  assert.ok(html.includes('https://github.com/Maffiay/runnerbill-guard-action'), 'Missing GitHub repo link');
  assert.ok(html.includes('https://mbd.pub/o/bread/YZaZmZ1ubQ=='), 'Missing Single Tool Pro ¥108 checkout link');
  assert.ok(html.includes('https://mbd.pub/o/bread/YZaZmZ1vZA=='), 'Missing All-5 DevOps Suite ¥198 checkout link');
  assert.ok(html.includes('yao542223031@gmail.com'), 'Missing PayPal/invoice email');
  for (let i = 1; i <= 10; i++) {
    const id = `RBG-${String(i).padStart(3, '0')}`;
    assert.ok(html.includes(id), `docs/index.html missing rule ${id}`);
  }
  assert.ok(html.includes('0.062'), 'Missing 2026 macOS $0.062/min rate');
  assert.ok(html.includes('0.006'), 'Missing 2026 Linux $0.006/min rate');
});
