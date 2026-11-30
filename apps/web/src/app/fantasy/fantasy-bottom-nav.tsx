"use client";

import Link, { useLinkStatus } from "next/link";
import { useEffect, useRef } from "react";

function PendingIndicator() {
  const { pending } = useLinkStatus();
  return pending ? <span role="status" aria-label="Cargando pantalla" className="absolute bottom-1 h-0.5 w-6 animate-pulse rounded-full bg-[#0f3d2e]" /> : null;
}

import {
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";

type Props = {
  defaultLeagueId:
    | string
    | null;

  showVoting?: boolean;
};

export default function FantasyBottomNav({
  defaultLeagueId,
  showVoting = false,
}: Props) {
  const router = useRouter();
  const warmed = useRef(new Map<string, number>());
  const pathname =
    usePathname();

  const searchParams =
    useSearchParams();

  const queryLeagueId =
    searchParams.get(
      "league",
    );

  /*
   * Si estamos dentro de una ruta de una liga,
   * obtenemos también el ID directamente
   * desde el pathname.
   *
   * Ejemplo:
   * /fantasy/leagues/UUID/lineup
   */
  const leaguePathMatch =
    pathname.match(
      /^\/fantasy\/leagues\/([^/]+)/,
    );

  const pathLeagueId =
    leaguePathMatch?.[1]
      ? decodeURIComponent(
          leaguePathMatch[1],
        )
      : null;

  const activeLeagueId =
    queryLeagueId ??
    pathLeagueId ??
    defaultLeagueId;

  const homeHref =
    activeLeagueId
      ? `/fantasy?league=${encodeURIComponent(
          activeLeagueId,
        )}`
      : "/fantasy";

  const lineupHref =
    activeLeagueId
      ? `/fantasy/leagues/${encodeURIComponent(
          activeLeagueId,
        )}/lineup`
      : "/fantasy/leagues";

  const pointsHref =
    activeLeagueId
      ? `/fantasy/leagues/${encodeURIComponent(
          activeLeagueId,
        )}/points`
      : "/fantasy/leagues";

  // Warm only the lightweight league list and one likely next screen.
  // Avoid parallel full prefetches of expensive historical standings.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !activeLeagueId) return;
    const connection = (navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }).connection;
    if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? "")) return;
    const target = pathname === "/fantasy" ? lineupHref : homeHref;
    const timer = window.setTimeout(() => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - (warmed.current.get(target) ?? 0) < 30_000) return;
      warmed.current.set(target, now);
      router.prefetch(target);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [activeLeagueId, pathname, lineupHref, homeHref, router]);

  const items = [
    {
      href:
        homeHref,

      label:
        "Inicio",

      icon:
        "⌂",

      active:
        pathname ===
        "/fantasy",
    },

    {
      href:
        "/fantasy/leagues",

      label:
        "Ligas",

      icon:
        "🏆",

      active:
        pathname ===
          "/fantasy/leagues" ||
        pathname ===
          "/fantasy/leagues/create" ||
        pathname ===
          "/fantasy/leagues/join",
    },

    {
      href:
        lineupHref,

      label:
        "Mi XI",

      icon:
        "⚽",

      active:
        pathname.endsWith(
          "/lineup",
        ),
    },

    {
      href:
        pointsHref,

      label:
        "Puntos",

      icon:
        "★",

      active:
        pathname.endsWith(
          "/points",
        ) ||
        pathname.includes(
          "/matches/",
        ),
    },

    ...(showVoting
      ? [
          {
            href:
              "/matches",

            label:
              "Votar",

            icon:
              "✓",

            active:
              pathname ===
                "/matches" ||
              pathname.startsWith(
                "/matches/",
              ),
          },
        ]
      : []),
  ];

  return (
    <nav aria-label="Navegación Fantasy"
      className="fixed bottom-0 left-1/2 z-50 w-full max-w-xl -translate-x-1/2 border-t border-zinc-200 bg-white/95 px-2 pb-[max(10px,env(safe-area-inset-bottom))] pt-2 backdrop-blur">
      <div
        className={
          showVoting
            ? "grid grid-cols-5"
            : "grid grid-cols-4"
        }
      >
        {items.map(
          (item) => (
            <Link
              key={
                item.label
              }
              href={
                item.href
              }
              prefetch={item.label === "Ligas" ? true : null}
              onPointerEnter={(event) => {
                if (event.pointerType !== "mouse" || item.active || item.label === "Votar") return;
                const now = Date.now();
                if (now - (warmed.current.get(item.href) ?? 0) < 30_000) return;
                warmed.current.set(item.href, now);
                router.prefetch(item.href);
              }}
              aria-current={item.active ? "page" : undefined}
              className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-[#0f3d2e] ${
                item.active
                  ? "bg-[#e8f2ed] text-[#0f3d2e]"
                  : "text-zinc-500 hover:bg-zinc-50"
              }`}
            >
              <span aria-hidden="true" className="text-lg leading-6">
                {
                  item.icon
                }
              </span>

              <span className="text-[9px] font-black">
                {
                  item.label
                }
              </span>
              <PendingIndicator />
            </Link>
          ),
        )}
      </div>
    </nav>
  );
}