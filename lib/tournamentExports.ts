import * as XLSX from "xlsx";

export type TournamentExportFormat = "swiss" | "team-tiebreaks" | "round-robin";

export type TournamentExportPlayer = {
  full_name?: string | null;
  first_names?: string | null;
  surname?: string | null;
  chess_sa_id?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  rating?: number | string | null;
  club?: string | null;
  province?: string | null;
  section_name?: string | null;
};

export type TournamentTextExportFile = {
  fileName: string;
  content: string;
};

export const tournamentExportFormats: {
  value: TournamentExportFormat;
  label: string;
  description: string;
  filePart: string;
}[] = [
  {
    value: "swiss",
    label: "Swiss system",
    description: "Standard Swiss-Manager player import.",
    filePart: "swiss-system",
  },
  {
    value: "team-tiebreaks",
    label: "Swiss + team tie-breaks",
    description: "Adds team/group columns from club, province and section.",
    filePart: "swiss-team-tiebreaks",
  },
  {
    value: "round-robin",
    label: "Round robin",
    description: "Clean seeded list for round-robin sections.",
    filePart: "round-robin",
  },
];

// Clean only export values. Do not rewrite stored identity or infer name order.
export function cleanExportName(value: string | null | undefined) {
  return String(value ?? "").replace(/[,\uFF0C]/g, " ").replace(/\s+/g, " ").trim();
}

export function exportFullName(player: TournamentExportPlayer) {
  const firstNames = cleanExportName(player.first_names);
  const surname = cleanExportName(player.surname);
  return firstNames && surname ? `${firstNames} ${surname}` : cleanExportName(player.full_name);
}

export function exportNameIssue(players: TournamentExportPlayer[]) {
  const missing = players.filter(player => !cleanExportName(player.first_names) || !cleanExportName(player.surname));
  return missing.length ? `Confirm first names and surname in Player Centre before exporting: ${missing.slice(0, 5).map(p => p.full_name || "Unnamed player").join("; ")}${missing.length > 5 ? ` and ${missing.length - 5} more` : ""}. Names will not be guessed from word order.` : null;
}

function splitName(player: TournamentExportPlayer) {
  const issue = exportNameIssue([player]);
  if (issue) throw new Error(issue);
  return { firstName: cleanExportName(player.first_names), surname: cleanExportName(player.surname) };
}

function normalizeSex(gender: string | null | undefined) {
  const value = String(gender ?? "").toLowerCase();

  if (value === "m" || value === "male") return "m";
  if (value === "f" || value === "female") return "f";

  return "";
}

function cleanTeamValue(value: string | null | undefined) {
  return String(value ?? "").trim();
}

// A multi-province field is a representative/national event: schools remain in
// the Club column, while team tie-breaks must group players by their province.
// A single-province event continues to use the school or club as its team.
function usesProvinceTeams(players: TournamentExportPlayer[]) {
  return new Set(
    players.map((player) => cleanTeamValue(player.province).toLocaleLowerCase("en-ZA")).filter(Boolean)
  ).size > 1;
}

function teamName(player: TournamentExportPlayer, useProvinceTeams: boolean) {
  const club = cleanTeamValue(player.club);
  const province = cleanTeamValue(player.province);
  return useProvinceTeams
    ? province || club || player.section_name || ""
    : club || province || player.section_name || "";
}

function buildSwissRows(players: TournamentExportPlayer[], includeTeamTieBreaks: boolean) {
  const useProvinceTeams = usesProvinceTeams(players);
  const headers = [
    "No",
    "First Name",
    "Surname",
    "Title",
    "ID no",
    "Rating nat",
    "Rating int",
    "Birth",
    " Fed",
    "Sex",
    "Type",
    "Gr",
    "Clubno",
    "Club",
    ...(includeTeamTieBreaks ? ["Team", "Team group"] : []),
    "FIDE-No",
    "surname",
    "first name",
    "atitle",
  ];

  const rows = players.map((player, index) => {
    const { firstName, surname } = splitName(player);
    const baseRow = [
      index + 1,
      firstName,
      surname,
      "",
      player.chess_sa_id ?? "",
      player.rating ?? "",
      "",
      player.date_of_birth ?? "",
      "RSA",
      normalizeSex(player.gender),
      "",
      player.section_name ?? "",
      "",
      teamName(player, useProvinceTeams),
    ];

    return [
      ...baseRow,
      ...(includeTeamTieBreaks
        ? [teamName(player, useProvinceTeams), player.section_name || player.province || ""]
        : []),
      "",
      surname,
      firstName,
      "",
    ];
  });

  return [headers, ...rows];
}

