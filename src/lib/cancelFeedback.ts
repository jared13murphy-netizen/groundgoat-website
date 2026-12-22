// The day-after-cancel feedback page (owner 12/21). The page is reached only
// from the email's "Tell Us Why" button: its ?t= token is signed by the
// server, which also sends the list of reasons (one list, backend
// cancel_followup.REASONS).

export const TEXT_MAX = 2000

export type CancelAnswer = { t: string; reasons: string[]; come_back: string | null; comments: string | null }

export function buildAnswer(token: string, picked: string[], allowed: string[],
                            comeBack: string, comments: string): CancelAnswer | null {
  const keep: string[] = []
  for (const r of picked) if (allowed.includes(r) && !keep.includes(r)) keep.push(r)
  const clip = (v: string) => (v || '').trim().slice(0, TEXT_MAX) || null
  const answer = { t: token, reasons: keep, come_back: clip(comeBack), comments: clip(comments) }
  if (!answer.reasons.length && !answer.come_back && !answer.comments) return null
  return answer
}
