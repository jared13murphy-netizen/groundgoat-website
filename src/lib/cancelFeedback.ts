// The day-after-cancel feedback page (owner 12/21, reasons 12/22). The page is
// reached only from the email's "Tell Us Why" button: its ?t= token is signed
// by the server, which also sends the list of reasons and which of them open
// a short text box (one list, backend cancel_followup.REASONS / FOLLOW_UPS).

export const TEXT_MAX = 2000

export type CancelAnswer = {
  t: string
  reasons: string[]
  come_back: string | null
  comments: string | null
  feature_text: string | null
  tool_text: string | null
}

export function buildAnswer(token: string, picked: string[], allowed: string[],
                            comeBack: string, comments: string,
                            featureText = '', toolText = ''): CancelAnswer | null {
  const keep: string[] = []
  for (const r of picked) if (allowed.includes(r) && !keep.includes(r)) keep.push(r)
  const clip = (v: string) => (v || '').trim().slice(0, TEXT_MAX) || null
  const answer = {
    t: token,
    reasons: keep,
    come_back: clip(comeBack),
    comments: clip(comments),
    // a follow-up box only counts while its reason is ticked
    feature_text: keep.includes('missing_feature') ? clip(featureText) : null,
    tool_text: keep.includes('other_tool') ? clip(toolText) : null,
  }
  if (!answer.reasons.length && !answer.come_back && !answer.comments) return null
  return answer
}
