// Optional Zero-Dependency GitHub REST API Integration (Node 24 Native fetch)
// 1. Pro Live Run-Frequency Calibration: reads recent 30-day workflow runs via GITHUB_TOKEN
// 2. Sticky PR FinOps Savings Comment: creates or updates a single PR comment (no spam!)

export const COMMENT_MARKER = '<!-- runnerbill-guard-finops-comment -->';

/**
 * Fetch 30-day workflow run frequency and average billed duration from GitHub REST API (Pro opt-in).
 * Gracefully returns `{ enabled: false, reason, byWorkflow: {} }` on offline/403/429 without failing CI.
 */
export async function fetchWorkflowUsageCalibration({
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
export async function upsertPullRequestComment({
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