function sortRoundRobinPlayers(players: TournamentExportPlayer[]) {
  return [...players].sort((a, b) => {
    const ratingDifference = Number(b.rating ?? 0) - Number(a.rating ?? 0);
    if (ratingDifference !== 0) return ratingDifference;
    return String(a.full_name ?? "").localeCompare(String(b.full_name ?? ""));
  });
}

function buildRoundRobinRows(players: TournamentExportPlayer[]) {
  const sortedPlayers = sortRoundRobinPlayers(players);
  const headers = [
    "No",
    "Name",
    "Chess SA ID",
    "Rating",
    "Federation",
    "Club",
    "Section",
    "Birth",
    "Sex",
  ];

  const rows = sortedPlayers.map((player, index) => [
    index + 1,
    exportFullName(player),
    player.chess_sa_id ?? "",
    player.rating ?? "",
    "RSA",
    player.club ?? "",
    player.section_name ?? "",
    player.date_of_birth ?? "",
    normalizeSex(player.gender),
  ]);

  return [headers, ...rows];
}

function cleanTextCell(value: string | number | null | undefined) {
  return String(value ?? "")
    .replaceAll(";", ",")
    .replace(/[\r\n\t]+/g, " ")
    .trim();
}

function formatSwissDate(value: string | null | undefined) {
  if (!value) return "";
  return cleanTextCell(value).replaceAll("-", "/");
}

function toSemicolonText(rows: (string | number | null | undefined)[][]) {
  return rows.map((row) => row.map(cleanTextCell).join(";")).join("\r\n");
}

function teamKey(player: TournamentExportPlayer, useProvinceTeams: boolean) {
  return cleanTextCell(teamName(player, useProvinceTeams) || "No team");
}

export function buildSwissTeamTieBreakTextFiles(
  players: TournamentExportPlayer[],
  baseFileName: string
): TournamentTextExportFile[] {
  const useProvinceTeams = usesProvinceTeams(players);
  const teamNames = Array.from(new Set(players.map((player) => teamKey(player, useProvinceTeams)))).sort((a, b) =>
    a.localeCompare(b)
  );
  const teamNumbers = new Map(teamNames.map((name, index) => [name, index + 1]));
  const boardCounters = new Map<string, number>();
  const playerHeaders = [
    "No",
    "Name",
    "Title",
    "ID no",
    "Rating nat",
    "Rating int",
    "Birth",
    " Fed",
    "Sex",
    "Type",
    "Gr",
    "Clubno",
    "Club",
    "FIDE-No",
    "Source",
    "pts",
    "tb1",
    "tb2",
    "tb3",
    "tb4",
    "tb5",
    "tb6",
    "rank",
    "surname",
    "first name",
    "atitle",
    "Board",
    "Mno",
  ];

  const playerRows = players.map((player, index) => {
    const team = teamKey(player, useProvinceTeams);
    const board = (boardCounters.get(team) ?? 0) + 1;
    boardCounters.set(team, board);
    const { firstName, surname } = splitName(player);

    return [
      index + 1,
      exportFullName(player),
      "",
      player.chess_sa_id ?? "",
      player.rating ?? "",
      0,
      formatSwissDate(player.date_of_birth),
      "RSA",
      normalizeSex(player.gender),
      "",
      player.section_name ?? "",
      0,
      player.club ?? "",
      0,
      "RSA",
      0,
      0,
      "",
      "",
      "",
      "",
      "",
      index + 1,
      surname,
      firstName,
      "",
      board,
      teamNumbers.get(team) ?? 0,
    ];
  });

  const teamRows = teamNames.map((team, index) => [
    index + 1,
    team,
    team,
    0,
    "",
    "",
    "",
    "",
  ]);

  const teamHeaders = ["No", "Name", "Shortcut", "Cno", "Captain", "FED", "Group", "Info"];

  return [
    {
      fileName: `${baseFileName}-PLAYER-DATA.txt`,
      content: toSemicolonText([playerHeaders, ...playerRows]),
    },
    {
      fileName: `${baseFileName}-TEAM-DATA.txt`,
      content: toSemicolonText([teamHeaders, ...teamRows]),
    },
  ];
}

export function buildTournamentWorkbook(
  players: TournamentExportPlayer[],
  format: TournamentExportFormat,
  sheetName = "Exp"
) {
  const rows =
    format === "round-robin"
      ? buildRoundRobinRows(players)
      : buildSwissRows(players, format === "team-tiebreaks");
  const worksheet = XLSX.utils.aoa_to_sheet(rows);

  worksheet["!cols"] = rows[0].map((header) => ({
    wch: Math.max(10, String(header).length + 4),
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));

  return workbook;
}

export function tournamentExportFilePart(format: TournamentExportFormat) {
  return (
    tournamentExportFormats.find((option) => option.value === format)?.filePart ??
    "entries"
  );
}
