import "server-only";
import { mapLimited } from "@/lib/map-limited";
import { cache } from "react";

import {
  createServerSupabaseClient,
} from "@/lib/supabase/server";

import {
  getFantasyLeagueByIdForRender,
} from "./fantasy-leagues";

import {
  getTeamsForRender,
} from "./teams";

import {
  getFantasyMatchPoints,
} from "./fantasy-match-points";

import {
  getMatchResults,
} from "./match-results";

export type FantasyMatchday = {
  match_id: string;
  match_date: string;

  home_team_id: string;
  home_team_name: string;

  away_team_id: string;
  away_team_name: string;

  home_score:
    number | null;

  away_score:
    number | null;

  status: string;

  /*
   * ready:
   * la jornada ya tiene puntuación definitiva.
   *
   * not_ready:
   * el partido todavía no tiene resultados
   * Fantasy definitivos.
   */
  points_status:
    | "ready"
    | "not_ready";

  /*
   * submitted:
   * el usuario tenía XI para esa jornada.
   *
   * missing:
   * no presentó XI.
   *
   * Si el partido ya está cerrado,
   * missing = 0 puntos.
   */
  lineup_status:
    | "submitted"
    | "missing";

  total_points:
    number | null;
};

async function loadUserFantasyMatchdays(
  input: {
    leagueId: string;
    userId: string;
  },
): Promise<FantasyMatchday[]> {
  const context = await getMatchdayContext(input.leagueId);
  if (!context) return [];
  const { matches, teamNames } = context;

  const matchdays =
    await mapLimited(matches, 3,
        async (
          match,
        ): Promise<FantasyMatchday> => {
          const fantasyPoints =
            await getFantasyMatchPoints({
              leagueId:
                input.leagueId,

              userId:
                input.userId,

              matchId:
                match.id,
            });

          /*
           * CASO 1:
           * existe XI y los puntos ya son
           * definitivos.
           */
          if (
            fantasyPoints.status ===
            "ready"
          ) {
            return {
              match_id:
                match.id,

              match_date:
                match.match_date,

              home_team_id:
                match.home_team_id,

              home_team_name:
                teamNames.get(
                  match.home_team_id,
                ) ??
                "Equipo local",

              away_team_id:
                match.away_team_id,

              away_team_name:
                teamNames.get(
                  match.away_team_id,
                ) ??
                "Equipo visitante",

              home_score:
                match.home_score,

              away_score:
                match.away_score,

              status:
                match.status,

              points_status:
                "ready",

              lineup_status:
                "submitted",

              total_points:
                fantasyPoints.total_points,
            };
          }

          /*
           * CASO 2:
           * había XI, pero el partido todavía
           * no tiene resultados definitivos.
           */
          if (
            fantasyPoints.status ===
            "not_ready"
          ) {
            return {
              match_id:
                match.id,

              match_date:
                match.match_date,

              home_team_id:
                match.home_team_id,

              home_team_name:
                teamNames.get(
                  match.home_team_id,
                ) ??
                "Equipo local",

              away_team_id:
                match.away_team_id,

              away_team_name:
                teamNames.get(
                  match.away_team_id,
                ) ??
                "Equipo visitante",

              home_score:
                match.home_score,

              away_score:
                match.away_score,

              status:
                match.status,

              points_status:
                "not_ready",

              lineup_status:
                "submitted",

              total_points:
                null,
            };
          }

          /*
           * CASO 3:
           * NO existe XI.
           *
           * Comprobamos si el partido ya tiene
           * resultados finales.
           *
           * Si ya es final:
           * jornada válida = 0 puntos.
           *
           * Si todavía no es final:
           * sigue pendiente.
           */
          const results =
            await getMatchResults(
              match.id,
            );

          const final =
            results.status ===
              "ready" &&
            results.phase ===
              "final";

          return {
            match_id:
              match.id,

            match_date:
              match.match_date,

            home_team_id:
              match.home_team_id,

            home_team_name:
              teamNames.get(
                match.home_team_id,
              ) ??
              "Equipo local",

            away_team_id:
              match.away_team_id,

            away_team_name:
              teamNames.get(
                match.away_team_id,
              ) ??
              "Equipo visitante",

            home_score:
              match.home_score,

            away_score:
              match.away_score,

            status:
              match.status,

            points_status:
              final
                ? "ready"
                : "not_ready",

            lineup_status:
              "missing",

            total_points:
              final
                ? 0
                : null,
          };
        },
    );

  /*
   * Jornada más reciente primero.
   */
  matchdays.sort(
    (
      a,
      b,
    ) =>
      new Date(
        b.match_date,
      ).getTime() -
      new Date(
        a.match_date,
      ).getTime(),
  );

  return matchdays;
}

