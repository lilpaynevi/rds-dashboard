"use client";

import {
  useEffect,
  useMemo,
  useState,
  type ElementType,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarClock,
  CalendarRange,
  Check,
  Clock,
  Info,
  ListMusic,
  Loader2,
  Moon,
  Radio,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import api from "@/scripts/fetch.api";
import {
  ALL_DAY_VALUES,
  WEEKDAY_VALUES,
  WEEKEND_VALUES,
  WEEK_DAYS,
} from "@/components/schedules/WeeklyGrid";

/* ─── Types publics ──────────────────────────────────────────────────────── */

export interface SchedulePlaylistOption {
  id: string;
  name?: string | null;
}

/**
 * Programmation telle que renvoyée par le serveur. Les champs sont
 * volontairement permissifs : `GET /schedules/tv/:tvId` renvoie l'entité
 * complète, tandis que les programmations imbriquées dans
 * `GET /televisions/:tvId/queue` sont un sous-ensemble sélectionné.
 */
export interface ScheduleRecord {
  id: string;
  title?: string | null;
  description?: string | null;
  playlistId?: string | null;
  televisionId?: string | null;
  startDate?: string | Date | null;
  endDate?: string | Date | null;
  startTime?: string | null;
  endTime?: string | null;
  daysOfWeek?: number[] | null;
  isActive?: boolean;
  priority?: number | null;
  overridePlaylist?: boolean;
  playlist?: { id?: string; name?: string | null } | null;
}

/* ─── Constantes ─────────────────────────────────────────────────────────── */

/**
 * `Schedule.startTime` et `Schedule.endTime` sont NON NULLABLES en base
 * (`String`, pas `String?`). Le formulaire doit donc TOUJOURS les envoyer,
 * même si l'utilisateur n'y a pas touché : omettre l'un des deux fait échouer
 * toute la requête Prisma (le contrôleur ne valide rien, `data` part brut vers
 * `prisma.schedule.create`). D'où ces deux valeurs de repli.
 */
const DEFAULT_START_TIME = "08:00";
const DEFAULT_END_TIME = "18:00";

const MIN_PRIORITY = 1;
const MAX_PRIORITY = 10;

/* ─── Helpers ────────────────────────────────────────────────────────────── */

const pad = (n: number) => String(n).padStart(2, "0");

/** Extrait le message le plus précis disponible côté serveur. */
function readError(error: any, fallback: string): string {
  const message = error?.response?.data?.message;
  if (Array.isArray(message) && message.length > 0) return message.join(" · ");
  if (typeof message === "string" && message) return message;
  if (typeof error?.message === "string" && error.message) return error.message;
  return fallback;
}

/**
 * Normalise vers "HH:mm", le seul format accepté par `<input type="time">`.
 * Tolère "8:00", "08:00:00" et "24:00" (ramené à 23:59, la valeur maximale
 * saisissable : 24:00 vaut minuit du lendemain côté serveur).
 */
function normalizeTime(value?: string | null): string {
  if (typeof value !== "string") return "";
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return "";
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return "";
  if (hours >= 24) return "23:59";
  return `${pad(Math.max(0, hours))}:${pad(Math.min(59, Math.max(0, minutes)))}`;
}

function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

/** ISO / Date → "yyyy-MM-dd" pour `<input type="date">`. */
function toDateInput(value?: string | Date | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "yyyy-MM-dd" → ISO 8601 complet. Prisma refuse une date tronquée. */
function fromDateInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function clampPriority(value?: number | null): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 5;
  return Math.min(MAX_PRIORITY, Math.max(MIN_PRIORITY, Math.round(parsed)));
}

function sameDays(a: number[], b: number[]): boolean {
  return a.length === b.length && b.every((value) => a.includes(value));
}

/* ─── Sous-composants ────────────────────────────────────────────────────── */

function FormSection({
  icon: Icon,
  title,
  iconClass = "text-primary",
  bgClass = "bg-primary/10",
  children,
}: {
  icon: ElementType;
  title: string;
  iconClass?: string;
  bgClass?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2.5">
        <div
          className={cn(
            "flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg",
            bgClass,
          )}
        >
          <Icon className={cn("h-4 w-4", iconClass)} />
        </div>
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      {children}
    </div>
  );
}

/* ─── Composant principal ────────────────────────────────────────────────── */

interface FormState {
  title: string;
  playlistId: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  startDate: string;
  endDate: string;
  priority: number;
  isActive: boolean;
}

const EMPTY_FORM: FormState = {
  title: "",
  playlistId: "",
  daysOfWeek: [...WEEKDAY_VALUES],
  startTime: DEFAULT_START_TIME,
  endTime: DEFAULT_END_TIME,
  startDate: "",
  endDate: "",
  priority: 5,
  isActive: true,
};

/** Création / modification / suppression d'une programmation d'écran. */
export function ScheduleDialog({
  open,
  onOpenChange,
  schedule,
  televisionId,
  playlists,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  /** `null` → création. */
  schedule: ScheduleRecord | null;
  televisionId: string;
  playlists: SchedulePlaylistOption[];
  onSaved: (saved?: ScheduleRecord) => void;
}) {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isEdit = !!schedule;

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);

    if (!schedule) {
      setForm(EMPTY_FORM);
      return;
    }

    setForm({
      title: schedule.title ?? "",
      playlistId: schedule.playlistId ?? schedule.playlist?.id ?? "",
      daysOfWeek: Array.isArray(schedule.daysOfWeek)
        ? schedule.daysOfWeek
            .map((day) => Math.trunc(Number(day)))
            .filter((day) => Number.isFinite(day) && day >= 0 && day <= 6)
        : [],
      startTime: normalizeTime(schedule.startTime) || DEFAULT_START_TIME,
      endTime: normalizeTime(schedule.endTime) || DEFAULT_END_TIME,
      startDate: toDateInput(schedule.startDate),
      endDate: toDateInput(schedule.endDate),
      priority: clampPriority(schedule.priority),
      isActive: schedule.isActive ?? true,
    });
  }, [open, schedule]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const toggleDay = (day: number) =>
    setForm((prev) => ({
      ...prev,
      daysOfWeek: prev.daysOfWeek.includes(day)
        ? prev.daysOfWeek.filter((value) => value !== day)
        : [...prev.daysOfWeek, day],
    }));

  /**
   * La playlist du planning peut ne pas figurer dans `playlists` (playlist
   * appartenant à un autre utilisateur, par exemple). On l'ajoute alors comme
   * option, sinon le Select afficherait « vide » et un simple enregistrement
   * détacherait la playlist sans que l'utilisateur l'ait demandé.
   */
  const playlistOptions = useMemo(() => {
    const options = (playlists ?? [])
      .filter((playlist) => !!playlist?.id)
      .map((playlist) => ({
        id: playlist.id,
        name: playlist.name?.trim() || `Playlist ${playlist.id.slice(0, 8)}`,
      }));

    if (form.playlistId && !options.some((o) => o.id === form.playlistId)) {
      options.unshift({
        id: form.playlistId,
        name:
          schedule?.playlist?.name?.trim() ||
          `Playlist ${form.playlistId.slice(0, 8)} (hors de votre liste)`,
      });
    }

    return options;
  }, [playlists, form.playlistId, schedule]);

  const startMinutes = timeToMinutes(
    normalizeTime(form.startTime) || DEFAULT_START_TIME,
  );
  const endMinutes = timeToMinutes(
    normalizeTime(form.endTime) || DEFAULT_END_TIME,
  );
  const crossesMidnight = endMinutes < startMinutes;
  const emptyWindow = endMinutes === startMinutes;
  const invalidDateRange =
    !!form.startDate && !!form.endDate && form.endDate < form.startDate;

  const handleSave = async () => {
    const title = form.title.trim();

    if (!title) {
      toast.error("Le titre de la programmation est requis");
      return;
    }
    if (!form.playlistId) {
      toast.error("Sélectionnez la playlist à programmer");
      return;
    }
    if (form.daysOfWeek.length === 0) {
      toast.error("Sélectionnez au moins un jour de diffusion");
      return;
    }

    // Repli systématique : ces deux champs partent toujours renseignés.
    const startTime = normalizeTime(form.startTime) || DEFAULT_START_TIME;
    const endTime = normalizeTime(form.endTime) || DEFAULT_END_TIME;

    // Avertissements non bloquants
    if (emptyWindow) {
      toast("Heure de fin identique à l'heure de début", {
        description:
          "La fenêtre ne s'ouvrira jamais : la playlist ne sera pas diffusée.",
      });
    } else if (crossesMidnight) {
      toast("Fenêtre à cheval sur minuit", {
        description: `Diffusion de ${startTime} jusqu'à ${endTime} le lendemain matin.`,
      });
    }
    if (invalidDateRange) {
      toast("Plage de dates incohérente", {
        description:
          "La date de fin précède la date de début : la programmation ne s'ouvrira jamais.",
      });
    }

    const payload: Record<string, unknown> = {
      title,
      playlistId: form.playlistId,
      // À la modification, on préserve le rattachement d'origine : un planning
      // global (`televisionId: null`) s'applique à toutes les diffusions de la
      // playlist, l'écraser avec l'écran courant en réduirait la portée sans
      // que l'utilisateur l'ait demandé.
      televisionId: schedule
        ? schedule.televisionId === undefined
          ? televisionId
          : schedule.televisionId
        : televisionId,
      daysOfWeek: [...form.daysOfWeek].sort((a, b) => a - b),
      startTime,
      endTime,
      startDate: fromDateInput(form.startDate),
      endDate: fromDateInput(form.endDate),
      isActive: form.isActive,
      priority: clampPriority(form.priority),
    };

    setSaving(true);
    try {
      if (schedule) {
        const response = await api.patch(`/schedules/${schedule.id}`, payload);
        // `SchedulesService.update` RENVOIE (au lieu de lever) `new Error(...)`
        // quand le planning n'appartient pas à l'utilisateur : Nest sérialise
        // cet objet en `{}` avec un statut 200. Sans ce contrôle, l'UI
        // annoncerait un succès pour une modification jamais appliquée.
        const data = response?.data;
        if (!data || typeof data !== "object" || !("id" in data)) {
          throw new Error(
            "Modification refusée : cette programmation est introuvable ou appartient à un autre utilisateur.",
          );
        }
        toast.success("Programmation mise à jour");
        onSaved(data as ScheduleRecord);
      } else {
        const response = await api.post("/schedules", payload);
        toast.success("Programmation créée");
        onSaved(response?.data as ScheduleRecord);
      }
      onOpenChange(false);
    } catch (error: any) {
      toast.error(
        readError(error, "Impossible d'enregistrer la programmation"),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!schedule) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    setDeleting(true);
    try {
      await api.delete(`/schedules/${schedule.id}`);
      toast.success("Programmation supprimée");
      onSaved();
      onOpenChange(false);
    } catch (error: any) {
      toast.error(readError(error, "Impossible de supprimer la programmation"));
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg">
        {/* ── En-tête ── */}
        <div className="flex items-center justify-between gap-2 border-b px-5 py-4">
          <DialogTitle className="flex min-w-0 items-center gap-2.5 text-base">
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-amber-500/10">
              <CalendarClock className="h-4 w-4 text-amber-500" />
            </div>
            <span className="truncate">
              {isEdit ? "Modifier la programmation" : "Nouvelle programmation"}
            </span>
          </DialogTitle>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={saving || deleting}
            className="h-8 flex-shrink-0 bg-emerald-600 px-3 text-white hover:bg-emerald-700"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span className="ml-1.5">
              {saving ? "Enregistrement..." : "Enregistrer"}
            </span>
          </Button>
        </div>

        <ScrollArea className="max-h-[75vh]">
          <div className="space-y-6 px-5 py-5">
            {/* ── Identité ── */}
            <FormSection
              icon={Info}
              title="Informations"
              iconClass="text-blue-500"
              bgClass="bg-blue-500/10"
            >
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                    Titre *
                  </Label>
                  <Input
                    value={form.title}
                    onChange={(e) => update("title", e.target.value)}
                    placeholder="Ex : Vitrine — journée"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                    Playlist diffusée *
                  </Label>
                  <Select
                    value={form.playlistId}
                    onValueChange={(value) => {
                      update("playlistId", value);
                      // Confort : le titre reprend le nom de la playlist tant
                      // que l'utilisateur ne l'a pas saisi lui-même.
                      if (!form.title.trim()) {
                        const found = playlistOptions.find(
                          (option) => option.id === value,
                        );
                        if (found) update("title", found.name);
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choisir une playlist…" />
                    </SelectTrigger>
                    <SelectContent>
                      {playlistOptions.length === 0 ? (
                        <div className="px-2 py-3 text-xs text-muted-foreground">
                          Aucune playlist disponible
                        </div>
                      ) : (
                        playlistOptions.map((option) => (
                          <SelectItem key={option.id} value={option.id}>
                            {option.name}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                  {playlistOptions.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      Ajoutez d'abord une playlist à la file de cet écran.
                    </p>
                  )}
                </div>

                {isEdit && schedule?.televisionId === null && (
                  <div className="flex items-start gap-2 rounded-xl border border-blue-300 bg-blue-500/10 p-3">
                    <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-blue-600" />
                    <p className="text-xs text-blue-700">
                      Programmation <strong>globale</strong> : elle n'est
                      rattachée à aucun écran et s'applique à toutes les
                      diffusions de cette playlist. Ce rattachement est conservé
                      à l'enregistrement.
                    </p>
                  </div>
                )}
              </div>
            </FormSection>

            <Separator />

            {/* ── Jours ── */}
            <FormSection
              icon={CalendarRange}
              title="Jours de diffusion"
              iconClass="text-violet-500"
              bgClass="bg-violet-500/10"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {WEEK_DAYS.map((day) => {
                    const selected = form.daysOfWeek.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        onClick={() => toggleDay(day.value)}
                        aria-pressed={selected}
                        className={cn(
                          "h-9 min-w-11 rounded-lg border px-2.5 text-xs font-semibold transition-all",
                          selected
                            ? "border-violet-300 bg-violet-500/10 text-violet-600"
                            : "border-border bg-muted text-muted-foreground hover:bg-accent",
                        )}
                      >
                        {day.short}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: "Semaine", values: WEEKDAY_VALUES },
                    { label: "Week-end", values: WEEKEND_VALUES },
                    { label: "Tous", values: ALL_DAY_VALUES },
                  ].map((preset) => {
                    const active = sameDays(form.daysOfWeek, preset.values);
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          update("daysOfWeek", [...preset.values])
                        }
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-semibold transition-all",
                          active
                            ? "border-primary/30 bg-primary/10 text-primary"
                            : "border-border bg-muted text-muted-foreground hover:bg-accent",
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  {form.daysOfWeek.length > 0 && (
                    <button
                      type="button"
                      onClick={() => update("daysOfWeek", [])}
                      className="flex items-center gap-1 rounded-full border border-border bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground transition-all hover:bg-accent"
                    >
                      <X className="h-3 w-3" />
                      Vider
                    </button>
                  )}
                </div>

                {form.daysOfWeek.length === 0 && (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-destructive">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Sélectionnez au moins un jour.
                  </p>
                )}
              </div>
            </FormSection>

            <Separator />

            {/* ── Horaires ── */}
            <FormSection
              icon={Clock}
              title="Plage horaire"
              iconClass="text-emerald-500"
              bgClass="bg-emerald-500/10"
            >
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                      Début *
                    </Label>
                    <Input
                      type="time"
                      value={form.startTime}
                      onChange={(e) =>
                        update(
                          "startTime",
                          e.target.value || DEFAULT_START_TIME,
                        )
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                      Fin *
                    </Label>
                    <Input
                      type="time"
                      value={form.endTime}
                      onChange={(e) =>
                        update("endTime", e.target.value || DEFAULT_END_TIME)
                      }
                    />
                  </div>
                </div>

                {crossesMidnight && (
                  <div className="flex items-start gap-2 rounded-xl border border-indigo-300 bg-indigo-500/10 p-3">
                    <Moon className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-indigo-600" />
                    <p className="text-xs text-indigo-700">
                      L'heure de fin précède l'heure de début : la fenêtre est
                      interprétée <strong>à cheval sur minuit</strong> — de{" "}
                      {form.startTime} jusqu'à {form.endTime} le lendemain
                      matin. C'est autorisé.
                    </p>
                  </div>
                )}

                {emptyWindow && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-500/10 p-3">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-rose-600" />
                    <p className="text-xs text-rose-700">
                      Début et fin identiques : la fenêtre ne s'ouvre jamais et
                      la playlist ne sera jamais diffusée.
                    </p>
                  </div>
                )}

                <p className="text-xs text-muted-foreground">
                  Ces deux champs sont obligatoires côté serveur : ils sont
                  toujours transmis, avec {DEFAULT_START_TIME} et{" "}
                  {DEFAULT_END_TIME} par défaut.
                </p>
              </div>
            </FormSection>

            <Separator />

            {/* ── Plage de dates ── */}
            <FormSection
              icon={CalendarRange}
              title="Plage de dates (optionnelle)"
              iconClass="text-cyan-500"
              bgClass="bg-cyan-500/10"
            >
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                      À partir du
                    </Label>
                    <Input
                      type="date"
                      value={form.startDate}
                      onChange={(e) => update("startDate", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                      Jusqu'au
                    </Label>
                    <Input
                      type="date"
                      value={form.endDate}
                      onChange={(e) => update("endDate", e.target.value)}
                    />
                  </div>
                </div>

                {invalidDateRange && (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-amber-600">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    La date de fin précède la date de début.
                  </p>
                )}

                {(form.startDate || form.endDate) && (
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        startDate: "",
                        endDate: "",
                      }))
                    }
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Effacer les dates (diffusion sans limite de période)
                  </button>
                )}
              </div>
            </FormSection>

            <Separator />

            {/* ── Priorité & activation ── */}
            <FormSection
              icon={SlidersHorizontal}
              title={`Priorité : ${form.priority}`}
              iconClass="text-orange-500"
              bgClass="bg-orange-500/10"
            >
              <div className="space-y-3">
                <div className="space-y-1.5 px-1">
                  <input
                    type="range"
                    min={MIN_PRIORITY}
                    max={MAX_PRIORITY}
                    step={1}
                    value={form.priority}
                    onChange={(e) =>
                      update("priority", clampPriority(Number(e.target.value)))
                    }
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary"
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>1 — la plus faible</span>
                    <span>10 — la plus forte</span>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  En cas de chevauchement avec une autre programmation, c'est la
                  priorité la plus élevée qui l'emporte, sans avertissement côté
                  écran.
                </p>

                <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/30 p-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={cn(
                        "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg",
                        form.isActive ? "bg-emerald-500/10" : "bg-muted",
                      )}
                    >
                      <Radio
                        className={cn(
                          "h-4 w-4",
                          form.isActive
                            ? "text-emerald-500"
                            : "text-muted-foreground",
                        )}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {form.isActive ? "Active" : "Inactive"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {form.isActive
                          ? "La fenêtre est prise en compte par l'écran"
                          : "Ignorée : la playlist redevient diffusable en continu"}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={form.isActive}
                    onCheckedChange={(value) => update("isActive", value)}
                  />
                </div>
              </div>
            </FormSection>

            {/* ── Suppression ── */}
            {isEdit && (
              <>
                <Separator />
                <FormSection
                  icon={Trash2}
                  title="Supprimer"
                  iconClass="text-destructive"
                  bgClass="bg-destructive/10"
                >
                  <div className="space-y-2">
                    {confirmDelete && (
                      <p className="text-xs font-medium text-destructive">
                        Confirmer la suppression définitive de cette
                        programmation ? La playlist redeviendra diffusable en
                        continu.
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      <Button
                        variant={confirmDelete ? "destructive" : "outline"}
                        size="sm"
                        onClick={handleDelete}
                        disabled={deleting || saving}
                      >
                        {deleting ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        {confirmDelete
                          ? "Oui, supprimer"
                          : "Supprimer la programmation"}
                      </Button>
                      {confirmDelete && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDelete(false)}
                          disabled={deleting}
                        >
                          Annuler
                        </Button>
                      )}
                    </div>
                  </div>
                </FormSection>
              </>
            )}

            {/* ── Récapitulatif ── */}
            <Separator />
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border bg-muted/30 p-3">
              <Badge variant="secondary" className="gap-1 text-xs">
                <ListMusic className="h-3 w-3" />
                {playlistOptions.find((o) => o.id === form.playlistId)?.name ??
                  "Aucune playlist"}
              </Badge>
              <Badge variant="secondary" className="gap-1 text-xs">
                <Clock className="h-3 w-3" />
                {form.startTime} → {form.endTime}
                {crossesMidnight ? " (+1 j)" : ""}
              </Badge>
              <Badge variant="secondary" className="gap-1 text-xs">
                <CalendarRange className="h-3 w-3" />
                {form.daysOfWeek.length === 0
                  ? "Aucun jour"
                  : WEEK_DAYS.filter((d) => form.daysOfWeek.includes(d.value))
                      .map((d) => d.short)
                      .join(", ")}
              </Badge>
              <Badge variant="secondary" className="text-xs">
                Priorité {form.priority}
              </Badge>
            </div>
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

export default ScheduleDialog;
