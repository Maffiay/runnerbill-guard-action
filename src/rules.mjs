// RunnerBillGuard — 10 Deterministic GitHub Actions FinOps Billing Traps (RBG-001 .. RBG-010)

export const SEVERITY_ORDER = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1
};

export function severityMeetsThreshold(severity, threshold) {
  const s = SEVERITY_ORDER[String(severity || 'low').toLowerCase()] || 0;
  const t = SEVERITY_ORDER[String(threshold || 'none').toLowerCase()] || 99;
  return s >= t;
}

export const RULES = {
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