const cachedMatchdays = cache((leagueId: string, userId: string) => loadUserFantasyMatchdays({ leagueId, userId }));
export function getUserFantasyMatchdays(input: { leagueId: string; userId: string }) {
  return cachedMatchdays(input.leagueId, input.userId);
}

const getMatchdayContext = cache(async (leagueId: string) => {
  const league =
    await getFantasyLeagueByIdForRender(
      leagueId,
    );

  if (!league) {
    return null;
  }

  const supabase =
    await createServerSupabaseClient();

  /*
   * Una jornada Fantasy corresponde a
   * cualquier partido en el que participe
   * el equipo asociado a la liga.
   *
   * IMPORTANTE:
   * ya no partimos de fantasy_lineups.
   *
   * De esta forma también aparecen las
   * jornadas en las que el usuario NO
   * presentó un XI.
   */
  const {
    data: matches,
    error: matchesError,
  } =
    await supabase
      .from("matches")
      .select(
        `
          id,
          match_date,
          home_team_id,
          away_team_id,
          home_score,
          away_score,
          status
        `,
      )
      .or(
        `home_team_id.eq.${league.team_id},away_team_id.eq.${league.team_id}`,
      )
      .gte(
        "match_date",
        league.created_at,
      );

  if (matchesError) {
    throw matchesError;
  }

  if (
    matches.length ===
    0
  ) {
    return null;
  }

  const teams =
    await getTeamsForRender();

  const teamNames =
    new Map(
      teams.map(
        (team) => [
          team.id,
          team.name,
        ],
      ),
    );


  return { matches, teamNames };
});


// Read standings in batches under the same authenticated session and RLS.
export async function getLeagueFantasyMatchdays(
  leagueId: string,
  userIds: readonly string[],
): Promise<Map<string, FantasyMatchday[]>> {
  const histories = new Map<string, FantasyMatchday[]>(userIds.map((id) => [id, []]));
  if (!userIds.length) return histories;
  const context = await getMatchdayContext(leagueId);
  if (!context) return histories;
  const { matches, teamNames } = context;
  const supabase = await createServerSupabaseClient();
  const members = new Set(userIds);

  // Results are shared across participants, never calculated per league member.
  const finalDays = (await mapLimited(matches, 3, async (match) => ({
    match,
    results: await getMatchResults(match.id),
  }))).filter(({ results }) => results.status === "ready" && results.phase === "final");

  for (const { match, results } of finalDays) {
    if (results.status !== "ready") continue;
    const pointsByPlayer = new Map(results.rows.map((row) => [row.entry.player_id, row.fantasy?.points ?? 0]));
    const lineups = new Map<string, { id: string; captain_player_id: string | null }>();
    const totals = new Map<string, number>();
    const pageSize = 100;
    // Keep requests bounded and explicitly paginate to avoid PostgREST row limits.
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.from("fantasy_lineups")
        .select("id, user_id, captain_player_id")
        .eq("league_id", leagueId)
        .eq("match_id", match.id)
        .order("id")
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      for (const lineup of data) {
        if (members.has(lineup.user_id)) lineups.set(lineup.user_id, lineup);
      }
      if (data.length < pageSize) break;
    }
    const lineupById = new Map(Array.from(lineups.values(), (lineup) => [lineup.id, lineup]));
    const ids = Array.from(lineupById.keys());
    for (let start = 0; start < ids.length; start += 50) {
      const batch = ids.slice(start, start + 50);
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase.from("fantasy_lineup_players")
          .select("lineup_id, player_id")
          .in("lineup_id", batch)
          .order("id")
          .range(offset, offset + pageSize - 1);
        if (error) throw error;
        for (const entry of data) {
          const lineup = lineupById.get(entry.lineup_id);
          if (!lineup) continue;
          const points = (pointsByPlayer.get(entry.player_id) ?? 0) *
            (lineup.captain_player_id === entry.player_id ? 2 : 1);
          totals.set(lineup.id, (totals.get(lineup.id) ?? 0) + points);
        }
        if (data.length < pageSize) break;
      }
    }
    for (const [userId, history] of histories) {
      const lineup = lineups.get(userId);
      history.push({
        match_id: match.id,
        match_date: match.match_date,
        home_team_id: match.home_team_id,
        home_team_name: teamNames.get(match.home_team_id) ?? "Equipo local",
        away_team_id: match.away_team_id,
        away_team_name: teamNames.get(match.away_team_id) ?? "Equipo visitante",
        home_score: match.home_score,
        away_score: match.away_score,
        status: match.status,
        points_status: "ready",
        lineup_status: lineup ? "submitted" : "missing",
        total_points: lineup ? totals.get(lineup.id) ?? 0 : 0,
      });
    }
  }
  for (const history of histories.values()) {
    history.sort((a, b) => new Date(b.match_date).getTime() - new Date(a.match_date).getTime());
  }
  return histories;
}
