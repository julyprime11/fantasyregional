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
