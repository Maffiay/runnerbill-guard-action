# RunnerBillGuard — GitHub Actions CI FinOps Cost Audit

**Zero-dependency Node 24 GitHub Action** that deterministically parses `.github/workflows/*.yml` (pure-JS YAML parser — zero `npm install`), detects **10 high-cost GitHub Actions billing traps**, calculates **monthly USD waste ranges** using official GitHub runner pricing, and emits **1-click copy-paste YAML patches** directly inside `$GITHUB_STEP_SUMMARY`, PR `::warning::` annotations, and optional sticky PR comments.

> **Live Interactive Demo:** [https://maffiay.github.io/runnerbill-guard-action/](https://maffiay.github.io/runnerbill-guard-action/) — 100% browser-local YAML Cost-Trap Scanner, 2026 & Classic Monthly Runner Bill Calculator, and copy-paste hardened YAML diff generator (zero uploads, zero CDNs).

> **100% Air-Gapped & Zero Telemetry**: Runs completely offline on your runner (`dependencies: {}`). Pro Team/Org features unlock via an offline cryptographic **ES256 (ECDSA P-256)** license key — zero outbound phone-home calls, zero SaaS agents, SOC2/ISO27001 friendly.

---

## Why Teams Bleed $200–$2,000+/Month in GitHub Actions

GitHub Actions bills private-repository runner minutes **rounded up to the nearest whole minute per job**, with **macOS runners costing >10× Linux**:

| Runner Tier | Official 2026 Rate (`pricing-profile: 2026`, eff. Jan 1, 2026) | Classic Rate Card (`pricing-profile: classic`) | 360-Min Default Hang Exposure |
| :--- | :---: | :---: | :---: |
| `ubuntu-slim` (1-core Linux) | `$0.002 / min` | `$0.004 / min` | `$0.72` / `$1.44` |
| `ubuntu-latest` (2-core Linux) | `$0.006 / min` | `$0.008 / min` | `$2.16` / `$2.88` |
| `windows-latest` (2-core Windows) | `$0.010 / min` | `$0.016 / min` | `$3.60` / `$5.76` |
| `macos-latest` (3/4-core macOS, **~10×**) | **`$0.062 / min`** | **`$0.080 / min`** | **`$22.32` / `$28.80`** |
| `macos-latest-large` (12-core) | `$0.077 / min` | `$0.120 / min` | `$27.72` / `$43.20` |
| `macos-latest-xlarge` (M2 Pro) | `$0.102 / min` | `$0.160 / min` | **`$36.72` / `$57.60`** |
| Larger Linux x64 (4 / 8 / 16 / 32 / 64c) | `$0.012` / `$0.022` / `$0.042` / `$0.082` / `$0.162` | `$0.016` / `$0.032` / `$0.064` / `$0.128` / `$0.256` | Scales linearly |
| Shared Artifact Storage | `$0.25 / GB-month` | `$0.25 / GB-month` | 90d default = 12.8× 7d retention |

*(Standard GitHub-hosted runners remain free on public repositories; larger runners are billed on both public and private repositories.)*

---

## 10 Deterministic FinOps Billing Traps Detected

| Rule ID | Billing Trap | Default Severity | What It Catches |
| :--- | :--- | :---: | :--- |
| **`RBG-001`** | Missing `timeout-minutes` | High / Medium | Jobs defaulting to 360 min (`$22.32`–`$28.80` per hung macOS job!) |
| **`RBG-002`** | Missing `concurrency` auto-cancel | High | `pull_request`/`push` workflows burning duplicate minutes on force-pushes |
| **`RBG-003`** | Uncached dependency installs | Medium / High | `setup-node`, `setup-python`, `setup-go` (legacy/disabled), `setup-java`, `cargo` without cache |
| **`RBG-004`** | Unfiltered docs-only triggers | Medium / High | Heavy CI running on `README.md` & `docs/**` commits (missing `paths-ignore`) |
| **`RBG-005`** | Over-provisioned macOS / Windows | **Critical** / High | Pure JS/TS/Python/Go lint or cross-platform unit tests running on 10× `macos-*` / `windows-*` |
| **`RBG-006`** | Matrix explosion / `fail-fast: false` | High / **Critical** | Uncapped OS × runtime matrices burning redundant legs & whole-minute rounding penalties |
| **`RBG-007`** | Default 90-day artifact retention | High / Medium | `actions/upload-artifact` missing `retention-days` (or `> 14` days) leaking `$0.25/GB-mo` storage |
| **`RBG-008`** | Redundant `fetch-depth: 0` | Medium | Full git history clones on non-release CI jobs inflating startup time & minute rounding |
| **`RBG-009`** | Floating `@main` / `@master` refs | High | Unpinned external actions risking supply-chain hijacks, breaking reruns & cache busts |
| **`RBG-010`** | High-frequency `cron` polling | **Critical** | `*/5`, `*/10`, `*/15` schedules firing 2,880–8,640 runs/mo (`$100–$1,000+/mo` silent bleed!) |

---

## 30-Second Quick Start (Free Core — MIT)

Create `.github/workflows/finops-audit.yml`:

```yaml
name: CI FinOps Guard

on:
  pull_request:
    paths:
      - '.github/workflows/**'

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

jobs:
  runnerbill-guard:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
      - uses: Maffiay/runnerbill-guard-action@v1
        with:
          pricing-profile: '2026'   # or 'classic' ($0.008/$0.016/$0.080)
          fail-on: 'critical'       # critical | high | medium | low | none
          post-pr-comment: 'true'   # sticky PR comment with 1-click YAML patches
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

---

## Free Core vs. Pro Team / Org License (One-Time, Zero Subscriptions)

| Capability | Free Core (MIT) | Single Tool Pro (`¥108` / ~$15 One-Time) | All-5 DevOps Suite (`¥198` / ~$27 One-Time) |
| :--- | :---: | :---: | :---: |
| All 10 Deterministic FinOps Rules (`RBG-001`..`RBG-010`) | Included | Included | Included |
| Official 2026 & Classic Runner Rate Cards + Custom Rates | Included | Included | Included |
| `$GITHUB_STEP_SUMMARY` + PR `::warning::` + 1-Click YAML Patches | Included | Included | Included |
| Sticky PR Savings Comment (`post-pr-comment: true`) | Included | Included | Included |
| Workflows Scanned per Run | Up to 5 | **Unlimited** | **Unlimited** |
| Multi-Repo / Org Directory Scanning (`repo-paths`) | 1 Repo | **Unlimited Org Repos** | **Unlimited Repos & All 5 Tools** |
| GitHub Security Tab **SARIF 2.1.0** (`runnerbill-guard.sarif`) | — | **Included** | **Included** |
| Formula-Safe **Org FinOps CSV Register** (`runnerbill-guard-org-audit.csv`) | — | **Included** | **Included** |
| **SHA-256 Sealed Executive FinOps Report** (`.md`) | — | **Included** | **Included** |
| Live 30-Day GitHub Actions API Run-Volume Calibration | — | **Included** | **Included** |
| Monthly Waste Budget Gate (`max-monthly-waste-usd`) | — | **Included** | **Included** |
| Air-Gapped Offline ES256 License Verification (Zero Phone-Home) | N/A | **Included** | **Included** |

Store your offline key in repository/org secret `RUNNERBILL_GUARD_LICENSE` and pass `license-key: ${{ secrets.RUNNERBILL_GUARD_LICENSE }}`.

### Get Your Offline ES256 Pro License (One-Time, Zero Subscriptions)

- **[Single Tool Lifetime Pro License (`¥108` / ~$15 USD one-time — WeChat Pay / Alipay via mbd.pub)](https://mbd.pub/o/bread/YZaZmZ1ubQ==)** — enter your team name & email in the pre-checkout form to receive your signed offline `ES256` key for RunnerBillGuard (zero subscriptions, zero phone-home).
- **[All-5 Full-Stack DevOps Pro Suite (`¥198` / ~$27 USD one-time — Save 63%)](https://mbd.pub/o/bread/YZaZmZ1vZA==)** — unlocks **BackupGrid + MetricGuard v1.1 + PayPageGuard + RunnerBillGuard + ChronoLedger** with lifetime offline ES256 keys.
- **Global USD / PayPal / Invoice Buyers**: Prefer USD PayPal or a direct company / agency invoice? Email [`yao542223031@gmail.com`](mailto:yao542223031@gmail.com) with your team name and selected license for direct offline `ES256` key fulfillment.
- *(Optional Companion)*: Pair with the **[3-in-1 Engineering Audit AI Skills Pack (`¥79`)](https://mbd.pub/o/bread/YZaZmZ1rZw==)** (API Sunset Auditor + PR Security Gate + Unit-Test Scaffolder).

---

## Inputs & Outputs

See [`action.yml`](action.yml) for the complete list of inputs (`workflow-path`, `repo-paths`, `pricing-profile`, `custom-rates-json`, `estimated-monthly-runs`, `estimated-job-minutes`, `fail-on`, `max-monthly-waste-usd`, `annotation-mode`, `output-dir`, `post-pr-comment`, `use-api-calibration`, `github-token`, `license-key`) and outputs (`status`, `score`, `findings-count`, `critical-count`, `high-count`, `workflows-scanned`, `monthly-waste-min-usd`, `monthly-waste-max-usd`, `annual-waste-max-usd`, `license-tier`, `report-path`, `sarif-path`, `csv-path`, `executive-report-path`).

---

## Honest Scope Disclosure

- Static USD waste figures represent transparent **conservative-to-upper monthly estimate ranges** for private-repository overage billing based on your workflow topology, runner multipliers, matrix fan-out, and cron cadence.
- Enable Pro `use-api-calibration: true` with `GITHUB_TOKEN` to automatically calibrate run frequencies and durations from your actual last 30 days of GitHub Actions workflow runs.

## License

MIT © 2026 Maffiay
