import { fetchAnimeList, searchTMDB, fetchAnimeDetails, isUpstreamBlocked } from "./scraper";
import { fetchAniListFeatured } from "@/lib/anilist";
import { HeroItem } from "@/lib/heroData";
import { FALLBACK_FEATURED } from "@/lib/fallbackCatalog";

function cleanTitle(text: string): string {
  if (!text) return "";
  let cleaned = text;
  cleaned = cleaned.replace(/%25e2%2599%2580/gi, "");
  cleaned = cleaned.replace(/%25e2%2599%2582/gi, "");
  cleaned = cleaned.replace(/%e2%99%80/gi, "");
  cleaned = cleaned.replace(/%e2%99%82/gi, "");
  cleaned = cleaned
    .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F900}-\u{1F9FF}]/gu, "")
    .replace(/[♀♂]/g, "");
  return cleaned.trim();
}

export async function getFeaturedAnime(): Promise<HeroItem[]> {
  try {
    // If upstream is Cloudflare-blocked, serve live AniList featured directly
    if (isUpstreamBlocked()) {
      const ani = await fetchAniListFeatured(6);
      return ani.length > 0 ? ani : FALLBACK_FEATURED;
    }

    const popularData = await fetchAnimeList(3);
    // If fetchAnimeList itself triggered the circuit breaker and fell back to AniList,
    // fetch rich banner hero items from AniList directly instead of hammering upstream 6x.
    if (isUpstreamBlocked()) {
      const ani = await fetchAniListFeatured(6);
      return ani.length > 0 ? ani : FALLBACK_FEATURED;
    }

    const rawItems = popularData.items?.slice(0, 6) || [];
    if (rawItems.length === 0) {
      const ani = await fetchAniListFeatured(6);
      return ani.length > 0 ? ani : FALLBACK_FEATURED;
    }

    const heroItems: HeroItem[] = (await Promise.all(
      rawItems.map(async (item): Promise<HeroItem | null> => {
        if (!item.title || !item.url) return null;
        try {
          const details = await fetchAnimeDetails({
            url: item.url,
            postId: item.postId || 0
          });

          const rawSlug = item.url.split('/').filter(Boolean).pop() || '';
          const slug = cleanTitle(rawSlug);
          const tmdb = isUpstreamBlocked() ? null : await searchTMDB(item.title, 'tv');

          const posterUrl = tmdb?.poster_path
            ? `https://image.tmdb.org/t/p/w342${tmdb.poster_path}`
            : details.poster || item.image || '';
          const backdropUrl = tmdb?.backdrop_path
            ? `https://image.tmdb.org/t/p/original${tmdb.backdrop_path}`
            : posterUrl;

          if (!posterUrl && !backdropUrl) return null;

          return {
            id: slug,
            title: cleanTitle(tmdb?.name || details.title || item.title),
            slug,
            backdropUrl,
            posterUrl,
            description: tmdb?.overview
              ? (tmdb.overview.length > 120 ? tmdb.overview.substring(0, 117) + '...' : tmdb.overview)
              : (details.synopsis ? details.synopsis.slice(0, 137) + (details.synopsis.length > 137 ? '...' : '') : 'Explore the latest episodes of this popular series.'),
            genres: tmdb?.genres?.map((g: { name: string }) => g.name).slice(0, 3) || details.genres?.slice(0, 3) || ['Anime', 'Trending'],
            year: tmdb?.first_air_date ? new Date(tmdb.first_air_date).getFullYear() : (details.year || new Date().getFullYear()),
            episodeCount: tmdb?.number_of_episodes || details.episodes?.length || 12,
            badge: 'POPULAR',
            watchUrl: `/title/${encodeURIComponent(slug)}`,
            titleUrl: `/title/${encodeURIComponent(slug)}`,
            rating: tmdb?.vote_average ? tmdb.vote_average.toFixed(1) : (details.rating ? (details.rating * 2).toFixed(1) : undefined)
          };
        } catch {
          return null;
        }
      })
    ))
    .filter((item): item is HeroItem => item !== null)
    .slice(0, 6);

    if (heroItems.length > 0) return heroItems;

    const ani = await fetchAniListFeatured(6);
    return ani.length > 0 ? ani : FALLBACK_FEATURED;
  } catch {
    const ani = await fetchAniListFeatured(6);
    return ani.length > 0 ? ani : FALLBACK_FEATURED;
  }
}
