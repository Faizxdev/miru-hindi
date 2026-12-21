import { AnimeDetailsResponse, AnimeListResponse, EpisodeItem, ScheduleDay, ScheduleItem, SeriesListItem } from "@/server/types";
import { HeroItem } from "@/lib/heroData";
import { generateSlug } from "@/lib/utils";

const ANILIST_ENDPOINT = "https://graphql.anilist.co";
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const REQUEST_TIMEOUT_MS = 6000;

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();

interface AniListMedia {
  id: number;
  title?: { english?: string | null; romaji?: string | null; native?: string | null } | null;
  coverImage?: { extraLarge?: string | null; large?: string | null; medium?: string | null } | null;
  bannerImage?: string | null;
  description?: string | null;
  genres?: string[] | null;
  averageScore?: number | null;
  episodes?: number | null;
  duration?: number | null;
  startDate?: { year?: number | null } | null;
  seasonYear?: number | null;
  status?: string | null;
  format?: string | null;
  studios?: { nodes?: { name?: string | null }[] | null } | null;
  nextAiringEpisode?: { episode?: number | null; airingAt?: number | null } | null;
  recommendations?: {
    nodes?: {
      mediaRecommendation?: {
        id: number;
        title?: { english?: string | null; romaji?: string | null } | null;
        coverImage?: { large?: string | null; extraLarge?: string | null } | null;
        genres?: string[] | null;
        format?: string | null;
      } | null;
    }[] | null;
  } | null;
}

function getTitle(media: AniListMedia): string {
  return (media.title?.english || media.title?.romaji || media.title?.native || "Untitled Anime").trim();
}

