"use client";

import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  CalendarClock,
  CornerDownRight,
  Moon,
} from "lucide-react";

/* ───────────────────────────────────────────────────────────────────────────
 * Jours de la semaine
 *
 * ATTENTION : `Schedule.daysOfWeek` suit la convention JS `Date.getDay()`
 * — 0 = dimanche, 1 = lundi … 6 = samedi. C'est la convention utilisée par
 * `server/src/common/schedule.util.ts` (`now.getDay()`), donc la seule qui
 * fasse foi. La grille affiche les colonnes de Lundi à Dimanche, l'ordre
 * d'affichage est donc volontairement décorrélé de la valeur stockée.
 * ─────────────────────────────────────────────────────────────────────────── */

export interface WeekDay {
  value: number;
  short: string;
  long: string;
}

export const WEEK_DAYS: WeekDay[] = [
  { value: 1, short: "Lun", long: "Lundi" },
  { value: 2, short: "Mar", long: "Mardi" },
  { value: 3, short: "Mer", long: "Mercredi" },
  { value: 4, short: "Jeu", long: "Jeudi" },
  { value: 5, short: "Ven", long: "Vendredi" },
  { value: 6, short: "Sam", long: "Samedi" },
  { value: 0, short: "Dim", long: "Dimanche" },
];

export const WEEKDAY_VALUES = [1, 2, 3, 4, 5];
export const WEEKEND_VALUES = [6, 0];
export const ALL_DAY_VALUES = [0, 1, 2, 3, 4, 5, 6];

/** Libellé court d'une liste de jours. Une liste vide vaut « tous les jours »
 *  côté serveur (`runsOn()` dans schedule.util.ts) : on l'affiche comme tel. */
export function formatDays(days?: number[] | null): string {
  if (!days || days.length === 0) return "Tous les jours";
  if (days.length >= 7) return "Tous les jours";

  const isWeek =
    days.length === 5 && WEEKDAY_VALUES.every((v) => days.includes(v));
  if (isWeek) return "Lun → Ven";

  const isWeekend =
    days.length === 2 && WEEKEND_VALUES.every((v) => days.includes(v));
  if (isWeekend) return "Week-end";

  return WEEK_DAYS.filter((d) => days.includes(d.value))
    .map((d) => d.short)
    .join(", ");
}

/* ─── Types ──────────────────────────────────────────────────────────────── */

/**
 * Forme minimale d'une programmation acceptée par la grille. Volontairement
 * permissive : les objets renvoyés par `GET /schedules/tv/:tvId` et ceux
 * imbriqués dans `GET /televisions/:tvId/queue` n'ont pas exactement les mêmes
 * champs, la grille doit avaler les deux.
 */
export interface WeeklyGridSchedule {
  id: string;
  title?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  daysOfWeek?: number[] | null;
  isActive?: boolean;
  priority?: number | null;
  playlistId?: string | null;
  televisionId?: string | null;
  playlist?: { id?: string; name?: string | null } | null;
}

interface Segment {
  key: string;
  schedule: WeeklyGridSchedule;
  dayValue: number;
  from: number; // minutes depuis minuit
  to: number; // minutes depuis minuit (exclu)
  continuation: boolean; // deuxième moitié d'une fenêtre à cheval sur minuit
  empty: boolean; // startTime === endTime → fenêtre jamais ouverte
  colorIndex: number;
  lane: number;
  lanes: number;
  overlapping: boolean;
}

/* ─── Helpers ────────────────────────────────────────────────────────────── */

const HOUR_HEIGHT = 44; // px
const DAY_MINUTES = 24 * 60;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

/** "HH:mm" → minutes depuis minuit. `null` si illisible. */
function toMinutes(value?: string | null): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return Math.max(0, Math.min(DAY_MINUTES, hours * 60 + minutes));
}

