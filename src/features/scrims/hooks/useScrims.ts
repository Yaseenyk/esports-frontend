"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/cloud/useSession";
import { explainFailure, type V3Failure, type V3Result } from "@/features/shared/failure";
import { useResource } from "@/features/shared/hooks/useResource";
import { EMPTY_FILTERS, SCRIM_WORDS, type BoardFilters, type Slot } from "@/features/scrims/domain";
import {
  blockPoster, blockRequester, cancelSlot, createMyTeam, createSlot, fetchBlocks, fetchBoard, fetchIncoming, fetchMySlots, fetchMyTeams, fetchSent, reportSlot, requestSlot, respondTo, unblock, withdrawRequest,
} from "@/features/scrims/services/scrims.api";
import { toUtcIso, todayIst, type Zone } from "@/features/scrims/time";
import { BOARD_KEYS as KEYS, EMPTY_FORM, FIELD_ORDER, boardSearch, fieldOfCode, fixSummary, parseBoardFilters, prefillFromSearch, validateSlotForm, type SlotForm } from "@/features/scrims/filters";

export { boardSearch, parseBoardFilters, validateSlotForm };

/** The scrim codes in plain words, then the shared wording. */
export const scrimError = (f: V3Failure): string => (f.code && SCRIM_WORDS[f.code]) || explainFailure(f);

export type BoardPhase = "loading" | "ready" | "unavailable" | "error";

/** The board: filters in the query string, IST shown by default, signed-in captains get blocks applied and their own slots marked. */
export function useScrimBoard() {
  const session = useSession();
  const signedIn = !!session;
  const [filters, setFiltersState] = useState<BoardFilters>(EMPTY_FILTERS);
  const [zone, setZone] = useState<Zone>("ist");
  const [items, setItems] = useState<Slot[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [phase, setPhase] = useState<BoardPhase>("loading");
  const [skeleton, setSkeleton] = useState(false);
  const [failure, setFailure] = useState<V3Failure | null>(null);
  const [more, setMore] = useState(false);
  const [started, setStarted] = useState(false);
  const run = useRef(0);
  useEffect(() => { setFiltersState(parseBoardFilters(window.location.search)); setStarted(true); }, []);

  const load = useCallback(async (f: BoardFilters) => {
    const id = ++run.current;
    setPhase("loading"); setSkeleton(false);
    const timer = setTimeout(() => id === run.current && setSkeleton(true), 180);
    const r = await fetchBoard(f, signedIn);
    clearTimeout(timer);
    if (id !== run.current) return;
    if (r.ok) { setItems(r.data.items); setCursor(r.data.nextCursor); setPhase("ready"); setFailure(null); }
    else if (r.failure.kind === "unavailable") setPhase("unavailable");
    else { setFailure(r.failure); setPhase("error"); }
  }, [signedIn]);
  useEffect(() => { if (started) void load(filters); }, [started, filters, load]);

  const setFilters = useCallback((next: BoardFilters) => {
    setFiltersState(next);
    window.history.replaceState(null, "", `${window.location.pathname}${boardSearch(next)}`);
  }, []);
  const loadMore = useCallback(async () => {
    if (!cursor || more) return;
    setMore(true);
    const r = await fetchBoard(filters, signedIn, cursor);
    setMore(false);
    if (r.ok) { setItems((cur) => [...cur, ...r.data.items.filter((n) => !cur.some((c) => c.id === n.id))]); setCursor(r.data.nextCursor); }
    else setFailure(r.failure);
  }, [cursor, more, filters, signedIn]);
  const filtered = KEYS.some((k) => filters[k] !== "");
  return { signedIn, filters, setFilters, clear: () => setFilters(EMPTY_FILTERS), filtered, zone, setZone, items, phase, skeleton, failure, hasMore: cursor !== null, loadMore, loadingMore: more, retry: () => load(filters), today: todayIst() };
}

/** The caller's team pages, loaded once when signed in. */
export function useMyTeams(enabled: boolean) {
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void fetchMyTeams().then((r) => { if (live && r.ok) setTeams(r.data); });
    return () => { live = false; };
  }, [enabled]);
  return teams;
}