function stripHtml(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function formatStatus(status?: string | null): string {
  switch (status) {
    case "RELEASING":
      return "Ongoing";
    case "FINISHED":
      return "Completed";
    case "NOT_YET_RELEASED":
      return "Upcoming";
    case "CANCELLED":
      return "Cancelled";
    case "HIATUS":
      return "Hiatus";
    default:
      return "Ongoing";
  }
}

function mediaToListItem(media: AniListMedia, isMovie: boolean = false): SeriesListItem {
  const title = getTitle(media);
  const slug = generateSlug(title) || String(media.id);
  const kind = isMovie || media.format === "MOVIE" ? "movies" : "series";
  const image = media.coverImage?.extraLarge || media.coverImage?.large || media.coverImage?.medium || undefined;

  return {
    title,
    url: `/${kind}/${slug}`,
    image,
    postId: media.id,
    episodeRange: media.nextAiringEpisode?.episode
      ? `Ep ${Math.max(1, media.nextAiringEpisode.episode - 1)}`
      : media.episodes
        ? `${media.episodes} Eps`
        : undefined,
  };
}

function mediaToHeroItem(media: AniListMedia): HeroItem {
  const title = getTitle(media);
  const slug = generateSlug(title) || String(media.id);
  const posterUrl = media.coverImage?.extraLarge || media.coverImage?.large || media.coverImage?.medium || "";
  const backdropUrl = media.bannerImage || posterUrl;
  const cleanDesc = stripHtml(media.description);
  const description = cleanDesc
    ? cleanDesc.length > 140
      ? cleanDesc.slice(0, 137).trim() + "..."
      : cleanDesc
    : "Stream this popular anime title on Miru Hindi.";

  return {
    id: slug,
    title,
    slug,
    backdropUrl,
    posterUrl,
    description,
    genres: (media.genres || []).slice(0, 3),
    year: media.seasonYear || media.startDate?.year || new Date().getFullYear(),
    rating: media.averageScore ? (media.averageScore / 10).toFixed(1) : undefined,
    episodeCount: media.episodes || (media.nextAiringEpisode?.episode ? Math.max(1, media.nextAiringEpisode.episode - 1) : 12),
    badge: media.status === "RELEASING" ? "AIRING NOW" : "TRENDING",
    watchUrl: `/title/${slug}`,
    titleUrl: `/title/${slug}`,
  };
}

async function queryAniList<T>(cacheKey: string, query: string, variables: Record<string, any> = {}): Promise<T | null> {
  const cached = memoryCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data as T;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "MiruHindi/1.0",
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      console.warn(`[AniList] HTTP ${res.status} for ${cacheKey}`);
      return null;
    }

    const json = await res.json();
    if (!json?.data) {
      return null;
    }

    memoryCache.set(cacheKey, { data: json.data, expiresAt: Date.now() + CACHE_TTL_MS });
    return json.data as T;
  } catch (err: any) {
    console.warn(`[AniList] Request warning (${cacheKey}):`, err?.message || "");
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

const LIST_MEDIA_FIELDS = `
  id
  title { english romaji }
  coverImage { extraLarge large medium }
  bannerImage
  description(asHtml: false)
  genres
  averageScore
  episodes
  seasonYear
  startDate { year }
  status
  format
  nextAiringEpisode { episode airingAt }
`;

export async function fetchAniListFeatured(limitCount: number = 6): Promise<HeroItem[]> {
  const query = `
    query ($perPage: Int) {
      Page(page: 1, perPage: $perPage) {
        media(type: ANIME, sort: TRENDING_DESC, format_in: [TV, TV_SHORT, ONA], isAdult: false) {
          ${LIST_MEDIA_FIELDS}
        }
      }
    }
  `;
  const data = await queryAniList<{ Page?: { media?: AniListMedia[] } }>(`featured:${limitCount}`, query, { perPage: limitCount * 2 });
  const media = data?.Page?.media || [];
  // Prefer titles that have a real widescreen bannerImage
  const withBanner = media.filter((m) => Boolean(m.bannerImage));
  const picked = (withBanner.length >= limitCount ? withBanner : [...withBanner, ...media.filter((m) => !m.bannerImage)]).slice(0, limitCount);
  return picked.map(mediaToHeroItem);
}

export async function fetchAniListSeries(
  page: number = 1,
  perPage: number = 12,
  sort: "TRENDING_DESC" | "POPULARITY_DESC" | "SCORE_DESC" | "UPDATED_AT_DESC" = "TRENDING_DESC"
): Promise<AnimeListResponse> {
  const query = `
    query ($page: Int, $perPage: Int, $sort: [MediaSort]) {
      Page(page: $page, perPage: $perPage) {
        media(type: ANIME, sort: $sort, format_in: [TV, TV_SHORT, ONA], isAdult: false) {
          ${LIST_MEDIA_FIELDS}
        }
      }
    }
  `;
  const data = await queryAniList<{ Page?: { media?: AniListMedia[] } }>(`series:${sort}:${page}:${perPage}`, query, {
    page,
    perPage,
    sort: [sort],
  });
  const items = (data?.Page?.media || []).map((m) => mediaToListItem(m, false));
  return { page, items };
}

export async function fetchAniListOngoing(page: number = 1, perPage: number = 12, search?: string): Promise<AnimeListResponse> {
  const hasSearch = Boolean(search && search.trim());
  const query = hasSearch
    ? `
      query ($page: Int, $perPage: Int, $search: String) {
        Page(page: $page, perPage: $perPage) {
          media(type: ANIME, status: RELEASING, search: $search, sort: POPULARITY_DESC, format_in: [TV, TV_SHORT, ONA], isAdult: false) {
            ${LIST_MEDIA_FIELDS}
          }
        }
      }
    `
    : `
      query ($page: Int, $perPage: Int) {
        Page(page: $page, perPage: $perPage) {
          media(type: ANIME, status: RELEASING, sort: POPULARITY_DESC, format_in: [TV, TV_SHORT, ONA], isAdult: false) {
            ${LIST_MEDIA_FIELDS}
          }
        }
      }
    `;
  const variables: Record<string, any> = { page, perPage };
  if (hasSearch) variables.search = search!.trim();

  const data = await queryAniList<{ Page?: { media?: AniListMedia[] } }>(`ongoing:${page}:${perPage}:${search || ""}`, query, variables);
  const items = (data?.Page?.media || []).map((m) => mediaToListItem(m, false));
  return { page, items };
}

export async function fetchAniListMovies(page: number = 1, perPage: number = 12, search?: string): Promise<AnimeListResponse> {
  const hasSearch = Boolean(search && search.trim());
  const query = hasSearch
    ? `
      query ($page: Int, $perPage: Int, $search: String) {
        Page(page: $page, perPage: $perPage) {
          media(type: ANIME, format: MOVIE, search: $search, sort: POPULARITY_DESC, isAdult: false) {
            ${LIST_MEDIA_FIELDS}
          }
        }
      }
    `
    : `
      query ($page: Int, $perPage: Int) {
        Page(page: $page, perPage: $perPage) {
          media(type: ANIME, format: MOVIE, sort: POPULARITY_DESC, isAdult: false) {
            ${LIST_MEDIA_FIELDS}
          }
        }
      }
    `;
  const variables: Record<string, any> = { page, perPage };
  if (hasSearch) variables.search = search!.trim();

  const data = await queryAniList<{ Page?: { media?: AniListMedia[] } }>(`movies:${page}:${perPage}:${search || ""}`, query, variables);
  const items = (data?.Page?.media || []).map((m) => mediaToListItem(m, true));
  return { page, items };
}

export async function fetchAniListFamily(page: number = 1, perPage: number = 12, search?: string): Promise<AnimeListResponse> {
  if (search && search.trim()) {
    const items = await searchAniList(search.trim(), page, perPage);
    return { page, items };
  }
  const query = `
    query ($page: Int, $perPage: Int) {
      Page(page: $page, perPage: $perPage) {
        media(type: ANIME, genre_in: ["Adventure", "Comedy"], sort: POPULARITY_DESC, format_in: [TV], isAdult: false) {
          ${LIST_MEDIA_FIELDS}
        }
      }
    }
  `;
  const data = await queryAniList<{ Page?: { media?: AniListMedia[] } }>(`family:${page}:${perPage}`, query, { page, perPage });
  const items = (data?.Page?.media || []).map((m) => mediaToListItem(m, false));
  return { page, items };
}

export async function searchAniList(search: string, page: number = 1, perPage: number = 18): Promise<SeriesListItem[]> {
  const clean = search.trim();
  if (!clean) return [];
  const query = `
    query ($page: Int, $perPage: Int, $search: String) {
      Page(page: $page, perPage: $perPage) {
        media(type: ANIME, search: $search, sort: SEARCH_MATCH, isAdult: false) {
          ${LIST_MEDIA_FIELDS}
        }
      }
    }
  `;
  const data = await queryAniList<{ Page?: { media?: AniListMedia[] } }>(`search:${clean.toLowerCase()}:${page}:${perPage}`, query, {
    page,
    perPage,
    search: clean,
  });
  return (data?.Page?.media || []).map((m) => mediaToListItem(m, m.format === "MOVIE"));
}

export async function fetchAniListByLetter(letter: string, page: number = 1, perPage: number = 18): Promise<AnimeListResponse> {
  const normalized = letter === "#" || letter === "0-9" ? "" : letter.toUpperCase();
  const query = `
    query ($page: Int, $perPage: Int) {
      Page(page: $page, perPage: $perPage) {
        media(type: ANIME, sort: POPULARITY_DESC, format_in: [TV, TV_SHORT, ONA, MOVIE], isAdult: false) {
          ${LIST_MEDIA_FIELDS}
        }
      }
    }
  `;
  const data = await queryAniList<{ Page?: { media?: AniListMedia[] } }>(`letter:pool:${page}`, query, { page: Math.min(page, 10), perPage: 50 });
  const all = (data?.Page?.media || []).map((m) => mediaToListItem(m, m.format === "MOVIE"));
  const filtered = normalized
    ? all.filter((it) => (it.title || "").trim().toUpperCase().startsWith(normalized))
    : all.filter((it) => /^[^A-Z]/i.test((it.title || "").trim()));
  return { page, items: filtered.slice(0, perPage) };
}

export async function fetchAniListUpcoming(limitCount: number = 12): Promise<{
  episodes: Array<{
    id: string;
    title: string;
    image: string;
    episode: string;
    countdown: number;
    url: string;
  }>;
}> {
  const nowSec = Math.floor(Date.now() / 1000);
  const query = `
    query ($perPage: Int, $greater: Int) {
      Page(page: 1, perPage: $perPage) {
        airingSchedules(airingAt_greater: $greater, sort: TIME) {
          id
          episode
          airingAt
          media {
            id
            isAdult
            title { english romaji }
            coverImage { large extraLarge }
            format
          }
        }
      }
    }
  `;
  const data = await queryAniList<{
    Page?: {
      airingSchedules?: Array<{
        id: number;
        episode: number;
        airingAt: number;
        media?: AniListMedia & { isAdult?: boolean };
      }>;
    };
  }>(`upcoming:${limitCount}`, query, { perPage: limitCount * 3, greater: nowSec });

  const seen = new Set<number>();
  const episodes = (data?.Page?.airingSchedules || [])
    .filter((s) => s.media && !s.media.isAdult && !seen.has(s.media.id))
    .map((s) => {
      const m = s.media!;
      seen.add(m.id);
      const title = getTitle(m);
      const slug = generateSlug(title) || String(m.id);
      return {
        id: String(s.id),
        title,
        image: m.coverImage?.extraLarge || m.coverImage?.large || "",
        episode: `Ep ${s.episode}`,
        countdown: s.airingAt,
        url: `/title/${slug}`,
      };
    })
    .filter((e) => Boolean(e.image))
    .slice(0, limitCount);

  return { episodes };
}

export async function fetchAniListSchedule(): Promise<ScheduleDay[]> {
  const nowSec = Math.floor(Date.now() / 1000);
  const weekEndSec = nowSec + 7 * 24 * 60 * 60;
  const query = `
    query ($start: Int, $end: Int) {
      Page(page: 1, perPage: 50) {
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
          episode
          airingAt
          media {
            id
            isAdult
            title { english romaji }
            coverImage { large medium }
            description(asHtml: false)
            format
          }
        }
      }
    }
  `;
  const data = await queryAniList<{
    Page?: {
      airingSchedules?: Array<{
        episode: number;
        airingAt: number;
        media?: AniListMedia & { isAdult?: boolean };
      }>;
    };
  }>("schedule:week", query, { start: nowSec, end: weekEndSec });

  const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const shortDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const dayMap: Record<string, ScheduleItem[]> = {
    Monday: [],
    Tuesday: [],
    Wednesday: [],
    Thursday: [],
    Friday: [],
    Saturday: [],
    Sunday: [],
  };

  for (const entry of data?.Page?.airingSchedules || []) {
    const m = entry.media;
    if (!m || m.isAdult) continue;
    const title = getTitle(m);
    const slug = generateSlug(title) || String(m.id);
    const date = new Date(entry.airingAt * 1000);
    const day = date.toLocaleDateString("en-US", { weekday: "long", timeZone: "Asia/Kolkata" });
    if (dayMap[day]) {
      dayMap[day].push({
        title,
        url: `/title/${slug}`,
        time: date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }),
        type: `Ep ${entry.episode}`,
        poster: m.coverImage?.large || m.coverImage?.medium || "",
        description: stripHtml(m.description).slice(0, 140),
        isNew: true,
      });
    }
  }

  const today = new Date();
  const todayIdx = (today.getDay() + 6) % 7;
  const schedule: ScheduleDay[] = dayNames.map((dayName, i) => {
    const items = dayMap[dayName] || [];
    const date = new Date();
    date.setDate(today.getDate() + (i - todayIdx));
    const dateStr = date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "Asia/Kolkata" });
    return {
      day: `${shortDays[i]} ${dateStr}`,
      count: items.length,
      items,
      isToday: i === todayIdx,
    };
  });

  return [...schedule.slice(todayIdx), ...schedule.slice(0, todayIdx)];
}

