"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ElementType,
  type ReactNode,
} from "react";
import { Link, useParams } from "react-router-dom";
import { useDropzone } from "react-dropzone";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import api, { baseURL } from "@/scripts/fetch.api";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Image as ImageIcon,
  Info,
  ListMusic,
  Loader2,
  Monitor,
  Play,
  Radio,
  RefreshCw,
  Repeat,
  RotateCcw,
  Shuffle,
  Smartphone,
  Sparkles,
  Trash2,
  Tv,
  Upload,
  Video,
  X,
} from "lucide-react";

// ─── Constantes ───────────────────────────────────────────────────────────────

/** Le serveur refuse toute durée hors de ces bornes (playlists.service.ts). */
const MIN_DURATION_MS = 1000;
const MAX_DURATION_MS = 600000;

/** Valeurs rapides proposées, en secondes. */
const QUICK_DURATIONS_S = [5, 10, 15, 30, 60];

/** MAX_UPLOAD_FILES côté serveur (src/common/upload.config.ts). */
const MAX_UPLOAD_FILES = 20;

/**
 * Durée retenue pour le calcul du total quand un média n'a aucune durée
 * enregistrée — même valeur d'affichage que l'application mobile.
 */
const FALLBACK_DURATION_MS = 10000;

/** Au-delà, on abandonne la lecture des dimensions et on envoie null. */
const DIMENSION_PROBE_TIMEOUT_MS = 15000;

const ORIENTATION_OPTIONS: {
  value: MediaOrientation;
  label: string;
  icon: ElementType;
  help: string;
}[] = [
  {
    value: "AUTO",
    label: "Auto",
    icon: Sparkles,
    help: "La TV déduit l'orientation du fichier lui-même.",
  },
  {
    value: "LANDSCAPE",
    label: "Paysage",
    icon: Monitor,
    help: "Affichage forcé en paysage : un média portrait sera pivoté de 90°.",
  },
  {
    value: "PORTRAIT",
    label: "Portrait",
    icon: Smartphone,
    help: "Affichage forcé en portrait : un média paysage sera pivoté de 90°.",
  },
];

const ORIENTATION_EXPLANATION =
  "AUTO laisse la TV déduire l'orientation du fichier ; PAYSAGE et PORTRAIT la forcent, et la TV pivote le média de 90° si son orientation réelle diffère.";

const DAY_LABELS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];

// ─── Types ────────────────────────────────────────────────────────────────────

type MediaOrientation = "AUTO" | "LANDSCAPE" | "PORTRAIT";
type MediaKind = "IMAGE" | "VIDEO" | "OTHER";

interface Dimensions {
  width: number | null;
  height: number | null;
}

/**
 * Ligne de média affichée.
 *
 * ⚠️ Le `select` Prisma de `findOne` ne renvoie ni `item.id`, ni `item.order`,
 * ni `media.title` / `media.type` : tout est donc optionnel ici et reconstruit
 * de façon défensive (repli sur l'index et sur l'extension du fichier).
 */
interface MediaRow {
  itemId?: string;
  mediaId: string;
  filename: string;
  title: string;
  url?: string;
  kind: MediaKind;
  durationMs: number | null;
  orientation: MediaOrientation;
  width: number | null;
  height: number | null;
  order: number;
}

interface AssignedScreen {
  linkId: string;
  televisionId: string;
  name: string;
  isActive: boolean;
  priority: number;
  /** Position dans la file d'attente de cet écran, si la playlist y figure. */
  position: number | null;
}

interface PlaylistSchedule {
  id: string;
  title?: string;
  startTime?: string;
  endTime?: string;
  daysOfWeek?: number[];
  isActive?: boolean;
  priority?: number;
}

interface PlaylistDetailData {
  id: string;
  name: string;
  description?: string;
  isActive: boolean;
  isDefault?: boolean;
  shuffleMode?: boolean;
  /** Enum Prisma `RepeatMode` : NONE | LOOP | REPEAT_ONE (pas de « ONCE »). */
  repeatMode?: "NONE" | "LOOP" | "REPEAT_ONE";
  updatedAt?: string;
  items?: any[];
  televisions?: any[];
  queueItems?: any[];
  schedules?: PlaylistSchedule[];
}