export function useNewScrim() {
  const session = useSession();
  const loaded = useMyTeams(!!session);
  // a team page made right here, before the list reloads (2 Dec 2026: posting was blocked for captains without one)
  const [made, setMade] = useState<{ id: string; name: string }[]>([]);
  const teams = [...made, ...loaded.filter((t) => !made.some((m) => m.id === t.id))];
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamError, setTeamError] = useState("");
  const [form, setForm] = useState<SlotForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof SlotForm, string>>>({});
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState("");
  const [createdId, setCreatedId] = useState<string | null>(null);
  const set = <K extends keyof SlotForm>(k: K, v: SlotForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  useEffect(() => { const pre = prefillFromSearch(window.location.search); if (Object.keys(pre).length) setForm((f) => ({ ...f, ...pre })); }, []);
  /** Move to the first field that needs fixing: its message is often above the visible part of the page. */
  const goTo = (e: Partial<Record<keyof SlotForm, string>>) => {
    const first = FIELD_ORDER.find((k) => e[k]);
    if (!first) return;
    const ids: Record<string, string[]> = { teamProfileId: ["ns-team", "ns-new-team"], game: ["ns-game"], day: ["ns-day"], server: ["ns-server"], slots: ["ns-slots"], skillNote: ["ns-note"], contact: ["ns-contact"] };
    const el = (ids[first] ?? []).map((id) => document.getElementById(id)).find(Boolean);
    if (el) { el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); }
  };
  /** typedTeam: a team name typed in the "Your team name" box but not yet made. Posting makes the team page first, so it is one step. */
  const submit = async (typedTeam = "") => {
    setServerError("");
    let teamProfileId = form.teamProfileId;
    if (!teamProfileId && typedTeam.trim()) {
      const t = await makeTeam(typedTeam);
      if (!t) { setErrors({ teamProfileId: "The team was not made. See the message under the team name." }); setServerError("Not posted yet. Check your team."); goTo({ teamProfileId: "x" }); return; }
      teamProfileId = t.id;
    }
    const now = { ...form, teamProfileId };
    const e = validateSlotForm(now);
    setErrors(e);
    if (Object.keys(e).length > 0) { setServerError(fixSummary(e)); goTo(e); return; }
    setBusy(true);
    const r = await createSlot({ teamProfileId, game: now.game, startsAt: toUtcIso(now.zone, now.day, now.time), region: now.region, server: now.server.trim() || undefined, skillNote: now.skillNote.trim() || undefined, slots: Number(now.slots), contact: now.contact.trim() });
    setBusy(false);
    if (r.ok && r.data) { setCreatedId(r.data.id); return; }
    if (r.ok) return;
    const field = fieldOfCode(r.failure.code);
    if (field) { const fe = { [field]: scrimError(r.failure) }; setErrors(fe); setServerError(fixSummary(fe)); goTo(fe); }
    else setServerError(scrimError(r.failure));
  };
  const makeTeam = async (name: string): Promise<{ id: string; name: string } | null> => {
    const n = name.trim();
    if (n.length < 2 || n.length > 60) { setTeamError("A team name is 2 to 60 characters."); return null; }
    setTeamBusy(true); setTeamError("");
    const r = await createMyTeam(n);
    setTeamBusy(false);
    if (r.ok && r.data) { const t = r.data; setMade((m) => [t, ...m]); setForm((f) => ({ ...f, teamProfileId: t.id })); setErrors((e) => ({ ...e, teamProfileId: undefined })); return t; }
    if (!r.ok) setTeamError(scrimError(r.failure));
    return null;
  };
  const createTeam = async (name: string): Promise<boolean> => (await makeTeam(name)) !== null;
  return { session, teams, form, set, errors, busy, serverError, createdId, submit, minDay: todayIst(), createTeam, teamBusy, teamError };
}

/** Ask to join one slot. */
export function useRequestSlot(slotId: string) {
  const session = useSession();
  const teams = useMyTeams(!!session);
  const [teamProfileId, setTeam] = useState("");
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const submit = async () => {
    if (!teamProfileId) { setError("Pick your team page."); return; }
    if (contact.trim().length < 2) { setError("Add your contact: 2 to 40 characters."); return; }
    setBusy(true); setError("");
    const r = await requestSlot(slotId, { teamProfileId, message: message.trim(), contact: contact.trim() });
    setBusy(false);
    if (r.ok) setSent(true); else setError(scrimError(r.failure));
  };
  return { teams, teamProfileId, setTeam, message, setMessage, contact, setContact, busy, error, sent, submit };
}

/** Report or block from a board card. */
export function useSlotActions(slotId: string, onBlocked: () => void) {
  const [reason, setReason] = useState("spam");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [reported, setReported] = useState(false);
  const report = async () => {
    setBusy("report"); setError("");
    const r = await reportSlot(slotId, reason, note);
    setBusy("");
    if (r.ok) setReported(true); else setError(scrimError(r.failure));
  };
  const block = async () => {
    setBusy("block"); setError("");
    const r = await blockPoster(slotId);
    setBusy("");
    if (r.ok) onBlocked(); else setError(scrimError(r.failure));
  };
  return { reason, setReason, note, setNote, busy, error, reported, report, block };
}

/** /app/scrims/: my slots (with their requests), the requests I sent, the captains I blocked. */
export function useMyScrims() {
  const slots = useResource(fetchMySlots, []);
  const sent = useResource(fetchSent, []);
  const blocks = useResource(fetchBlocks, []);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const act = async (key: string, call: () => Promise<V3Result<unknown>>, done: string, reload: (() => void)[]) => {
    setBusy(key); setError(""); setNotice("");
    const r = await call();
    setBusy("");
    if (r.ok) { setNotice(done); reload.forEach((f) => f()); } else setError(scrimError(r.failure));
  };
  return {
    slots, sent, blocks, busy, error, notice,
    cancel: (id: string) => act(`cancel-${id}`, () => cancelSlot(id), "Scrim cancelled.", [slots.reload]),
    withdraw: (id: string) => act(`withdraw-${id}`, () => withdrawRequest(id), "Request withdrawn.", [sent.reload]),
    unblock: (id: string) => act(`unblock-${id}`, () => unblock(id), "Unblocked.", [blocks.reload]),
    afterRequestChange: () => { slots.reload(); blocks.reload(); },
  };
}

/** The requests on one of my slots: accept, decline, block. */
export function useIncoming(slotId: string, onChange: () => void) {
  const res = useResource(() => fetchIncoming(slotId), [slotId]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const act = async (key: string, call: () => Promise<V3Result<unknown>>) => {
    setBusy(key); setError("");
    const r = await call();
    setBusy("");
    if (r.ok) { res.reload(); onChange(); } else setError(scrimError(r.failure));
  };
  return {
    res, busy, error,
    accept: (id: string) => act(`accept-${id}`, () => respondTo(id, "accept")),
    decline: (id: string) => act(`decline-${id}`, () => respondTo(id, "decline")),
    block: (id: string) => act(`block-${id}`, () => blockRequester(id)),
  };
}
