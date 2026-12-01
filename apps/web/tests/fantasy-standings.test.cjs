const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

// Run the real server data modules with an isolated, in-memory data source.
// This deliberately does not claim to test Next rendering or Supabase RLS.
function loadTs(path, imports = {}) {
  const filename = resolve(__dirname, path);
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filename,
  });
  const module = { exports: {} };
  const requireMock = (id) => {
    assert.ok(Object.hasOwn(imports, id), "Unexpected import: " + id);
    return imports[id];
  };
  compileFunction(outputText, ["require", "module", "exports"], { filename })(
    requireMock, module, module.exports,
  );
  return module.exports;
}

const scoring = loadTs("../../../packages/shared/src/fantasy-lineup-points.ts");
const mapLimited = loadTs("../src/lib/map-limited.ts");
const leagueId = "league-a";
const match = (id, day, status = "closed") => ({
  id, match_date: "2026-11-" + day + "T12:00:00Z",
  home_team_id: "home", away_team_id: "away", home_score: 1, away_score: 0, status,
});
const member = (user_id, display_name = user_id) => ({ user_id, profile: { display_name } });
const lineup = (id, user_id, match_id, captain_player_id, league_id = leagueId) => ({
  id, user_id, match_id, captain_player_id, league_id,
});
const selected = (lineup_id, players) => players.map((player_id, i) => ({
  id: lineup_id + "-" + String(i).padStart(2, "0"), lineup_id, player_id, player: null,
}));
const ready = (scores) => ({
  status: "ready", phase: "final",
  rows: Object.entries(scores).map(([player_id, points]) => ({
    entry: { player_id, starter: true, minutes_played: 90 },
    fantasy: { points, rounded_rating: null, rateable: true, breakdown: {} },
    rating: { final_rating: null },
  })),
});

function fixture({ members, matches, lineups, players, results, failTable }) {
  const tables = { matches, fantasy_lineups: lineups, fantasy_lineup_players: players };
  const queries = [];
  const resultReads = [];
  const supabase = {
    from(table) {
      assert.ok(Object.hasOwn(tables, table), "Unexpected table: " + table);
      let rows = [...tables[table]];
      const filters = [];
      let range;
      const query = {
        select() { return this; },
        eq(key, value) { filters.push([key, value]); rows = rows.filter(r => r[key] === value); return this; },
        in(key, values) { filters.push([key, [...values]]); rows = rows.filter(r => values.includes(r[key])); return this; },
        gte(key, value) { rows = rows.filter(r => r[key] >= value); return this; },
        or(expression) {
          assert.equal(expression, "home_team_id.eq.home,away_team_id.eq.home");
          rows = rows.filter(r => r.home_team_id === "home" || r.away_team_id === "home");
          return this;
        },
        order(key) { rows.sort((a, b) => String(a[key]).localeCompare(String(b[key]))); return this; },
        range(from, to) { range = [from, to]; return this; },
        then(onFulfilled, onRejected) {
          queries.push({ table, filters, range });
          const response = table === failTable
            ? { data: null, error: new Error("simulated database failure") }
            : { data: range ? rows.slice(range[0], range[1] + 1) : rows, error: null };
          return Promise.resolve(response).then(onFulfilled, onRejected);
        },
      };
      return query;
    },
  };
  const leagues = {
    getFantasyLeagueByIdForRender: async (id) => id === leagueId
      ? { team_id: "home", created_at: "2026-11-01T00:00:00Z" } : null,
    getFantasyLeagueMembersForRender: async (id) => id === leagueId ? members : [],
  };
  const matchResults = { getMatchResults: async (id) => { resultReads.push(id); return results[id]; } };
  const matchPoints = loadTs("../src/data/fantasy-match-points.ts", {
    "server-only": {}, "@regional-fantasy/shared": scoring, "./match-results": matchResults,
    "./fantasy-lineups": {
      getFantasyLineup: async ({ leagueId, userId, matchId }) => lineups.find(l =>
        l.league_id === leagueId && l.user_id === userId && l.match_id === matchId) ?? null,
      getFantasyLineupPlayers: async (id) => players.filter(p => p.lineup_id === id),
    },
  });
  const matchdays = loadTs("../src/data/fantasy-matchdays.ts", {
    "server-only": {}, "@regional-fantasy/shared": scoring, "@/lib/map-limited": mapLimited,
    react: { cache: fn => fn },
    "@/lib/supabase/server": { createServerSupabaseClient: async () => supabase },
    "./fantasy-leagues": leagues,
    "./teams": { getTeamsForRender: async () => [{ id: "home", name: "Local" }, { id: "away", name: "Visitante" }] },
    "./fantasy-match-points": matchPoints, "./match-results": matchResults,
  });
  const standings = loadTs("../src/data/fantasy-standings.ts", {
    "server-only": {}, "./fantasy-leagues": leagues, "./fantasy-matchdays": matchdays,
  });
  return { ...matchdays, ...standings, queries, resultReads };
}

