import test from "node:test";
import assert from "node:assert/strict";
import { accumulateFantasyLineupPoints, getFantasyLineupPlayerPoints } from "../src/fantasy-lineup-points.ts";

import {
  getAutomaticFantasyStandingView,
} from "../src/fantasy-standings-view.ts";

const fixture = (overrides = {}) => ({
  match_date: "2026-11-14T15:30:00Z",
  matchday_number: 8,
  status: "scheduled",
  ...overrides,
});

test("the new matchday is selected exactly two hours before kickoff", () => {
  const fixtures = [fixture()];
  assert.equal(
    getAutomaticFantasyStandingView(fixtures, Date.parse("2026-11-14T13:29:59.999Z")),
    "total",
  );
  assert.equal(
    getAutomaticFantasyStandingView(fixtures, Date.parse("2026-11-14T13:30:00Z")),
    "8",
  );
});

test("scheduled, finished and voting match stays selected until closed", () => {
  const now = Date.parse("2026-11-14T17:00:00Z");
  for (const status of ["scheduled", "finished", "voting"]) {
    assert.equal(getAutomaticFantasyStandingView([fixture({ status })], now), "8");
  }
  assert.equal(getAutomaticFantasyStandingView(
    [fixture({ status: "closed" })], now,
  ), "total");
});

test("latest eligible matchday wins, future fixtures stay on total", () => {
  const now = Date.parse("2026-11-14T16:00:00Z");
  assert.equal(getAutomaticFantasyStandingView([
    fixture({ matchday_number: 7, match_date: "2026-11-08T11:00:00Z" }),
    fixture({ matchday_number: 8 }),
    fixture({ matchday_number: 9, match_date: "2026-11-21T15:30:00Z" }),
  ], now), "8");

  assert.equal(getAutomaticFantasyStandingView([
    fixture({ matchday_number: 8, status: "closed" }),
    fixture({ matchday_number: 9, match_date: "2026-11-21T15:30:00Z" }),
  ], now), "total");
});

test("fixtures without an official round do not trigger selection", () => {
  assert.equal(getAutomaticFantasyStandingView([
    fixture({ matchday_number: null }),
  ], Date.parse("2026-11-14T15:30:00Z")), "total");
});

test("earlier fantasy rounds 1-4 never affect the upcoming J8 selection", () => {
  assert.equal(getAutomaticFantasyStandingView([
    fixture({ matchday_number: 4, status: "closed", match_date: "2026-10-18T15:30:00Z" }),
    fixture({ matchday_number: 8 }),
  ], Date.parse("2026-11-14T14:00:00Z")), "8");
});

test("grouped lineup totals match individual scoring across pages", () => {
  const lineups = new Map([
    ["a", { captain_player_id: "p1" }],
    ["b", { captain_player_id: "p2" }],
    ["empty", { captain_player_id: null }],
  ]);
  const points = new Map([["p1", 7], ["p2", -3], ["p3", 4]]);
  const pages = [
    [{ lineup_id: "a", player_id: "p1" }, { lineup_id: "b", player_id: "p2" }],
    [{ lineup_id: "a", player_id: "p2" }, { lineup_id: "b", player_id: "p3" }],
    [{ lineup_id: "a", player_id: "missing" }, { lineup_id: "unknown", player_id: "p1" }],
  ];
  const totals = new Map();
  for (const page of pages) accumulateFantasyLineupPoints(totals, lineups, points, page);
  assert.equal(totals.get("a"), 11);
  assert.equal(totals.get("b"), -2);
  assert.equal(totals.get("empty") ?? 0, 0);
  assert.equal(totals.get("unknown"), undefined);
  for (const [id, lineup] of lineups) {
    const individual = pages.flat().filter(entry => entry.lineup_id === id)
      .reduce((sum, entry) => sum + getFantasyLineupPlayerPoints(
        points.get(entry.player_id) ?? 0, entry.player_id, lineup.captain_player_id,
      ), 0);
    assert.equal(totals.get(id) ?? 0, individual);
  }
});

test("captain multiplier preserves zero, negative and non-captain points", () => {
  assert.equal(getFantasyLineupPlayerPoints(0, "p", "p"), 0);
  assert.equal(getFantasyLineupPlayerPoints(-3, "p", "p"), -6);
  assert.equal(getFantasyLineupPlayerPoints(7, "p", null), 7);
  assert.equal(getFantasyLineupPlayerPoints(7, "p", "other"), 7);
});
