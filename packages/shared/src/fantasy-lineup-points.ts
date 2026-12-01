/** Apply the existing captain multiplier to global player/match points. */
export function getFantasyLineupPlayerPoints(
  basePoints: number,
  playerId: string,
  captainId: string | null,
): number {
  return basePoints * (playerId === captainId ? 2 : 1);
}

/** Accumulate a page of selected players into the totals for known lineups. */
export function accumulateFantasyLineupPoints(
  totals: Map<string, number>,
  lineups: ReadonlyMap<string, { captain_player_id: string | null }>,
  pointsByPlayer: ReadonlyMap<string, number>,
  entries: readonly { lineup_id: string; player_id: string }[],
): void {
  for (const entry of entries) {
    const lineup = lineups.get(entry.lineup_id);
    if (!lineup) continue;
    const points = getFantasyLineupPlayerPoints(
      pointsByPlayer.get(entry.player_id) ?? 0,
      entry.player_id,
      lineup.captain_player_id,
    );
    totals.set(entry.lineup_id, (totals.get(entry.lineup_id) ?? 0) + points);
  }
}
