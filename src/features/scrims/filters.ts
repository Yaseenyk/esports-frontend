/** Board filters in the query string and the "post a scrim" form checks. Pure: shared by the hooks and the unit tests. */
import { EMPTY_FILTERS, SCRIM_WORDS, type BoardFilters } from "@/features/scrims/domain";
import { toUtcIso, type Zone } from "@/features/scrims/time";
import { checkContact, cleanText, hasLink, hasOutsideContact, hasPhoneNumber } from "@/features/lft/validators";

export const BOARD_KEYS: (keyof BoardFilters)[] = ["game", "region", "day"];
export function parseBoardFilters(search: string): BoardFilters {
  const p = new URLSearchParams(search);
  const f = { ...EMPTY_FILTERS };
  for (const k of BOARD_KEYS) f[k] = (p.get(k) ?? "").slice(0, 20);
  if (f.day && !/^\d{4}-\d{2}-\d{2}$/.test(f.day)) f.day = "";
  return f;
}
export function boardSearch(f: BoardFilters): string {
  const p = new URLSearchParams();
  for (const k of BOARD_KEYS) if (f[k]) p.set(k, f[k]);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export interface SlotForm { teamProfileId: string; game: string; day: string; time: string; zone: Zone; region: string; server: string; skillNote: string; slots: string; contact: string }
export const EMPTY_FORM: SlotForm = { teamProfileId: "", game: "", day: "", time: "", zone: "ist", region: "india", server: "", skillNote: "", slots: "1", contact: "" };

/** "?starts=<UTC ISO>&game=<game>" (the squad planner's "Post a scrim at this time" link) to India-time form fields. Unknown or bad values are dropped. */
export function prefillFromSearch(search: string): Partial<SlotForm> {
  const p = new URLSearchParams(search);
  const out: Partial<SlotForm> = {};
  const game = p.get("game") ?? "";
  if (["bgmi", "free_fire", "valorant", "cod_mobile", "cs2", "other"].includes(game)) out.game = game;
  const ms = Date.parse(p.get("starts") ?? "");
  if (Number.isFinite(ms)) {
    const d = new Date(ms + 330 * 60_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    out.day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    out.time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    out.zone = "ist";
  }
  return out;
}

/** Client-side checks mirror the server's (the server decides). Returns field -> message. */
export function validateSlotForm(f: SlotForm, now: number = Date.now()): Partial<Record<keyof SlotForm, string>> {
  const e: Partial<Record<keyof SlotForm, string>> = {};
  if (!f.teamProfileId) e.teamProfileId = "Pick your team page.";
  if (!f.game) e.game = "Choose a game.";
  const iso = toUtcIso(f.zone, f.day, f.time);
  if (!iso) e.day = "Pick a date and a time.";
  else if (Date.parse(iso) < now + 15 * 60_000) e.day = SCRIM_WORDS.starts_too_soon;
  else if (Date.parse(iso) > now + 30 * 86_400_000) e.day = SCRIM_WORDS.starts_too_late;
  const n = Number(f.slots);
  if (!Number.isInteger(n) || n < 1 || n > 24) e.slots = "1 to 24 teams.";
  if (f.contact.trim().length < 2 || f.contact.trim().length > 40) e.contact = "2 to 40 characters.";
  else if (/[^\s@]+@[^\s@]+\.[^\s@]{2,}/.test(f.contact)) e.contact = SCRIM_WORDS.contact_has_email;
  else { const c = checkContact(f.contact); if (!c.ok) e.contact = SCRIM_WORDS[`contact_${c.code}`] ?? SCRIM_WORDS.contact_bad_contact; }
  if (f.skillNote.length > 200) e.skillNote = "At most 200 characters.";
  else { const p = publicNoteProblem(f.skillNote); if (p) e.skillNote = SCRIM_WORDS[`skillNote_${p}`]; }
  const sp = publicNoteProblem(f.server);
  if (sp) e.server = SCRIM_WORDS[`server_${sp}`];
  return e;
}

/** What the server would refuse in a public note (skill note, server name), as the tail of its error code; "" when fine. */
function publicNoteProblem(v: string): "" | "has_markup" | "has_link" | "has_phone" | "contact_outside" {
  const t = cleanText(v);
  if (!t) return "";
  if (/[<>]/.test(t)) return "has_markup";
  if (hasLink(t)) return "has_link";
  if (hasPhoneNumber(t)) return "has_phone";
  if (hasOutsideContact(t)) return "contact_outside";
  return "";
}

/** The form field a server error code is about, so its message can sit next to that field. */
export function fieldOfCode(code: string | undefined): keyof SlotForm | null {
  if (!code) return null;
  if (code.startsWith("contact_")) return "contact";
  if (code.startsWith("skillNote_")) return "skillNote";
  if (code.startsWith("server_")) return "server";
  if (code.startsWith("starts_") || code === "invalid_startsAt") return "day";
  if (code === "invalid_slots") return "slots";
  if (code === "team_required" || code === "not_team_owner") return "teamProfileId";
  return null;
}

/** Form fields top to bottom, to find the first one that needs fixing. */
export const FIELD_ORDER: (keyof SlotForm)[] = ["teamProfileId", "game", "day", "server", "slots", "skillNote", "contact"];
/** One line by the Post button: the per-field messages sit higher up, often off the screen (two captains pressed Post ten times each without seeing why). */
export function fixSummary(e: Partial<Record<keyof SlotForm, string>>): string {
  const names: Record<string, string> = { teamProfileId: "your team", game: "the game", day: "the date and time", server: "the server", slots: "teams needed", skillNote: "the skill note", contact: "your contact" };
  const bad = FIELD_ORDER.filter((k) => e[k]);
  return bad.length ? `Not posted yet. Check ${bad.map((k) => names[k]).join(", ")}.` : "";
}

