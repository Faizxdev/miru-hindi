"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { createTitleUrl } from "@/lib/utils";

type AnimeCardProps = {
  url: string;
  title: string | null;
  image?: string | null;
  postId?: number;
  genres?: string[];
  rating?: number;
  year?: number;
  episodeCount?: number;
  isNew?: boolean;
  isPopular?: boolean;
  season?: string;
  episodeRange?: string;
};

export default function NewAnimeCard({
  url,
  title,
  image,
  postId,
  genres,
  rating,
  year,
  episodeCount,
  isNew = false,
  isPopular = false,
  season,
  episodeRange,
}: AnimeCardProps) {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);

  // Prefer the slug already present in url so titles with "(Hindi Dubbed)" don't break lookup
  const extractedSlug = (() => {
    try {
      const path = url.startsWith("http") ? new URL(url).pathname : url;
      const parts = path.split("/").filter(Boolean);
      return parts.length > 0 ? parts[parts.length - 1] : "";
    } catch {
      return "";
    }
  })();
  const isMovie = /\/movies\//i.test(url);
  const titleUrl = extractedSlug
    ? (isMovie ? `/movies/${extractedSlug}` : `/title/${extractedSlug}`)
    : (title ? createTitleUrl(title, postId) : url);

  const showSkeleton = Boolean(image) && !imageLoaded && !imageError;

  return (
    <div className="group relative cursor-pointer font-sans animate-in fade-in duration-300">
      <Link href={titleUrl} prefetch={false} className="block">
        {/* Thumbnail Stack */}
        <div className="relative aspect-[2/3] overflow-hidden rounded-md bg-bg-surface border border-border-subtle transition-colors group-hover:border-border-medium">
          {/* Skeleton Shimmer Underlay - Hidden once image loads or errors */}
          {showSkeleton && (
            <div className="absolute inset-0 bg-bg-elevated skeleton-shimmer transition-opacity duration-500">
              <div className="absolute inset-0 bg-gradient-to-t from-bg-base/80 via-transparent to-transparent" />
            </div>
          )}

          {image && !imageError ? (
            <Image
              src={image}
              alt={title || "Anime"}
              fill
              className={`object-cover transition-all duration-500 ease-out group-hover:opacity-85 ${
                imageLoaded ? "opacity-100 scale-100" : "opacity-0 scale-95"
              }`}
              onLoad={() => setImageLoaded(true)}
              onError={() => setImageError(true)}
              unoptimized
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-gradient-to-b from-bg-elevated to-bg-surface">
              <span className="text-[11px] font-semibold text-content-secondary line-clamp-3">
                {title || "Anime"}
              </span>
            </div>
          )}

          {/* Hover Overlay */}
          <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center">
            <div className="w-10 h-10 flex items-center justify-center rounded-full bg-white/10 backdrop-blur-sm border border-white/20">
              <svg className="w-5 h-5 text-white ml-0.5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            </div>
          </div>

          {/* Minimal Badges - Top Left */}
          <div className="absolute top-2 left-2 flex flex-col gap-1 items-start">
            {isNew && (
              <span className="px-1.5 py-0.5 bg-accent text-white text-[9px] font-black rounded-sm uppercase tracking-wider block shadow-sm shadow-black/40">
                New
              </span>
            )}
            {season && (
              <span className="px-1.5 py-0.5 bg-black/80 backdrop-blur-sm text-white text-[9px] font-bold rounded-sm uppercase tracking-wider block border border-white/10">
                {season}
              </span>
            )}
          </div>

          {/* Audio Badge - Top Right */}
          {title && /hindi|dub|dual/i.test(title) && (
            <div className="absolute top-2 right-2">
              <span className="px-1.5 py-0.5 bg-accent text-white text-[9px] font-black rounded-sm uppercase tracking-wider block shadow-sm shadow-black/60">
                HINDI
              </span>
            </div>
          )}

          {/* Minimal Badges - Bottom Left */}
          {episodeRange && (
            <div className="absolute bottom-2 left-2">
              <span className="px-1.5 py-0.5 bg-black/85 backdrop-blur-sm text-white/90 text-[9px] font-medium rounded-sm uppercase tracking-wider block border border-white/10">
                {episodeRange}
              </span>
            </div>
          )}
        </div>

        {/* Content Info */}
        <div className="mt-3 space-y-1">
          <h3 className="text-[13px] font-medium text-content-primary leading-tight line-clamp-2 transition-colors group-hover:text-accent">
            {title || "Untitled"}
          </h3>
          
          <div className="flex items-center text-[11px] text-content-tertiary">
            <span>{year || "2024"}</span>
            <span className="mx-1.5 text-[8px] opacity-50">•</span>
            <span className="truncate">
              {genres && genres.length > 0 ? genres[0] : "Anime"}
            </span>
          </div>
        </div>
      </Link>
    </div>
  );
}
