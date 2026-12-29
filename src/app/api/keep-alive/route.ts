import { databaseAnswers } from '@/lib/leads'

export const dynamic = 'force-dynamic'

// Called four times a day by the Vercel crons in vercel.json. The free Supabase plan pauses a quiet
// project, which stopped every website form in December 2026. Returns no data.
export async function GET() {
  const ok = await databaseAnswers()
  if (!ok) console.error('[keep-alive] the website database is not answering')
  return new Response(null, { status: ok ? 204 : 503, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } })
}
