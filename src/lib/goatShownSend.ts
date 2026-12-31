import fetchWithAuth from '@/lib/fetchWithAuth'
import type { ShownBody } from './goatShown'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

export const postShown = (body: ShownBody) => fetchWithAuth(`${API_URL}/api/map/chat-filter/shown`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})