function minutesToLabel(minutes: number): string {
  const clamped = Math.max(0, Math.min(DAY_MINUTES, minutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const BLOCK_COLORS = [
  "bg-indigo-500/15 border-indigo-400/60 text-indigo-700",
  "bg-emerald-500/15 border-emerald-400/60 text-emerald-700",
  "bg-sky-500/15 border-sky-400/60 text-sky-700",
  "bg-fuchsia-500/15 border-fuchsia-400/60 text-fuchsia-700",
  "bg-orange-500/15 border-orange-400/60 text-orange-700",
  "bg-teal-500/15 border-teal-400/60 text-teal-700",
];

/**
 * Découpe une programmation en blocs affichables.
 *
 * Trois cas, alignés sur `isScheduleOpen()` côté serveur :
 *  - fin > début           → un bloc par jour coché ;
 *  - fin < début           → fenêtre à cheval sur minuit : un bloc en fin de
 *                            journée + un bloc au petit matin du LENDEMAIN ;
 *  - fin === début         → le serveur exige `current >= début && current < fin`,
 *                            jamais vrai : la fenêtre ne s'ouvre jamais. On la
 *                            dessine en pointillés pour la rendre visible.
 */
function buildSegments(schedules: WeeklyGridSchedule[]): Segment[] {
  const segments: Segment[] = [];

  schedules.forEach((schedule, index) => {
    const start = toMinutes(schedule.startTime) ?? 0;
    const end = toMinutes(schedule.endTime) ?? DAY_MINUTES;
    // `daysOfWeek` est un `Int[]` Postgres sans contrainte d'unicité : un doublon
    // (ou une valeur hors 0-6 ramenée sur la même journée) produirait deux blocs
    // avec la MÊME clé React sur la même colonne. On normalise et on dédoublonne
    // avant de découper.
    const rawDays =
      schedule.daysOfWeek && schedule.daysOfWeek.length > 0
        ? schedule.daysOfWeek
        : ALL_DAY_VALUES;

    const days = Array.from(
      new Set(
        rawDays
          .filter((rawDay) => Number.isFinite(Number(rawDay)))
          .map((rawDay) => ((Math.trunc(Number(rawDay)) % 7) + 7) % 7),
      ),
    );

    days.forEach((dayValue) => {
      const base = {
        schedule,
        colorIndex: index % BLOCK_COLORS.length,
        lane: 0,
        lanes: 1,
        overlapping: false,
      };

      if (end > start) {
        segments.push({
          ...base,
          key: `${schedule.id}-${dayValue}`,
          dayValue,
          from: start,
          to: end,
          continuation: false,
          empty: false,
        });
        return;
      }

      if (end < start) {
        segments.push({
          ...base,
          key: `${schedule.id}-${dayValue}-soir`,
          dayValue,
          from: start,
          to: DAY_MINUTES,
          continuation: false,
          empty: false,
        });
        if (end > 0) {
          segments.push({
            ...base,
            key: `${schedule.id}-${dayValue}-matin`,
            dayValue: (dayValue + 1) % 7,
            from: 0,
            to: end,
            continuation: true,
            empty: false,
          });
        }
        return;
      }

      // end === start : fenêtre vide
      segments.push({
        ...base,
        key: `${schedule.id}-${dayValue}-vide`,
        dayValue,
        from: start,
        to: Math.min(start + 20, DAY_MINUTES),
        continuation: false,
        empty: true,
      });
    });
  });

  return segments;
}

/**
 * Répartit les blocs d'une même journée en « couloirs » afin que deux
 * programmations qui se chevauchent restent toutes deux lisibles, et marque
 * les chevauchements. C'est le point important de cette grille : le serveur
 * départage silencieusement deux fenêtres concurrentes par leur `priority`,
 * un chevauchement non vu est donc un bug de diffusion très difficile à
 * diagnostiquer depuis l'écran.
 */
function layoutDay(daySegments: Segment[]): { segments: Segment[]; hasOverlap: boolean } {
  const sorted = [...daySegments].sort((a, b) => a.from - b.from || a.to - b.to);

  const laneEnds: number[] = [];
  sorted.forEach((segment) => {
    let lane = laneEnds.findIndex((end) => end <= segment.from);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(segment.to);
    } else {
      laneEnds[lane] = segment.to;
    }
    segment.lane = lane;
  });

  const lanes = Math.max(1, laneEnds.length);
  sorted.forEach((segment) => {
    segment.lanes = lanes;
  });

  // Chevauchements réels : les fenêtres vides ne diffusent jamais rien,
  // les signaler serait un faux positif.
  let hasOverlap = false;
  const playable = sorted.filter((segment) => !segment.empty);
  for (let i = 0; i < playable.length; i += 1) {
    for (let j = i + 1; j < playable.length; j += 1) {
      const a = playable[i];
      const b = playable[j];
      if (a.schedule.id === b.schedule.id) continue;
      if (a.from < b.to && b.from < a.to) {
        a.overlapping = true;
        b.overlapping = true;
        hasOverlap = true;
      }
    }
  }

  return { segments: sorted, hasOverlap };
}

/* ─── Composant ──────────────────────────────────────────────────────────── */

export function WeeklyGrid({
  schedules,
  onSelect,
}: {
  schedules: WeeklyGridSchedule[];
  onSelect?: (schedule: WeeklyGridSchedule) => void;
}) {
  const { byDay, overlapDays } = useMemo(() => {
    const segments = buildSegments(schedules ?? []);
    const map = new Map<number, Segment[]>();
    const overlaps: string[] = [];

    WEEK_DAYS.forEach((day) => {
      const daySegments = segments.filter((s) => s.dayValue === day.value);
      const { segments: laidOut, hasOverlap } = layoutDay(daySegments);
      map.set(day.value, laidOut);
      if (hasOverlap) overlaps.push(day.long);
    });

    return { byDay: map, overlapDays: overlaps };
  }, [schedules]);

  const hasEmptyWindow = useMemo(
    () =>
      (schedules ?? []).some((schedule) => {
        const start = toMinutes(schedule.startTime);
        const end = toMinutes(schedule.endTime);
        return start !== null && end !== null && start === end;
      }),
    [schedules],
  );

  const hasOvernight = useMemo(
    () =>
      (schedules ?? []).some((schedule) => {
        const start = toMinutes(schedule.startTime);
        const end = toMinutes(schedule.endTime);
        return start !== null && end !== null && end < start;
      }),
    [schedules],
  );

  if (!schedules || schedules.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed py-14">
        <CalendarClock className="h-7 w-7 text-muted-foreground" />
        <p className="text-sm font-medium">Aucune programmation</p>
        <p className="text-xs text-muted-foreground">
          Sans programmation, les playlists de la file sont diffusées en continu.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* ── Alertes ── */}
      {overlapDays.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-500/10 p-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" />
          <div className="min-w-0 text-xs">
            <p className="font-semibold text-amber-700">
              Chevauchement détecté : {overlapDays.join(", ")}
            </p>
            <p className="text-amber-700/80">
              Deux programmations se superposent sur ces jours. L'écran n'en
              diffusera qu'une, choisie silencieusement d'après sa priorité — la
              plus élevée gagne. Ajustez les horaires ou les priorités pour
              rendre le comportement explicite.
            </p>
          </div>
        </div>
      )}

      {hasEmptyWindow && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-500/10 p-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-rose-600" />
          <div className="min-w-0 text-xs">
            <p className="font-semibold text-rose-700">Fenêtre vide</p>
            <p className="text-rose-700/80">
              Une programmation a la même heure de début et de fin : sa fenêtre
              ne s'ouvre jamais et sa playlist ne sera jamais diffusée. Elle est
              dessinée en pointillés.
            </p>
          </div>
        </div>
      )}

      {/* ── Grille ── */}
      <div className="rounded-xl border bg-card">
        <div
          className="max-h-[620px] overflow-x-auto overflow-y-auto"
          style={{ overflowX: "auto" }}
        >
          <div className="min-w-[760px]">
            {/* En-tête des jours */}
            <div className="sticky top-0 z-20 flex border-b bg-card">
              <div className="w-14 flex-shrink-0 border-r" />
              <div className="grid flex-1 grid-cols-7">
                {WEEK_DAYS.map((day) => (
                  <div
                    key={day.value}
                    className="border-r px-2 py-2 text-center text-xs font-semibold last:border-r-0"
                  >
                    <span className="hidden sm:inline">{day.long}</span>
                    <span className="sm:hidden">{day.short}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Corps */}
            <div className="flex">
              {/* Colonne des heures */}
              <div className="w-14 flex-shrink-0 border-r">
                {HOURS.map((hour) => (
                  <div
                    key={hour}
                    className="relative border-t border-border/40 first:border-t-0"
                    style={{ height: HOUR_HEIGHT }}
                  >
                    <span className="absolute right-1.5 top-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">
                      {String(hour).padStart(2, "0")}:00
                    </span>
                  </div>
                ))}
              </div>

              {/* Colonnes des jours */}
              <div className="grid flex-1 grid-cols-7">
                {WEEK_DAYS.map((day) => {
                  const daySegments = byDay.get(day.value) ?? [];
                  return (
                    <div
                      key={day.value}
                      className="relative border-r last:border-r-0"
                      style={{ height: HOURS.length * HOUR_HEIGHT }}
                    >
                      {/* Lignes d'heures */}
                      {HOURS.map((hour) => (
                        <div
                          key={hour}
                          className={cn(
                            "absolute left-0 right-0 border-t",
                            hour % 6 === 0
                              ? "border-border/70"
                              : "border-border/30",
                          )}
                          style={{ top: hour * HOUR_HEIGHT }}
                        />
                      ))}

                      {/* Blocs */}
                      {daySegments.map((segment) => {
                        const widthPercent = 100 / segment.lanes;
                        const height = Math.max(
                          ((segment.to - segment.from) / 60) * HOUR_HEIGHT - 3,
                          20,
                        );
                        const inactive = segment.schedule.isActive === false;
                        const label =
                          segment.schedule.playlist?.name ??
                          segment.schedule.title ??
                          "Programmation";
                        const timeLabel = `${minutesToLabel(
                          toMinutes(segment.schedule.startTime) ?? 0,
                        )} → ${minutesToLabel(
                          toMinutes(segment.schedule.endTime) ?? DAY_MINUTES,
                        )}`;

                        return (
                          <button
                            key={segment.key}
                            type="button"
                            onClick={() => onSelect?.(segment.schedule)}
                            title={`${label} · ${timeLabel} · ${formatDays(
                              segment.schedule.daysOfWeek,
                            )}${
                              segment.schedule.priority != null
                                ? ` · priorité ${segment.schedule.priority}`
                                : ""
                            }${inactive ? " · inactive" : ""}`}
                            className={cn(
                              "absolute overflow-hidden rounded-md border px-1.5 py-1 text-left transition-all hover:z-10 hover:shadow-md focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              BLOCK_COLORS[segment.colorIndex],
                              inactive &&
                                "border-dashed opacity-50 grayscale",
                              segment.empty &&
                                "border-2 border-dashed border-rose-400 bg-rose-500/10 text-rose-700",
                              segment.overlapping &&
                                "ring-2 ring-amber-500 ring-offset-1",
                            )}
                            style={{
                              top: (segment.from / 60) * HOUR_HEIGHT + 2,
                              height,
                              left: `calc(${segment.lane * widthPercent}% + 2px)`,
                              width: `calc(${widthPercent}% - 4px)`,
                            }}
                          >
                            <span className="flex items-center gap-1 text-[11px] font-semibold leading-tight">
                              {segment.continuation && (
                                <CornerDownRight className="h-3 w-3 flex-shrink-0" />
                              )}
                              {segment.overlapping && (
                                <AlertTriangle className="h-3 w-3 flex-shrink-0 text-amber-600" />
                              )}
                              <span className="truncate">{label}</span>
                            </span>
                            {height > 30 && (
                              <span className="block truncate text-[10px] tabular-nums opacity-80">
                                {segment.continuation
                                  ? `→ ${minutesToLabel(segment.to)}`
                                  : `${minutesToLabel(segment.from)} → ${minutesToLabel(segment.to)}`}
                              </span>
                            )}
                            {height > 46 &&
                              segment.schedule.priority != null && (
                                <span className="block text-[10px] opacity-70">
                                  Priorité {segment.schedule.priority}
                                </span>
                              )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Légende ── */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-indigo-400/60 bg-indigo-500/15" />
          Fenêtre de diffusion
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-dashed border-border bg-muted opacity-60" />
          Programmation inactive
        </span>
        <span className="flex items-center gap-1.5">
          <AlertTriangle className="h-3 w-3 text-amber-600" />
          Chevauchement (départagé par la priorité)
        </span>
        {hasOvernight && (
          <span className="flex items-center gap-1.5">
            <Moon className="h-3 w-3" />
            <CornerDownRight className="h-3 w-3" />
            Suite d'une fenêtre à cheval sur minuit
          </span>
        )}
        <Badge variant="secondary" className="text-[10px]">
          Lecture seule — cliquez un bloc pour le modifier
        </Badge>
      </div>
    </div>
  );
}

export default WeeklyGrid;
