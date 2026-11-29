import "server-only";
import { mapLimited } from "@/lib/map-limited";

import { getMatchResults } from "./match-results";
import type { MatchRow } from "./matches";

export type PlayerRecentForm = {
  average: number | null;
  total: number | null;
  points: (number | null)[];
};

export async function getLineupPlayerForm(
  matches: MatchRow[],
  teamId: string,
  playerIds: string[],
): Promise<Record<string, PlayerRecentForm>> {
  const playedMatches = matches
    .filter(
      (match) =>
        match.status === "closed" &&
        (match.home_team_id === teamId ||
          match.away_team_id === teamId),
    )
    .sort(
      (a, b) =>
        new Date(a.match_date).getTime() -
        new Date(b.match_date).getTime(),
    );

  const histories = new Map(
    playerIds.map((id) => [
      id,
      [] as (number | null)[],
    ]),
  );

  // La puntuación es global para jugador/partido,
  // independientemente de la liga Fantasy.
  const results = await mapLimited(playedMatches, 3, match => getMatchResults(match.id));

  for (const result of results) {
    const pointsByPlayer = new Map<string, number>();

    if (result.status === "ready" && result.phase === "final") {
      for (const row of result.rows) {
        if (row.fantasy) {
          pointsByPlayer.set(row.entry.player_id, row.fantasy.points);
        }
      }
    }

    for (const [playerId, points] of histories) {
      points.push(pointsByPlayer.get(playerId) ?? null);
    }
  }

  return Object.fromEntries(
    [...histories].map(([playerId, points]) => {
      const allRated = points.filter((value): value is number => value !== null);
      const recentPoints = points.slice(-5);
      const rated = recentPoints.filter(
        (value): value is number => value !== null,
      );

      return [
        playerId,
        {
          points: recentPoints,
          total: allRated.length ? allRated.reduce((sum, value) => sum + value, 0) : null,
          average:
            rated.length > 0
              ? rated.reduce((sum, value) => sum + value, 0) /
                rated.length
              : null,
        },
      ];
    }),
  );
}
