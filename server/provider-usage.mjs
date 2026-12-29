// Provider accounting is intentionally not a billing or quota enforcement
// mechanism. An accepted upstream request may still fail, be free, or be billed.
// A chat round that includes web tools is one upstream request; subsequent
// rounds increment separately. Only validated provider-reported tokens count.
const count = value => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000 ? value : undefined
export function reportedTokens(event) {
  const usage = event?.usageMetadata ?? event?.usage
  if (!usage || typeof usage !== 'object') return undefined
  const total = count(usage.totalTokenCount ?? usage.total_tokens)
  if (total !== undefined) return total
  const input = count(usage.promptTokenCount ?? usage.prompt_tokens ?? usage.input_tokens)
  const output = count(usage.candidatesTokenCount ?? usage.completion_tokens ?? usage.output_tokens)
  return input !== undefined && output !== undefined ? input + output : undefined
}

// Metering must not cause a second inference, nor prevent the user from receiving
// an already-requested result when the analytics store is unavailable.
export async function recordProviderUsage(sql, user, keyUsageId, category, tokens, activity) {
  if (activity && (category === 'chat' || activity.generated)) {
    try { await recordActivity(sql,user,category,activity) }
    catch { console.warn('Daily activity unavailable.') }
  }
  if (!keyUsageId) return
  const value = count(tokens)
  try {
    await sql`INSERT INTO fathom_app.provider_usage AS usage
      (user_id, key_usage_id, chat_requests, image_requests, speech_requests, token_reports, reported_tokens)
      VALUES (${user}, ${keyUsageId}, ${category === 'chat' ? 1 : 0}, ${category === 'image' ? 1 : 0}, ${category === 'speech' ? 1 : 0}, ${value === undefined ? 0 : 1}, ${value ?? 0})
      ON CONFLICT(user_id,key_usage_id) DO UPDATE SET
      chat_requests=usage.chat_requests+excluded.chat_requests,
      image_requests=usage.image_requests+excluded.image_requests,
      speech_requests=usage.speech_requests+excluded.speech_requests,
      token_reports=usage.token_reports+excluded.token_reports,
      reported_tokens=usage.reported_tokens+excluded.reported_tokens`
  } catch { console.warn('Provider usage accounting unavailable.') }
}

// Join only current connections, never return usage IDs or historical removed
// credentials. A replacement key starts its own counters; reconnecting does not.
export async function usageForAccount(sql, user) {
  const rows = await sql`SELECT connection->>'id' AS id,
    COALESCE(u.chat_requests,0)::text AS chat_requests,
    COALESCE(u.image_requests,0)::text AS image_requests,
    COALESCE(u.speech_requests,0)::text AS speech_requests,
    COALESCE(u.token_reports,0)::text AS token_reports,
    COALESCE(u.reported_tokens,0)::text AS reported_tokens
    FROM fathom_app.provider_accounts p, jsonb_array_elements(p.registry->'connections') AS connection
    LEFT JOIN fathom_app.provider_usage u ON u.user_id=${user}
      AND u.key_usage_id=COALESCE(connection->>'usageId',connection->>'id')::uuid
    WHERE p.user_id=${user}`
  return rows.map(row => ({id:row.id, chatRequests:row.chat_requests, imageRequests:row.image_requests,
    speechRequests:row.speech_requests, tokenReports:row.token_reports, reportedTokens:row.reported_tokens}))
}

// A null dimension means "not reported". Zero is an actual provider report.
// A stream can send cumulative snapshots. Keep the last valid count per side.
export function tokenParts(event, previous = {}) {
  const usage = event?.usageMetadata ?? event?.usage
  if (!usage) return previous
  return {
    input: count(usage.promptTokenCount ?? usage.prompt_tokens ?? usage.input_tokens) ?? previous.input,
    output: count(usage.candidatesTokenCount ?? usage.completion_tokens ?? usage.output_tokens) ?? previous.output,
  }
}

async function recordActivity(sql, user, category, {source, provider, model, input, output, generated}) {
  const incoming = count(input) ?? null, outgoing = count(output) ?? null
  await sql`INSERT INTO fathom_app.model_activity AS a
    (user_id,day,source,provider,model,chats,images,input_tokens,output_tokens,input_reports,output_reports)
    VALUES (${user}, (now() AT TIME ZONE 'UTC')::date, ${source}, ${provider}, ${model},
      ${category === 'chat' ? 1 : 0}, ${generated ? 1 : 0}, ${incoming}, ${outgoing},
      ${incoming === null ? 0 : 1}, ${outgoing === null ? 0 : 1})
    ON CONFLICT (user_id,day,source,provider,model) DO UPDATE SET
      chats=a.chats+excluded.chats, images=a.images+excluded.images,
      input_tokens=coalesce(a.input_tokens+excluded.input_tokens,a.input_tokens,excluded.input_tokens),
      output_tokens=coalesce(a.output_tokens+excluded.output_tokens,a.output_tokens,excluded.output_tokens),
      input_reports=a.input_reports+excluded.input_reports, output_reports=a.output_reports+excluded.output_reports`
}

export async function activityForAccount(sql,user,days) {
  // Bound the result by returning one row per day and one per model, not
  // every day/model combination. Both views come from the same snapshot.
  const rows=await sql`SELECT to_char(day,'YYYY-MM-DD') AS day, source, provider, model,
    sum(chats)::text AS chats, sum(images)::text AS images,
    sum(input_tokens)::text AS input, sum(output_tokens)::text AS output,
    sum(input_reports)::text AS "inputReports", sum(output_reports)::text AS "outputReports",
    to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD') AS today
    FROM fathom_app.model_activity WHERE user_id=${user}
    AND day BETWEEN (now() AT TIME ZONE 'UTC')::date - (${days}::int - 1) AND (now() AT TIME ZONE 'UTC')::date
    GROUP BY GROUPING SETS ((day),(source,provider,model),())
    ORDER BY day ASC, source, provider, model`
  const totals = rows.find(row=>!row.day && !row.source)
  return {days,today:totals.today,totals,daily:rows.filter(row=>row.day),models:rows.filter(row=>row.source)}
}