interface PendingFile {
  id: string;
  file: File;
  previewUrl: string;
  kind: MediaKind;
  width: number | null;
  height: number | null;
  measuring: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Une erreur axios ne se sérialise pas (JSON.stringify → null) : le détail utile
 * est dans `response.data.message`, qui peut aussi être un tableau
 * (class-validator).
 */
function getErrorMessage(error: any, fallback: string): string {
  const serverMessage = error?.response?.data?.message;
  if (Array.isArray(serverMessage) && serverMessage.length > 0) {
    return serverMessage.join(", ");
  }
  if (typeof serverMessage === "string" && serverMessage.trim()) {
    return serverMessage;
  }
  if (typeof error?.message === "string" && error.message.trim()) {
    return error.message;
  }
  return fallback;
}

const VIDEO_EXTENSIONS = /\.(mp4|mov|m4v|webm|avi|mkv|mpeg|mpg)$/i;
const IMAGE_EXTENSIONS = /\.(jpe?g|png|gif|webp|bmp|avif|heic|svg)$/i;

function guessKind(name?: string | null, mimeType?: string | null): MediaKind {
  const mime = (mimeType ?? "").toLowerCase();
  if (mime.startsWith("video/")) return "VIDEO";
  if (mime.startsWith("image/")) return "IMAGE";
  if (mime === "video") return "VIDEO";
  if (mime === "image") return "IMAGE";

  const filename = name ?? "";
  if (VIDEO_EXTENSIONS.test(filename)) return "VIDEO";
  if (IMAGE_EXTENSIONS.test(filename)) return "IMAGE";
  return "OTHER";
}

function kindLabel(kind: MediaKind): string {
  if (kind === "VIDEO") return "Vidéo";
  if (kind === "IMAGE") return "Image";
  return "Fichier";
}

function extensionOf(filename: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(filename);
  return match ? match[1].toUpperCase() : "";
}

/** Nom généré par le serveur : `<timestamp>_<aléatoire>.<ext>`. */
const GENERATED_FILENAME = /^\d{10,}_[a-z0-9]+\.[a-z0-9]+$/i;

/**
 * `findOne` ne renvoie ni `media.title` ni `media.originalName` : le libellé est
 * donc reconstruit depuis le nom de fichier. Quand celui-ci est un nom généré
 * par le serveur (illisible), on retombe sur « Image JPG » / « Vidéo MP4 »,
 * stable même après réordonnancement.
 */
function buildTitle(media: any, kind: MediaKind): string {
  const explicit = media?.title ?? media?.originalName;
  if (typeof explicit === "string" && explicit.trim()) {
    return explicit.replace(/\.[^/.]+$/, "");
  }

  const filename: string = typeof media?.filename === "string" ? media.filename : "";
  if (!filename) return kindLabel(kind);

  if (GENERATED_FILENAME.test(filename)) {
    const extension = extensionOf(filename);
    return extension ? `${kindLabel(kind)} ${extension}` : kindLabel(kind);
  }

  const cleaned = filename.replace(/^\d+_/, "").replace(/\.[^/.]+$/, "");
  return cleaned || kindLabel(kind);
}

function normalizeOrientation(value: any): MediaOrientation {
  return value === "LANDSCAPE" || value === "PORTRAIT" ? value : "AUTO";
}

function toPositiveNumber(value: any): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function mediaSrc(url?: string | null): string | undefined {
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  return `${baseURL}${url.startsWith("/") ? "" : "/"}${url}`;
}

function formatDurationMs(ms?: number | null): string {
  if (!ms || ms <= 0) return "—";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

function formatTotalMs(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours} h ${String(minutes).padStart(2, "0")} min`;
  if (minutes > 0) return `${minutes} min ${String(seconds).padStart(2, "0")} s`;
  return `${seconds} s`;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

/**
 * Enum Prisma `RepeatMode` = NONE | LOOP | REPEAT_ONE (schema.prisma:401).
 * « ONCE » n'existe pas en base : le badge affichait « Aucune » pour une
 * playlist réglée sur REPEAT_ONE.
 */
function getRepeatLabel(mode?: string): string {
  return mode === "LOOP"
    ? "Boucle"
    : mode === "REPEAT_ONE"
      ? "Une fois"
      : "Aucune";
}

// ─── Lecture des dimensions (le serveur ne décode aucun fichier) ──────────────

const EMPTY_DIMENSIONS: Dimensions = { width: null, height: null };

function readImageDimensions(file: File): Promise<Dimensions> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    let settled = false;

    const finish = (dimensions: Dimensions) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(dimensions);
    };

    const timer = window.setTimeout(
      () => finish(EMPTY_DIMENSIONS),
      DIMENSION_PROBE_TIMEOUT_MS,
    );

    image.onload = () => {
      window.clearTimeout(timer);
      finish({
        width: toPositiveNumber(image.naturalWidth),
        height: toPositiveNumber(image.naturalHeight),
      });
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      finish(EMPTY_DIMENSIONS);
    };

    image.src = objectUrl;
  });
}

function readVideoDimensions(file: File): Promise<Dimensions> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;

    const finish = (dimensions: Dimensions) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute("src");
      resolve(dimensions);
    };

    const timer = window.setTimeout(
      () => finish(EMPTY_DIMENSIONS),
      DIMENSION_PROBE_TIMEOUT_MS,
    );

    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish({
        width: toPositiveNumber(video.videoWidth),
        height: toPositiveNumber(video.videoHeight),
      });
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      finish(EMPTY_DIMENSIONS);
    };

    video.src = objectUrl;
  });
}

/**
 * Dimensions réelles du fichier, lues dans le navigateur. Le serveur ne décode
 * pas les fichiers : sans ces valeurs, `Media.width/height` restent nuls et la
 * TV doit deviner l'orientation à la lecture. En cas d'échec → null/null, ce que
 * le serveur interprète comme « dimension inconnue » (jamais une valeur fausse).
 */
async function readFileDimensions(file: File): Promise<Dimensions> {
  const kind = guessKind(file.name, file.type);
  try {
    if (kind === "IMAGE") return await readImageDimensions(file);
    if (kind === "VIDEO") return await readVideoDimensions(file);
  } catch {
    return EMPTY_DIMENSIONS;
  }
  return EMPTY_DIMENSIONS;
}

// ─── Construction de l'état depuis la réponse serveur ─────────────────────────

function buildRows(items: any[] | undefined): MediaRow[] {
  const list = Array.isArray(items) ? items : [];

  const decorated = list.map((item, index) => {
    const media = item?.media ?? {};
    const filename: string =
      typeof media?.filename === "string" ? media.filename : "";
    const kind = guessKind(filename, media?.mimeType ?? media?.type);
    const rawOrder = Number(item?.order);

    const row: MediaRow = {
      itemId: typeof item?.id === "string" ? item.id : undefined,
      mediaId: typeof media?.id === "string" ? media.id : "",
      filename,
      title: buildTitle(media, kind),
      url: typeof media?.s3Url === "string" ? media.s3Url : undefined,
      kind,
      // Priorité à la durée de l'item : c'est celle que l'écran applique
      // (`item.duration ?? item.media.duration`) et celle qu'écrit le réglage
      // de durée. Lire uniquement `media.duration` affichait la valeur globale
      // du fichier, donc autre chose que ce qui est réellement diffusé.
      durationMs:
        toPositiveNumber(item?.duration) ?? toPositiveNumber(media?.duration),
      orientation: normalizeOrientation(item?.orientation),
      width: toPositiveNumber(media?.width),
      height: toPositiveNumber(media?.height),
      // Sans `order` côté API, l'ordre de la réponse fait foi.
      order: Number.isFinite(rawOrder) ? rawOrder : index + 1,
    };

    return { row, index };
  });

  return decorated
    .filter((entry) => entry.row.mediaId)
    .sort((a, b) => a.row.order - b.row.order || a.index - b.index)
    .map((entry) => entry.row);
}

/**
 * Reprojette l'ordre affiché (modifié localement, pas encore enregistré) sur les
 * lignes fraîchement relues. Sans cela, tout rafraîchissement silencieux
 * (bascule d'un écran, retrait d'un écran…) écraserait sans avertir un
 * réordonnancement en cours de saisie.
 */
function mergePendingOrder(current: MediaRow[], fresh: MediaRow[]): MediaRow[] {
  const byId = new Map(fresh.map((row) => [row.mediaId, row]));
  const merged: MediaRow[] = [];

  current.forEach((row) => {
    const updated = byId.get(row.mediaId);
    if (updated) {
      merged.push(updated);
      byId.delete(row.mediaId);
    }
  });

  // Médias apparus côté serveur depuis : ajoutés à la fin, dans l'ordre reçu.
  byId.forEach((row) => merged.push(row));

  return merged;
}

function buildScreens(data: PlaylistDetailData | null): AssignedScreen[] {
  const links: any[] = Array.isArray(data?.televisions)
    ? (data?.televisions as any[])
    : [];
  const queue: any[] = Array.isArray(data?.queueItems)
    ? (data?.queueItems as any[])
    : [];

  const positionByTv = new Map<string, number>();
  queue.forEach((entry: any) => {
    if (typeof entry?.televisionId === "string") {
      positionByTv.set(entry.televisionId, Number(entry.position));
    }
  });

  return links
    .map((link: any, index: number) => {
      const televisionId: string =
        link?.televisionId ?? link?.television?.id ?? "";
      const position = positionByTv.get(televisionId);

      return {
        linkId: link?.id ?? `${televisionId}-${index}`,
        televisionId,
        name: link?.television?.name ?? "Écran sans nom",
        isActive: Boolean(link?.isActive),
        priority: Number(link?.priority) || 0,
        position: Number.isFinite(position as number)
          ? (position as number)
          : null,
      };
    })
    .filter((screen) => screen.televisionId);
}

// ─── Sous-composants génériques ───────────────────────────────────────────────

function SectionCard({
  icon: Icon,
  title,
  iconClass = "text-primary",
  bgClass = "bg-primary/10",
  action,
  children,
}: {
  icon: ElementType;
  title: string;
  iconClass?: string;
  bgClass?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-lg flex-shrink-0",
              bgClass,
            )}
          >
            <Icon className={cn("h-4 w-4", iconClass)} />
          </div>
          <h3 className="font-semibold text-sm truncate">{title}</h3>
        </div>
        {action && <div className="flex items-center gap-2">{action}</div>}
      </div>
      {children}
    </div>
  );
}

function StatChip({
  icon: Icon,
  label,
  value,
  iconClass = "text-primary",
  bgClass = "bg-primary/10",
}: {
  icon: ElementType;
  label: string;
  value: string;
  iconClass?: string;
  bgClass?: string;
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl border bg-muted/30 px-3 py-2">
      <div
        className={cn(
          "flex h-8 w-8 items-center justify-center rounded-lg flex-shrink-0",
          bgClass,
        )}
      >
        <Icon className={cn("h-4 w-4", iconClass)} />
      </div>
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        <p className="text-sm font-semibold truncate">{value}</p>
      </div>
    </div>
  );
}

function MediaThumb({
  row,
  onPreview,
}: {
  row: MediaRow;
  onPreview: () => void;
}) {
  const src = mediaSrc(row.url);

  return (
    <button
      type="button"
      onClick={onPreview}
      title="Prévisualiser"
      className="group relative h-16 w-16 flex-shrink-0 overflow-hidden rounded-lg border bg-muted"
    >
      {src ? (
        row.kind === "VIDEO" ? (
          <video
            src={src}
            muted
            playsInline
            preload="metadata"
            className="h-full w-full object-cover"
          />
        ) : (
          <img
            src={src}
            alt={row.title}
            className="h-full w-full object-cover"
          />
        )
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          {row.kind === "VIDEO" ? (
            <Video className="h-5 w-5 text-muted-foreground" />
          ) : (
            <ImageIcon className="h-5 w-5 text-muted-foreground" />
          )}
        </div>
      )}

      {row.kind === "VIDEO" && (
        <span className="absolute inset-0 flex items-center justify-center bg-black/30">
          <Play className="h-4 w-4 fill-white text-white" />
        </span>
      )}

      <span className="absolute inset-0 hidden items-center justify-center bg-black/45 group-hover:flex">
        <Eye className="h-4 w-4 text-white" />
      </span>
    </button>
  );
}

// ─── Dialogue : durée d'affichage ─────────────────────────────────────────────

function DurationDialog({
  row,
  open,
  onOpenChange,
  onSubmit,
}: {
  row: MediaRow | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSubmit: (row: MediaRow, durationMs: number) => Promise<boolean>;
}) {
  const [seconds, setSeconds] = useState("10");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && row) {
      const current =
        row.durationMs && row.durationMs > 0
          ? Math.round(row.durationMs / 1000)
          : 10;
      setSeconds(String(current));
    }
  }, [open, row]);

  const parsedSeconds = Number(seconds.replace(",", "."));
  const durationMs = Math.round(parsedSeconds * 1000);
  const isValid =
    Number.isFinite(parsedSeconds) &&
    durationMs >= MIN_DURATION_MS &&
    durationMs <= MAX_DURATION_MS;

  const handleSave = async () => {
    if (!row) return;
    if (!isValid) {
      toast.error(
        `La durée doit être comprise entre ${MIN_DURATION_MS / 1000} s et ${
          MAX_DURATION_MS / 1000
        } s`,
      );
      return;
    }
    setSaving(true);
    try {
      const ok = await onSubmit(row, durationMs);
      if (ok) onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  if (!row) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <DialogTitle className="flex items-center gap-2.5 text-base">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/10">
              <Clock className="h-4 w-4 text-blue-500" />
            </div>
            Durée d'affichage
          </DialogTitle>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={saving || !isValid}
            className="bg-emerald-600 hover:bg-emerald-700 text-white h-8 px-3"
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

        <div className="px-5 py-5 space-y-5">
          <div className="flex items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 p-3">
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-violet-500/10">
              {row.kind === "VIDEO" ? (
                <Video className="h-4 w-4 text-violet-500" />
              ) : (
                <ImageIcon className="h-4 w-4 text-violet-500" />
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{row.title}</p>
              <p className="text-xs text-muted-foreground">
                Durée actuelle : {formatDurationMs(row.durationMs)}
              </p>
            </div>
          </div>

          <SectionCard
            icon={Clock}
            title="Valeurs rapides"
            iconClass="text-blue-500"
            bgClass="bg-blue-500/10"
          >
            <div className="flex flex-wrap gap-2">
              {QUICK_DURATIONS_S.map((value) => {
                const active = Number(seconds) === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setSeconds(String(value))}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-xs font-semibold transition-all",
                      active
                        ? "border-primary/30 bg-primary/10 text-primary"
                        : "border-border bg-muted text-muted-foreground hover:border-primary/20 hover:bg-accent",
                    )}
                  >
                    {value} s
                  </button>
                );
              })}
            </div>
          </SectionCard>

          <Separator />

          <div className="space-y-1.5">
            <Label className="text-xs uppercase tracking-wide text-muted-foreground">
              Durée personnalisée (en secondes)
            </Label>
            <Input
              type="number"
              min={MIN_DURATION_MS / 1000}
              max={MAX_DURATION_MS / 1000}
              step={1}
              value={seconds}
              onChange={(e) => setSeconds(e.target.value)}
            />
            <p
              className={cn(
                "text-xs",
                isValid ? "text-muted-foreground" : "text-destructive",
              )}
            >
              Entre {MIN_DURATION_MS / 1000} s et {MAX_DURATION_MS / 1000} s
              (10 minutes), limites imposées par le serveur.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Dialogue : orientation ───────────────────────────────────────────────────

function OrientationDialog({
  row,
  open,
  onOpenChange,
  onSubmit,
}: {
  row: MediaRow | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSubmit: (row: MediaRow, orientation: MediaOrientation) => Promise<boolean>;
}) {
  const [choice, setChoice] = useState<MediaOrientation>("AUTO");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && row) setChoice(row.orientation);
  }, [open, row]);

  const handleSave = async () => {
    if (!row) return;
    setSaving(true);
    try {
      const ok = await onSubmit(row, choice);
      if (ok) onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  if (!row) return null;

  const realOrientation =
    row.width && row.height
      ? row.height > row.width
        ? "portrait"
        : "paysage"
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <DialogTitle className="flex items-center gap-2.5 text-base">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500/10">
              <Monitor className="h-4 w-4 text-orange-500" />
            </div>
            Orientation à l'écran
          </DialogTitle>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={saving}
            className="bg-emerald-600 hover:bg-emerald-700 text-white h-8 px-3"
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

        <div className="px-5 py-5 space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl border bg-muted/30 p-3">
            <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">
              {ORIENTATION_EXPLANATION}
            </p>
          </div>

          <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
            <p className="truncate text-sm font-semibold">{row.title}</p>
            <p className="text-xs text-muted-foreground">
              {row.width && row.height
                ? `Fichier ${row.width}×${row.height} px (${realOrientation})`
                : "Dimensions du fichier inconnues : la TV devra les déduire à la lecture."}
            </p>
          </div>

          <div className="space-y-2">
            {ORIENTATION_OPTIONS.map((option) => {
              const Icon = option.icon;
              const active = choice === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setChoice(option.value)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-all",
                    active
                      ? "border-primary/50 bg-primary/5"
                      : "border-border hover:border-primary/30 hover:bg-accent/50",
                  )}
                >
                  <div
                    className={cn(
                      "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border",
                      active
                        ? "border-primary/20 bg-primary/10"
                        : "border-border bg-muted",
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4",
                        active ? "text-primary" : "text-muted-foreground",
                      )}
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{option.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {option.help}
                    </p>
                  </div>
                  {active && (
                    <Check className="ml-auto h-4 w-4 flex-shrink-0 text-primary" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Dialogue : prévisualisation ──────────────────────────────────────────────

function PreviewDialog({
  row,
  open,
  onOpenChange,
}: {
  row: MediaRow | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  if (!row) return null;
  const src = mediaSrc(row.url);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl p-0 gap-0 overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
          <DialogTitle className="flex min-w-0 items-center gap-2.5 text-base">
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-violet-500/10">
              {row.kind === "VIDEO" ? (
                <Video className="h-4 w-4 text-violet-500" />
              ) : (
                <ImageIcon className="h-4 w-4 text-violet-500" />
              )}
            </div>
            <span className="truncate">{row.title}</span>
          </DialogTitle>
          <Badge variant="secondary" className="flex-shrink-0 text-xs">
            {formatDurationMs(row.durationMs)}
          </Badge>
        </div>

        <div className="flex max-h-[70vh] items-center justify-center bg-black">
          {!src ? (
            <p className="py-16 text-sm text-muted-foreground">
              Aucun fichier à afficher
            </p>
          ) : row.kind === "VIDEO" ? (
            <video
              src={src}
              controls
              autoPlay
              className="max-h-[70vh] w-full object-contain"
            />
          ) : (
            <img
              src={src}
              alt={row.title}
              className="max-h-[70vh] w-full object-contain"
            />
          )}
        </div>

        <div className="border-t px-5 py-3 text-xs text-muted-foreground">
          {row.filename || "—"}
          {row.width && row.height ? ` · ${row.width}×${row.height} px` : ""}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Composant principal ──────────────────────────────────────────────────────

/** Page de détail d'une playlist : médias ordonnés, ajout, écrans assignés. */
export function PlaylistDetail() {
  const { playlistId } = useParams<{ playlistId: string }>();

  const [playlist, setPlaylist] = useState<PlaylistDetailData | null>(null);
  const [rows, setRows] = useState<MediaRow[]>([]);
  const [savedRows, setSavedRows] = useState<MediaRow[]>([]);
  const [screens, setScreens] = useState<AssignedScreen[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [orderDirty, setOrderDirty] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);

  const [durationTarget, setDurationTarget] = useState<MediaRow | null>(null);
  const [orientationTarget, setOrientationTarget] = useState<MediaRow | null>(
    null,
  );
  const [previewTarget, setPreviewTarget] = useState<MediaRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [unassignTarget, setUnassignTarget] = useState<AssignedScreen | null>(
    null,
  );
  const [unassigning, setUnassigning] = useState(false);
  const [togglingScreenId, setTogglingScreenId] = useState<string | null>(null);

  const [pending, setPending] = useState<PendingFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const pendingRef = useRef<PendingFile[]>([]);
  const pendingCounter = useRef(0);

  // Lu depuis `load`, qui ne doit pas dépendre de `orderDirty` (sa référence
  // sert de dépendance à l'effet de chargement : la faire changer relancerait
  // une requête à chaque modification de l'ordre).
  const orderDirtyRef = useRef(false);

  useEffect(() => {
    orderDirtyRef.current = orderDirty;
  }, [orderDirty]);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  // Les URLs d'aperçu (createObjectURL) fuiraient sans révocation au démontage.
  useEffect(() => {
    return () => {
      pendingRef.current.forEach((item) =>
        URL.revokeObjectURL(item.previewUrl),
      );
    };
  }, []);

  // ── Chargement ─────────────────────────────────────────────────────────────

  const load = useCallback(
    async (silent = false) => {
      if (!playlistId) {
        setLoading(false);
        setLoadError("Identifiant de playlist manquant dans l'URL");
        return;
      }

      if (silent) setRefreshing(true);
      else setLoading(true);

      try {
        const { data } = await api.get(`/playlists/${playlistId}`);

        // `findUnique` renvoie 200 avec un corps nul quand l'id est inconnu.
        if (!data || !data.id) {
          setPlaylist(null);
          setRows([]);
          setSavedRows([]);
          setScreens([]);
          setLoadError("Playlist introuvable");
          return;
        }

        const built = buildRows(data.items);
        setPlaylist(data);
        setSavedRows(built);
        setScreens(buildScreens(data));
        setLoadError(null);

        if (silent && orderDirtyRef.current) {
          // Relecture en arrière-plan alors que l'utilisateur a un ordre non
          // enregistré : on conserve son ordre (et le bouton « Enregistrer
          // l'ordre ») au lieu de le perdre silencieusement.
          setRows((current) => mergePendingOrder(current, built));
        } else {
          setRows(built);
          setOrderDirty(false);
        }
      } catch (error: any) {
        const message = getErrorMessage(
          error,
          "Impossible de charger la playlist",
        );
        setLoadError(message);
        toast.error(message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [playlistId],
  );

  useEffect(() => {
    load();
  }, [load]);

  // ── Mise à jour locale d'une ligne (état affiché + référence de repli) ──────

  const patchRow = useCallback((mediaId: string, patch: Partial<MediaRow>) => {
    const apply = (list: MediaRow[]) =>
      list.map((row) => (row.mediaId === mediaId ? { ...row, ...patch } : row));
    setRows(apply);
    setSavedRows(apply);
  }, []);

  const dropRow = useCallback((mediaId: string) => {
    const apply = (list: MediaRow[]) =>
      list.filter((row) => row.mediaId !== mediaId);
    setRows(apply);
    setSavedRows(apply);
  }, []);

  // ── Réordonnancement ───────────────────────────────────────────────────────

  const moveRow = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    setRows((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const swap = next[index];
      next[index] = next[target];
      next[target] = swap;
      return next;
    });
    setOrderDirty(true);
  };

  const cancelOrder = () => {
    setRows(savedRows);
    setOrderDirty(false);
  };

  const saveOrder = async () => {
    if (!playlistId) return;

    // Mise à jour optimiste : `rows` est déjà l'ordre affiché. En cas d'échec on
    // revient à `savedRows`, dernier ordre confirmé par le serveur.
    const rollback = savedRows;
    const payload = rows.map((row, index) => ({
      mediaId: row.mediaId,
      order: index + 1,
    }));

    setSavingOrder(true);
    try {
      await api.patch(`/playlists/${playlistId}/reorder`, payload);
      const confirmed = rows.map((row, index) => ({
        ...row,
        order: index + 1,
      }));
      setRows(confirmed);
      setSavedRows(confirmed);
      setOrderDirty(false);
      toast.success("Nouvel ordre enregistré");
    } catch (error: any) {
      setRows(rollback);
      setOrderDirty(false);
      toast.error(
        getErrorMessage(error, "Impossible d'enregistrer le nouvel ordre"),
      );
    } finally {
      setSavingOrder(false);
    }
  };

  // ── Durée ──────────────────────────────────────────────────────────────────

  const submitDuration = async (row: MediaRow, durationMs: number) => {
    if (!playlistId) return false;

    const previous = row.durationMs;
    patchRow(row.mediaId, { durationMs });

    try {
      await api.patch(
        `/playlists/${playlistId}/media/${row.mediaId}/duration`,
        { duration: durationMs },
      );
      toast.success(`Durée réglée sur ${formatDurationMs(durationMs)}`);
      return true;
    } catch (error: any) {
      patchRow(row.mediaId, { durationMs: previous });
      toast.error(
        getErrorMessage(error, "Impossible de mettre à jour la durée"),
      );
      return false;
    }
  };

  // ── Orientation ────────────────────────────────────────────────────────────

  const submitOrientation = async (
    row: MediaRow,
    orientation: MediaOrientation,
  ) => {
    if (!playlistId) return false;

    const previous = row.orientation;
    patchRow(row.mediaId, { orientation });

    try {
      // Le serveur notifie lui-même les TVs concernées
      // ("tv-media-orientation-updated") : rien à émettre ici.
      await api.patch(
        `/playlists/${playlistId}/media/${row.mediaId}/orientation`,
        { orientation },
      );
      toast.success("Orientation mise à jour");
      return true;
    } catch (error: any) {
      patchRow(row.mediaId, { orientation: previous });
      toast.error(
        getErrorMessage(error, "Impossible de mettre à jour l'orientation"),
      );
      return false;
    }
  };

  // ── Suppression d'un média ─────────────────────────────────────────────────

  const confirmDeleteMedia = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/playlists/media/${deleteTarget.mediaId}`);
      dropRow(deleteTarget.mediaId);
      toast.success("Média supprimé");
      setDeleteTarget(null);
    } catch (error: any) {
      toast.error(
        getErrorMessage(error, "Impossible de supprimer le média"),
      );
    } finally {
      setDeleting(false);
    }
  };

  // ── Écrans assignés ────────────────────────────────────────────────────────

  const toggleScreen = async (screen: AssignedScreen) => {
    if (!playlistId) return;
    const nextState = !screen.isActive;

    setTogglingScreenId(screen.televisionId);
    setScreens((prev) =>
      prev.map((item) =>
        item.televisionId === screen.televisionId
          ? { ...item, isActive: nextState }
          : item,
      ),
    );

    try {
      await api.patch(
        `/playlists/${playlistId}/televisionId/${screen.televisionId}/status`,
        { isActive: nextState },
      );
      toast.success(
        nextState
          ? `Diffusion activée sur ${screen.name}`
          : `Diffusion désactivée sur ${screen.name}`,
      );
      // Le serveur touche aussi la file d'attente de l'écran (et le statut
      // global de la playlist) : on relit pour afficher l'état réel.
      await load(true);
    } catch (error: any) {
      setScreens((prev) =>
        prev.map((item) =>
          item.televisionId === screen.televisionId
            ? { ...item, isActive: screen.isActive }
            : item,
        ),
      );
      toast.error(
        getErrorMessage(error, "Impossible de mettre à jour cet écran"),
      );
    } finally {
      setTogglingScreenId(null);
    }
  };

  const confirmUnassign = async () => {
    if (!playlistId || !unassignTarget) return;
    setUnassigning(true);
    try {
      await api.delete(
        `/playlists/${playlistId}/unassign-tv/${unassignTarget.televisionId}`,
      );
      setScreens((prev) =>
        prev.filter(
          (item) => item.televisionId !== unassignTarget.televisionId,
        ),
      );
      toast.success(`${unassignTarget.name} retiré de la playlist`);
      setUnassignTarget(null);
      await load(true);
    } catch (error: any) {
      toast.error(getErrorMessage(error, "Impossible de retirer cet écran"));
    } finally {
      setUnassigning(false);
    }
  };

  // ── Ajout de médias ────────────────────────────────────────────────────────

  const handleDrop = (accepted: File[], rejectedCount: number) => {
    if (rejectedCount > 0) {
      toast.error(
        `${rejectedCount} fichier${rejectedCount > 1 ? "s" : ""} ignoré${
          rejectedCount > 1 ? "s" : ""
        } : seules les images et les vidéos sont acceptées`,
      );
    }
    if (accepted.length === 0) return;

    const room = MAX_UPLOAD_FILES - pending.length;
    if (room <= 0) {
      toast.error(
        `Le serveur accepte ${MAX_UPLOAD_FILES} fichiers au maximum par envoi`,
      );
      return;
    }

    const kept = accepted.slice(0, room);
    if (kept.length < accepted.length) {
      toast.error(
        `${accepted.length - kept.length} fichier(s) écarté(s) : le serveur accepte ${MAX_UPLOAD_FILES} fichiers au maximum par envoi`,
      );
    }

    const entries: PendingFile[] = kept.map((file) => {
      pendingCounter.current += 1;
      return {
        id: `pending-${pendingCounter.current}`,
        file,
        previewUrl: URL.createObjectURL(file),
        kind: guessKind(file.name, file.type),
        width: null,
        height: null,
        measuring: true,
      };
    });

    setPending((prev) => [...prev, ...entries]);

    // Dimensions lues dans le navigateur, alignées ensuite sur l'ordre des
    // fichiers dans le FormData.
    entries.forEach((entry) => {
      void readFileDimensions(entry.file).then((dimensions) => {
        setPending((prev) =>
          prev.map((item) =>
            item.id === entry.id
              ? {
                  ...item,
                  width: dimensions.width,
                  height: dimensions.height,
                  measuring: false,
                }
              : item,
          ),
        );
      });
    });
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: { "image/*": [], "video/*": [] },
    multiple: true,
    disabled: uploading,
    onDrop: (accepted, rejected) => handleDrop(accepted, rejected.length),
  });

  const removePending = (id: string) => {
    setPending((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const clearPending = () => {
    setPending((prev) => {
      prev.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      return [];
    });
  };

  const uploadPending = async () => {
    if (!playlistId || pending.length === 0) return;
    if (pending.some((item) => item.measuring)) {
      toast.error("Lecture des dimensions en cours, patientez un instant");
      return;
    }

    const formData = new FormData();
    pending.forEach((item) => {
      formData.append("files", item.file, item.file.name);
    });
    formData.append("playlistId", playlistId);
    // Le serveur ne décode pas les fichiers : sans ce tableau (aligné sur
    // l'ordre des fichiers), Media.width/height restent nuls et la TV doit
    // deviner l'orientation à la lecture.
    formData.append(
      "dimensions",
      JSON.stringify(
        pending.map((item) => ({ width: item.width, height: item.height })),
      ),
    );

    setUploading(true);
    setProgress(0);

    try {
      await api.patch(`/playlists/${playlistId}`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
        // L'instance axios coupe à 10 s : intenable pour un envoi de vidéos.
        timeout: 0,
        onUploadProgress: (event) => {
          const total = event.total ?? 0;
          setProgress(
            total > 0 ? Math.min(100, Math.round((event.loaded * 100) / total)) : 0,
          );
        },
      });

      toast.success(
        `${pending.length} média${pending.length > 1 ? "s" : ""} ajouté${
          pending.length > 1 ? "s" : ""
        }`,
      );
      clearPending();
      await load(true);
    } catch (error: any) {
      const status = error?.response?.status;
      toast.error(
        status === 413
          ? "Fichier trop volumineux pour le serveur. Réduisez la définition ou la durée de la vidéo."
          : getErrorMessage(error, "Impossible d'ajouter les médias"),
      );
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  // ── Dérivés ────────────────────────────────────────────────────────────────

  const totals = useMemo(() => {
    const known = rows.reduce(
      (sum, row) => sum + (row.durationMs ?? 0),
      0,
    );
    const missing = rows.filter((row) => !row.durationMs).length;
    return {
      totalMs: known + missing * FALLBACK_DURATION_MS,
      missing,
      images: rows.filter((row) => row.kind === "IMAGE").length,
      videos: rows.filter((row) => row.kind === "VIDEO").length,
    };
  }, [rows]);

  const activeScreens = screens.filter((screen) => screen.isActive).length;
  const schedules: PlaylistSchedule[] = Array.isArray(playlist?.schedules)
    ? (playlist?.schedules as PlaylistSchedule[])
    : [];

  // ── Rendu ──────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center gap-3">
        <RefreshCw className="h-8 w-8 animate-spin text-primary" />
        <span className="text-muted-foreground">Chargement de la playlist…</span>
      </div>
    );
  }

  if (!playlist) {
    return (
      <div className="space-y-6">
        <Link to="/dashboard/playlists/manage">
          <Button variant="outline" size="sm">
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Retour aux playlists
          </Button>
        </Link>
        <Card className="py-16">
          <div className="space-y-3 text-center">
            <ListMusic className="mx-auto h-12 w-12 text-muted-foreground" />
            <h3 className="text-lg font-semibold">Playlist indisponible</h3>
            <p className="text-sm text-muted-foreground">
              {loadError ?? "Cette playlist n'existe pas ou plus."}
            </p>
            <Button variant="outline" size="sm" onClick={() => load()}>
              <RefreshCw className="mr-1.5 h-4 w-4" />
              Réessayer
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── En-tête ─────────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Link to="/dashboard/playlists/manage" className="flex-shrink-0">
            <Button variant="outline" size="icon" className="h-11 w-11">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-violet-500/10">
            <ListMusic className="h-6 w-6 text-violet-500" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-bold tracking-tight">
                {playlist.name}
              </h1>
              {playlist.isActive ? (
                <Badge className="border border-emerald-200 bg-emerald-500/10 text-xs text-emerald-600 hover:bg-emerald-500/10">
                  <Radio className="mr-1 h-3 w-3" />
                  Active
                </Badge>
              ) : (
                <Badge variant="secondary" className="text-xs">
                  Inactive
                </Badge>
              )}
              {playlist.isDefault && (
                <Badge variant="outline" className="text-xs">
                  Par défaut
                </Badge>
              )}
              {playlist.shuffleMode && (
                <Badge variant="outline" className="gap-1 text-xs">
                  <Shuffle className="h-3 w-3" />
                  Aléatoire
                </Badge>
              )}
              <Badge variant="outline" className="gap-1 text-xs">
                <Repeat className="h-3 w-3" />
                {getRepeatLabel(playlist.repeatMode)}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {playlist.description?.trim()
                ? playlist.description
                : "Aucune description"}
            </p>
          </div>
        </div>

        <div className="flex flex-shrink-0 items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => load(true)}
            disabled={refreshing}
          >
            <RefreshCw
              className={cn("mr-1.5 h-4 w-4", refreshing && "animate-spin")}
            />
            Actualiser
          </Button>
        </div>
      </div>

      {/* ── Statistiques ────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatChip
          icon={ImageIcon}
          label="Médias"
          value={`${rows.length} (${totals.images} img · ${totals.videos} vidéo${
            totals.videos > 1 ? "s" : ""
          })`}
          iconClass="text-orange-500"
          bgClass="bg-orange-500/10"
        />
        <StatChip
          icon={Clock}
          label="Durée totale"
          value={rows.length > 0 ? formatTotalMs(totals.totalMs) : "—"}
          iconClass="text-blue-500"
          bgClass="bg-blue-500/10"
        />
        <StatChip
          icon={Tv}
          label="Écrans assignés"
          value={`${screens.length} (${activeScreens} actif${
            activeScreens > 1 ? "s" : ""
          })`}
          iconClass="text-purple-500"
          bgClass="bg-purple-500/10"
        />
        <StatChip
          icon={Calendar}
          label="Programmations"
          value={`${schedules.length}`}
          iconClass="text-emerald-500"
          bgClass="bg-emerald-500/10"
        />
      </div>
      {totals.missing > 0 && (
        <p className="-mt-3 text-xs text-muted-foreground">
          {totals.missing} média{totals.missing > 1 ? "s" : ""} sans durée
          définie {totals.missing > 1 ? "sont comptés" : "est compté"} pour{" "}
          {FALLBACK_DURATION_MS / 1000} s dans le total.
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        {/* ── Colonne médias ───────────────────────────────────────────── */}
        <Card className="xl:col-span-2">
          <CardContent className="space-y-4 pt-6">
            <SectionCard
              icon={ListMusic}
              title={`Médias de la playlist (${rows.length})`}
              iconClass="text-violet-500"
              bgClass="bg-violet-500/10"
              action={
                orderDirty ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8"
                      onClick={cancelOrder}
                      disabled={savingOrder}
                    >
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                      Annuler
                    </Button>
                    <Button
                      size="sm"
                      className="h-8 bg-emerald-600 text-white hover:bg-emerald-700"
                      onClick={saveOrder}
                      disabled={savingOrder}
                    >
                      {savingOrder ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Enregistrer l'ordre
                    </Button>
                  </>
                ) : null
              }
            >
              <div className="flex items-start gap-2.5 rounded-xl border bg-muted/30 p-3">
                <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">
                  {ORIENTATION_EXPLANATION}
                </p>
              </div>

              {rows.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed py-12 text-muted-foreground">
                  <ImageIcon className="h-8 w-8" />
                  <p className="text-sm font-medium">Aucun média</p>
                  <p className="text-xs">
                    Déposez des images ou des vidéos dans l'encart « Ajouter des
                    médias ».
                  </p>
                </div>
              ) : (
                <ScrollArea className="max-h-[640px] pr-3">
                  <div className="space-y-2">
                    {rows.map((row, index) => {
                      const orientationOption =
                        ORIENTATION_OPTIONS.find(
                          (option) => option.value === row.orientation,
                        ) ?? ORIENTATION_OPTIONS[0];
                      const OrientationIcon = orientationOption.icon;

                      return (
                        <div
                          key={row.itemId ?? row.mediaId}
                          className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3"
                        >
                          <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-bold text-muted-foreground">
                            {index + 1}
                          </span>

                          <MediaThumb
                            row={row}
                            onPreview={() => setPreviewTarget(row)}
                          />

                          <div className="min-w-[160px] flex-1">
                            <p className="truncate text-sm font-semibold">
                              {row.title}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <Badge
                                className={cn(
                                  "gap-1 border text-xs",
                                  row.kind === "VIDEO"
                                    ? "border-purple-200 bg-purple-500/10 text-purple-600 hover:bg-purple-500/10"
                                    : "border-blue-200 bg-blue-500/10 text-blue-600 hover:bg-blue-500/10",
                                )}
                              >
                                {row.kind === "VIDEO" ? (
                                  <Video className="h-3 w-3" />
                                ) : (
                                  <ImageIcon className="h-3 w-3" />
                                )}
                                {kindLabel(row.kind)}
                              </Badge>
                              {row.width && row.height && (
                                <span className="text-xs text-muted-foreground">
                                  {row.width}×{row.height} px
                                </span>
                              )}
                              {row.filename && (
                                <span className="max-w-[220px] truncate text-xs text-muted-foreground">
                                  {row.filename}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-shrink-0 items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs"
                              onClick={() => setDurationTarget(row)}
                              title="Modifier la durée d'affichage"
                            >
                              <Clock className="mr-1.5 h-3.5 w-3.5 text-blue-500" />
                              {formatDurationMs(row.durationMs)}
                            </Button>

                            <Button
                              variant="outline"
                              size="sm"
                              className={cn(
                                "h-8 px-2.5 text-xs",
                                row.orientation !== "AUTO" &&
                                  "border-orange-200 bg-orange-500/10 text-orange-600",
                              )}
                              onClick={() => setOrientationTarget(row)}
                              title="Modifier l'orientation"
                            >
                              <OrientationIcon className="mr-1.5 h-3.5 w-3.5" />
                              {orientationOption.label}
                            </Button>

                            <div className="flex flex-col">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-4 w-7"
                                onClick={() => moveRow(index, -1)}
                                disabled={index === 0 || savingOrder}
                                title="Monter"
                              >
                                <ChevronUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-4 w-7"
                                onClick={() => moveRow(index, 1)}
                                disabled={
                                  index === rows.length - 1 || savingOrder
                                }
                                title="Descendre"
                              >
                                <ChevronDown className="h-3.5 w-3.5" />
                              </Button>
                            </div>

                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              onClick={() => setDeleteTarget(row)}
                              title="Supprimer le média"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </ScrollArea>
              )}

              {orderDirty && (
                <p className="text-xs text-amber-600">
                  Ordre modifié localement — cliquez sur « Enregistrer l'ordre »
                  pour l'appliquer aux écrans.
                </p>
              )}
            </SectionCard>
          </CardContent>
        </Card>

        {/* ── Colonne latérale ─────────────────────────────────────────── */}
        <div className="space-y-6">
          {/* Ajout de médias */}
          <Card>
            <CardContent className="space-y-4 pt-6">
              <SectionCard
                icon={Upload}
                title="Ajouter des médias"
                iconClass="text-emerald-500"
                bgClass="bg-emerald-500/10"
              >
                <div
                  {...getRootProps()}
                  className={cn(
                    "cursor-pointer rounded-xl border border-dashed p-6 text-center transition-colors",
                    isDragActive
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/40 hover:bg-accent/40",
                    uploading && "pointer-events-none opacity-60",
                  )}
                >
                  <input {...getInputProps()} />
                  <Upload className="mx-auto h-7 w-7 text-muted-foreground" />
                  <p className="mt-2 text-sm font-semibold">
                    {isDragActive
                      ? "Déposez les fichiers ici"
                      : "Glissez-déposez vos images et vidéos"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    ou cliquez pour parcourir — {MAX_UPLOAD_FILES} fichiers
                    maximum par envoi
                  </p>
                </div>

                {pending.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        À envoyer ({pending.length}/{MAX_UPLOAD_FILES})
                      </p>
                      <button
                        type="button"
                        onClick={clearPending}
                        disabled={uploading}
                        className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
                      >
                        Tout retirer
                      </button>
                    </div>

                    <ScrollArea className="max-h-64 pr-3">
                      <div className="space-y-2">
                        {pending.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center gap-2.5 rounded-xl border bg-muted/30 p-2"
                          >
                            <div className="relative h-10 w-10 flex-shrink-0 overflow-hidden rounded-lg border bg-muted">
                              {item.kind === "VIDEO" ? (
                                <video
                                  src={item.previewUrl}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <img
                                  src={item.previewUrl}
                                  alt={item.file.name}
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold">
                                {item.file.name}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {formatFileSize(item.file.size)} ·{" "}
                                {item.measuring
                                  ? "lecture des dimensions…"
                                  : item.width && item.height
                                    ? `${item.width}×${item.height} px`
                                    : "dimensions inconnues"}
                              </p>
                            </div>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 flex-shrink-0"
                              onClick={() => removePending(item.id)}
                              disabled={uploading}
                              title="Retirer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </ScrollArea>

                    {uploading && (
                      <div className="space-y-1.5">
                        <Progress value={progress} />
                        <p className="text-xs text-muted-foreground">
                          Envoi en cours… {progress}%
                        </p>
                      </div>
                    )}

                    <Button
                      className="w-full bg-emerald-600 text-white hover:bg-emerald-700"
                      onClick={uploadPending}
                      disabled={uploading}
                    >
                      {uploading ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="mr-1.5 h-4 w-4" />
                      )}
                      {uploading
                        ? "Envoi en cours…"
                        : `Ajouter ${pending.length} fichier${
                            pending.length > 1 ? "s" : ""
                          }`}
                    </Button>
                  </div>
                )}
              </SectionCard>
            </CardContent>
          </Card>

          {/* Écrans assignés */}
          <Card>
            <CardContent className="space-y-4 pt-6">
              <SectionCard
                icon={Tv}
                title={`Écrans assignés (${screens.length})`}
                iconClass="text-purple-500"
                bgClass="bg-purple-500/10"
              >
                <div className="flex items-start gap-2.5 rounded-xl border bg-muted/30 p-3">
                  <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
                  <p className="text-xs text-muted-foreground">
                    L'interrupteur active ou coupe la diffusion de cette playlist
                    pour cet écran uniquement : les autres écrans assignés
                    gardent leur propre réglage.
                  </p>
                </div>

                {screens.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed py-8 text-muted-foreground">
                    <Monitor className="h-7 w-7" />
                    <p className="text-sm font-medium">Aucun écran assigné</p>
                    <p className="px-4 text-center text-xs">
                      Assignez des écrans depuis la liste des playlists.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {screens.map((screen) => (
                      <div
                        key={screen.linkId}
                        className="flex items-center gap-3 rounded-xl border bg-muted/30 p-3"
                      >
                        <div
                          className={cn(
                            "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border",
                            screen.isActive
                              ? "border-emerald-500/20 bg-emerald-500/10"
                              : "border-border bg-muted",
                          )}
                        >
                          <Monitor
                            className={cn(
                              "h-4 w-4",
                              screen.isActive
                                ? "text-emerald-500"
                                : "text-muted-foreground",
                            )}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">
                            {screen.name}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                "text-xs font-medium",
                                screen.isActive
                                  ? "text-emerald-600"
                                  : "text-muted-foreground",
                              )}
                            >
                              {screen.isActive ? "Diffusion active" : "En pause"}
                            </span>
                            {screen.position !== null && (
                              <Badge
                                variant="outline"
                                className="h-5 px-1.5 text-[10px]"
                              >
                                File #{screen.position + 1}
                              </Badge>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-shrink-0 items-center gap-1.5">
                          {togglingScreenId === screen.televisionId ? (
                            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                          ) : (
                            <Switch
                              checked={screen.isActive}
                              onCheckedChange={() => toggleScreen(screen)}
                            />
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                            onClick={() => setUnassignTarget(screen)}
                            title="Retirer cet écran"
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            </CardContent>
          </Card>

          {/* Programmations (lecture seule) */}
          {schedules.length > 0 && (
            <Card>
              <CardContent className="space-y-4 pt-6">
                <SectionCard
                  icon={Calendar}
                  title={`Programmations (${schedules.length})`}
                  iconClass="text-emerald-500"
                  bgClass="bg-emerald-500/10"
                >
                  <div className="space-y-2">
                    {schedules.map((schedule) => (
                      <div
                        key={schedule.id}
                        className="rounded-xl border bg-muted/30 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold">
                            {schedule.title || "Programmation"}
                          </p>
                          {schedule.isActive ? (
                            <Badge className="border border-emerald-200 bg-emerald-500/10 text-xs text-emerald-600 hover:bg-emerald-500/10">
                              Active
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="text-xs">
                              Inactive
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Clock className="h-3 w-3" />
                          {schedule.startTime ?? "—"} → {schedule.endTime ?? "—"}
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {DAY_LABELS.map((label, day) => {
                            const on = (schedule.daysOfWeek ?? []).includes(day);
                            return (
                              <span
                                key={label}
                                className={cn(
                                  "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                                  on
                                    ? "bg-primary/10 text-primary"
                                    : "bg-muted text-muted-foreground",
                                )}
                              >
                                {label}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </SectionCard>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* ── Dialogues ───────────────────────────────────────────────────── */}
      <DurationDialog
        row={durationTarget}
        open={Boolean(durationTarget)}
        onOpenChange={(open) => {
          if (!open) setDurationTarget(null);
        }}
        onSubmit={submitDuration}
      />

      <OrientationDialog
        row={orientationTarget}
        open={Boolean(orientationTarget)}
        onOpenChange={(open) => {
          if (!open) setOrientationTarget(null);
        }}
        onSubmit={submitOrientation}
      />

      <PreviewDialog
        row={previewTarget}
        open={Boolean(previewTarget)}
        onOpenChange={(open) => {
          if (!open) setPreviewTarget(null);
        }}
      />

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer ce média ?</AlertDialogTitle>
            <AlertDialogDescription>
              « {deleteTarget?.title} » sera supprimé définitivement, fichier
              compris, et retiré de toutes les playlists qui l'utilisent. Cette
              action est irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void confirmDeleteMedia();
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Suppression…" : "Supprimer"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(unassignTarget)}
        onOpenChange={(open) => {
          if (!open && !unassigning) setUnassignTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retirer cet écran ?</AlertDialogTitle>
            <AlertDialogDescription>
              La playlist ne sera plus assignée à « {unassignTarget?.name} » et
              sera retirée de sa file d'attente. Les médias, eux, ne sont pas
              supprimés.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={unassigning}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void confirmUnassign();
              }}
              disabled={unassigning}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {unassigning ? "Retrait…" : "Retirer"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default PlaylistDetail;