export async function fetchAniListDetails(slugOrQuery: string): Promise<AnimeDetailsResponse | null> {
  const cleanSearch = slugOrQuery
    .replace(/-(hindi-dubbed|hindi-dub|hindi-subbed|hindi-episodes|hindi)$/i, "")
    .replace(/-/g, " ")
    .trim();
  if (!cleanSearch) return null;

  const query = `
    query ($search: String) {
      Media(type: ANIME, search: $search, sort: SEARCH_MATCH, isAdult: false) {
        id
        title { english romaji native }
        coverImage { extraLarge large medium }
        bannerImage
        description(asHtml: false)
        genres
        averageScore
        episodes
        duration
        seasonYear
        startDate { year }
        status
        format
        nextAiringEpisode { episode airingAt }
        studios(isMain: true) { nodes { name } }
        recommendations(perPage: 10, sort: RATING_DESC) {
          nodes {
            mediaRecommendation {
              id
              title { english romaji }
              coverImage { large extraLarge }
              genres
              format
            }
          }
        }
      }
    }
  `;

  const data = await queryAniList<{ Media?: AniListMedia }>(`details:${cleanSearch.toLowerCase()}`, query, { search: cleanSearch });
  const media = data?.Media;
  if (!media) return null;

  const title = getTitle(media);
  const slug = generateSlug(title) || String(media.id);
  const isMovie = media.format === "MOVIE";
  const poster = media.coverImage?.extraLarge || media.coverImage?.large || media.coverImage?.medium || null;
  const releasedEps = media.nextAiringEpisode?.episode
    ? Math.max(1, media.nextAiringEpisode.episode - 1)
    : media.episodes || 12;
  const epCount = Math.min(isMovie ? 1 : releasedEps, 24);

  const episodes: EpisodeItem[] = Array.from({ length: epCount }, (_, i) => ({
    number: String(i + 1),
    title: isMovie ? title : `Episode ${i + 1}`,
    url: isMovie ? `/movies/${slug}` : `/title/${slug}?ep=${i + 1}`,
    poster,
  }));

  const related = (media.recommendations?.nodes || [])
    .map((n) => n.mediaRecommendation)
    .filter((r): r is NonNullable<typeof r> => Boolean(r && r.coverImage?.large))
    .map((r) => {
      const rTitle = r.title?.english || r.title?.romaji || "Untitled";
      const rSlug = generateSlug(rTitle) || String(r.id);
      return {
        url: `/${r.format === "MOVIE" ? "movies" : "title"}/${rSlug}`,
        title: rTitle,
        poster: r.coverImage?.extraLarge || r.coverImage?.large || null,
        genres: (r.genres || []).slice(0, 2),
        postId: r.id,
      };
    });

  return {
    title,
    url: `/${isMovie ? "movies" : "series"}/${slug}`,
    image: poster,
    poster,
    postId: media.id,
    synopsis: stripHtml(media.description) || "No synopsis available for this title.",
    genres: media.genres || [],
    year: media.seasonYear || media.startDate?.year || null,
    totalEpisodes: isMovie ? 1 : media.episodes || releasedEps,
    duration: media.duration ? `${media.duration} min` : null,
    languages: ["Japanese", "English", "Hindi"],
    status: formatStatus(media.status),
    rating: media.averageScore ? Number((media.averageScore / 20).toFixed(1)) : null,
    totalSeasons: 1,
    seasons: [{ season: 1, label: isMovie ? "Movie" : "Season 1", nonRegional: false }],
    episodes,
    related,
    smartButtons: [],
  } as AnimeDetailsResponse;
}
