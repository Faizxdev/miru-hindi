import { NextRequest, NextResponse } from 'next/server';
import { searchAnime } from '@/server/scraper';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim();
  const page = Number(searchParams.get('page') || 1);
  if (!q) return NextResponse.json({ items: [] }, { status: 200 });
  try {
    const items = await searchAnime(q, Number.isFinite(page) && page > 0 ? page : 1);
    return NextResponse.json({ items }, { status: 200 });
  } catch (e: any) {
    console.warn('[Search API] Warning:', e?.message || '');
    return NextResponse.json({ items: [] }, { status: 200 });
  }
}


