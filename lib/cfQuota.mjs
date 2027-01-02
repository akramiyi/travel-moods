// lib/cfQuota.mjs
// Shared Cloudflare GraphQL daily usage helper (supports both Pages Functions & Workers scripts).

const CF_GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';

async function runGraphql(cfToken, query, variables) {
  const res = await fetch(CF_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfToken}`,
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    return { error: `HTTP ${res.status}`, data: null };
  }
  const json = await res.json();
  if (Array.isArray(json?.errors) && json.errors.length > 0) {
    const firstMsg = String(json.errors[0]?.message || 'GraphQL error');
    return { error: firstMsg.slice(0, 140), data: json?.data || null };
  }
  return { error: null, data: json?.data || null };
}

/**
 * Fetches today's (UTC) Cloudflare Pages Functions + Workers invocations against the 100k/day free quota.
 * @param {string} cfToken
 * @param {string} accountId
 */
export async function fetchCloudflareDailyQuota(cfToken, accountId) {
  const cleanToken = String(cfToken || '').trim();
  const cleanAccount = String(accountId || '').trim();
  if (!cleanToken || !cleanAccount) return null;

  const now = new Date();
  const todayUtc = now.toISOString().slice(0, 10);
  const startIso = `${todayUtc}T00:00:00Z`;
  const tomorrowIso = new Date(Date.parse(startIso) + 86_400_000).toISOString().slice(0, 19) + 'Z';

  const workersQuery = `
    query ($accountTag: String!, $date: Date!) {
      viewer {
        accounts(filter: { accountTag: $accountTag }) {
          workersInvocationsAdaptive(
            filter: { date_geq: $date, date_leq: $date }
            limit: 20
          ) {
            sum { requests errors subrequests }
          }
        }
      }
    }
  `;

  const pagesQuery = `
    query ($accountTag: String!, $filter: AccountPagesFunctionsInvocationsAdaptiveGroupsFilter_InputObject) {
      viewer {
        accounts(filter: { accountTag: $accountTag }) {
          pagesFunctionsInvocationsAdaptiveGroups(
            filter: $filter
            limit: 20
          ) {
            sum { requests errors }
          }
        }
      }
    }
  `;

  const [workersRes, pagesRes] = await Promise.all([
    runGraphql(cleanToken, workersQuery, { accountTag: cleanAccount, date: todayUtc }).catch((e) => ({
      error: String(e?.message || e),
      data: null,
    })),
    runGraphql(cleanToken, pagesQuery, {
      accountTag: cleanAccount,
      filter: { datetime_geq: startIso, datetime_lt: tomorrowIso },
    }).catch((e) => ({
      error: String(e?.message || e),
      data: null,
    })),
  ]);

  if (workersRes.error && pagesRes.error && !workersRes.data && !pagesRes.data) {
    return { error: workersRes.error || pagesRes.error };
  }

  let workersRequests = 0;
  let pagesRequests = 0;
  let errors = 0;

  const wRows = workersRes.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive || [];
  for (const r of wRows) {
    workersRequests += Number(r?.sum?.requests || 0);
    errors += Number(r?.sum?.errors || 0);
  }

  const pRows = pagesRes.data?.viewer?.accounts?.[0]?.pagesFunctionsInvocationsAdaptiveGroups || [];
  for (const r of pRows) {
    pagesRequests += Number(r?.sum?.requests || 0);
    errors += Number(r?.sum?.errors || 0);
  }

  const requests = workersRequests + pagesRequests;
  const pctOfFreeQuota = Math.round((requests / 100_000) * 1000) / 10;
  return {
    requests,
    workersRequests,
    pagesRequests,
    errors,
    pctOfFreeQuota,
  };
}
