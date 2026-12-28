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
export async function recordProviderUsage(sql, user, keyUsageId, category, tokens) {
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