test("grouped standings match individual final matchdays, including missing XI and ties", async () => {
  const members = [member("u1", "Ana"), member("u2", "Berta"), member("u3", "Carla"), member("u4", "Diego"), member("u5", "Elena")];
  const app = fixture({
    members,
    matches: [match("m1", "02"), match("m2", "09"), match("pending", "16", "voting"), match("too-early", "01")].map(m =>
      m.id === "too-early" ? { ...m, match_date: "2026-10-31T12:00:00Z" } : m),
    lineups: [
      lineup("l1", "u1", "m1", "a"), lineup("l2", "u1", "m2", "b"),
      lineup("l3", "u2", "m1", "c"), lineup("l4", "u3", "m2", "c"),
      lineup("l5", "u5", "m2", null), lineup("l6", "u4", "pending", "a"),
      lineup("foreign", "u4", "m2", "b", "league-b"),
    ],
    players: [
      ...selected("l1", ["a", "b"]), ...selected("l2", ["a", "b"]),
      ...selected("l3", ["a", "c"]), ...selected("l4", ["b", "c"]),
      ...selected("l5", ["a"]), ...selected("l6", ["a"]),
      ...selected("foreign", ["b"]),
    ],
    results: { m1: ready({ a: 5, b: -2, c: 3 }), m2: ready({ a: 2, b: 4, c: -1 }),
      pending: { status: "ready", phase: "provisional", rows: [] } },
  });
  const grouped = await app.getLeagueFantasyMatchdays(leagueId, members.map(m => m.user_id));
  assert.deepEqual([...app.resultReads].sort(), ["m1", "m2", "pending"]);
  for (const { user_id } of members) {
    const individual = await app.getUserFantasyMatchdays({ leagueId, userId: user_id });
    assert.deepEqual(grouped.get(user_id), individual.filter(day => day.points_status === "ready"));
  }
  const standings = await app.getFantasyLeagueStandings(leagueId);
  assert.deepEqual(standings.map(s => [s.user_id, s.total_points, s.last_match_points, s.played_matches, s.points_behind_leader, s.position_change]), [
    ["u1", 18, 10, 2, 0, 1], ["u2", 11, 0, 2, 7, -1],
    ["u3", 2, 2, 2, 16, 0], ["u5", 2, 2, 2, 16, 1], ["u4", 0, 0, 2, 18, -1],
  ]);
  assert.deepEqual(standings[0].match_points, [{ match_id: "m2", total_points: 10 }, { match_id: "m1", total_points: 8 }]);
});

test("grouped queries paginate lineups and players without losing points", async () => {
  const members = Array.from({ length: 105 }, (_, i) => member("u" + String(i).padStart(3, "0")));
  const lineups = members.map(m => lineup("l-" + m.user_id, m.user_id, "m1", "p0"));
  const ids = Array.from({ length: 11 }, (_, i) => "p" + i);
  const app = fixture({
    members, matches: [match("m1", "02")], lineups,
    players: lineups.flatMap(l => selected(l.id, ids)),
    results: { m1: ready(Object.fromEntries(ids.map((id, i) => [id, i + 1]))) },
  });
  const standings = await app.getFantasyLeagueStandings(leagueId);
  assert.equal(standings.length, 105);
  assert.ok(standings.every(s => s.total_points === 67 && s.played_matches === 1 && s.position_change === null));
  assert.equal(app.resultReads.length, 1);
  assert.equal(app.queries.filter(q => q.table === "fantasy_lineups").length, 2);
  assert.equal(app.queries.filter(q => q.table === "fantasy_lineup_players").length, 13);
  assert.ok(app.queries.filter(q => q.table === "fantasy_lineups").every(q =>
    q.filters.some(([key, value]) => key === "league_id" && value === leagueId)));
});

test("a failed grouped database query is not silently converted to zero points", async () => {
  const app = fixture({
    members: [member("u1")], matches: [match("m1", "02")],
    lineups: [lineup("l1", "u1", "m1", null)], players: selected("l1", ["a"]),
    results: { m1: ready({ a: 5 }) }, failTable: "fantasy_lineup_players",
  });
  await assert.rejects(app.getFantasyLeagueStandings(leagueId), /simulated database failure/);
});
