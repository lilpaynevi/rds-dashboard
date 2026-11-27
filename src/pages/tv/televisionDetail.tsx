"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ElementType,
  type ReactNode,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bug,
  History,
  Building2,
  CalendarClock,
  Check,
  Clock,
  Copy,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  List,
  ListMusic,
  Loader2,
  Mail,
  MapPin,
  Monitor,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Unlink,
  User,
  Wifi,
  WifiOff,
} from "lucide-react";
import api from "@/scripts/fetch.api";
import { useTvRealtime } from "@/hooks/useTvRealtime";
import { setTvDebug, socket, type TvDebugStatePayload } from "@/scripts/socket";
import {
  ScheduleDialog,
  type ScheduleRecord,
} from "@/components/schedules/ScheduleDialog";
import { WeeklyGrid, formatDays } from "@/components/schedules/WeeklyGrid";
import { TvActivityLog } from "@/components/tv/TvActivityLog";

/* ─── Types ──────────────────────────────────────────────────────────────── */

interface TelevisionOwner {
  id?: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  company?: string | null;
  city?: string | null;
  department?: string | null;
}

interface TelevisionPlaylistLink {
  id?: string;
  playlistId?: string | null;
  isActive?: boolean;
  priority?: number | null;
  playlist?: { id?: string; name?: string | null } | null;
}

interface TelevisionDetailData {
  id: string;
  name?: string | null;
  deviceId?: string | null;
  location?: string | null;
  description?: string | null;
  resolution?: string | null;
  orientation?: string | null;
  status?: string | null;
  volume?: number | null;
  codeConnection?: string | null;
  updatedAt?: string | null;
  lastSeen?: string | null;
  userId?: string | null;
  user?: TelevisionOwner | null;
  playlists?: TelevisionPlaylistLink[];
}

/**
 * Élément de file, tel que renvoyé par `GET /televisions/:tvId/queue`
 * (`TelevisionsService.getQueue`). `id` est l'identifiant du `PlaylistQueueItem`,
 * distinct de `playlistId`.
 */
interface QueueEntry {
  id: string;
  playlistId: string;
  position: number;
  playlist: {
    id: string;
    name?: string | null;
    description?: string | null;
    isActive?: boolean;
  };
  mediaCount: number;
  schedules: ScheduleRecord[];
}

/* ─── Helpers ────────────────────────────────────────────────────────────── */

function readError(error: any, fallback: string): string {
  const message = error?.response?.data?.message;
  if (Array.isArray(message) && message.length > 0) return message.join(" · ");
  if (typeof message === "string" && message) return message;
  if (typeof error?.message === "string" && error.message) return error.message;
  return fallback;
}

const RESOLUTION_LABELS: Record<string, string> = {
  HD_720P: "HD 720p",
  HD_1080P: "Full HD 1080p",
  UHD_4K: "4K Ultra HD",
};

const ORIENTATION_LABELS: Record<string, string> = {
  LANDSCAPE: "Paysage",
  PORTRAIT: "Portrait",
};

const STATUS_LABELS: Record<string, string> = {
  ONLINE: "En ligne",
  OFFLINE: "Hors ligne",
  PLAYING: "En lecture",
  PAUSED: "En pause",
  ERROR: "Erreur",
};

/**
 * Statuts qui signifient « l'écran est joignable ». PLAYING et PAUSED sont des
 * statuts de LECTURE, pas de connexion : un écran qui diffuse est évidemment en
 * ligne. Ne tester que `=== "ONLINE"` affichait « Hors ligne » sur un écran en
 * pleine diffusion, en contradiction avec la tuile « Statut » juste en dessous.
 */
const CONNECTED_STATUSES = new Set(["ONLINE", "PLAYING", "PAUSED"]);

function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("fr-FR");
}

/* ─── Tuile d'information ────────────────────────────────────────────────── */

function InfoTile({
  icon: Icon,
  label,
  value,
  iconClass = "text-primary",
  bgClass = "bg-primary/10",
  mono = false,
  action,
}: {
  icon: ElementType;
  label: string;
  value: ReactNode;
  iconClass?: string;
  bgClass?: string;
  mono?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-muted/30 p-3">
      <div
        className={cn(
          "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg",
          bgClass,
        )}
      >
        <Icon className={cn("h-4 w-4", iconClass)} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        <p
          className={cn(
            "truncate text-sm font-semibold",
            mono && "font-mono tracking-widest",
          )}
        >
          {value}
        </p>
      </div>
      {action}
    </div>
  );
}

/* ─── Page ───────────────────────────────────────────────────────────────── */

/** Page de détail d'un écran : identité, file d'attente, programmation. */
export function TelevisionDetail() {
  const { tvId } = useParams<{ tvId: string }>();
  const navigate = useNavigate();

  const [tv, setTv] = useState<TelevisionDetailData | null>(null);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [myPlaylists, setMyPlaylists] = useState<
    { id: string; name?: string | null }[]
  >([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tvError, setTvError] = useState<string | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  const [reordering, setReordering] = useState(false);
  const [pendingScheduleId, setPendingScheduleId] = useState<string | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  /* Zone sensible : dissociation et suppression de l'écran. */
  const [dissociateOpen, setDissociateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [dissociating, setDissociating] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [queueRemoveTarget, setQueueRemoveTarget] = useState<QueueEntry | null>(
    null,
  );
  const [scheduleDeleteTarget, setScheduleDeleteTarget] =
    useState<ScheduleRecord | null>(null);

  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ScheduleRecord | null>(
    null,
  );

  /* ── Temps réel ── */
  const watchedIds = useMemo(() => (tvId ? [tvId] : []), [tvId]);
  const { statuses, nowPlaying } = useTvRealtime(watchedIds);
  const liveStatus = tvId ? statuses[tvId] : undefined;
  const playing = tvId ? nowPlaying[tvId] : undefined;

  // Le statut temps réel fait foi dès qu'il est connu ; sinon on retombe sur le
  // dernier statut persisté par le serveur.
  const effectiveStatus: string | null = liveStatus ?? tv?.status ?? null;
  const isOnline = !!effectiveStatus && CONNECTED_STATUSES.has(effectiveStatus);

  /* ── Chargements ── */

  const loadTelevision = useCallback(async () => {
    if (!tvId) return;
    try {
      const response = await api.get(`/televisions/${tvId}`, {
        params: { includeUser: "true", includePlaylists: "true" },
      });
      setTv(response.data);
      setTvError(null);
    } catch (error: any) {
      setTvError(readError(error, "Impossible de charger cet écran"));
    }
  }, [tvId]);

  const loadQueue = useCallback(async () => {
    if (!tvId) return;
    try {
      const response = await api.get(`/televisions/${tvId}/queue`);
      setQueue(Array.isArray(response.data) ? response.data : []);
      setQueueError(null);
    } catch (error: any) {
      setQueue([]);
      setQueueError(
        readError(error, "Impossible de charger la file d'attente"),
      );
    }
  }, [tvId]);

  const loadSchedules = useCallback(async () => {
    if (!tvId) return;
    try {
      const response = await api.get(`/schedules/tv/${tvId}`);
      setSchedules(Array.isArray(response.data) ? response.data : []);
      setScheduleError(null);
    } catch (error: any) {
      setSchedules([]);
      setScheduleError(
        readError(error, "Impossible de charger les programmations"),
      );
    }
  }, [tvId]);

  const loadMyPlaylists = useCallback(async () => {
    try {
      const response = await api.get("/playlists/me");
      setMyPlaylists(Array.isArray(response.data) ? response.data : []);
    } catch {
      // Non bloquant : la liste des playlists sert seulement à alimenter le
      // Select de programmation, qui sait se replier sur la file d'attente.
      setMyPlaylists([]);
    }
  }, []);

  const reloadAll = useCallback(async () => {
    await Promise.all([
      loadTelevision(),
      loadQueue(),
      loadSchedules(),
      loadMyPlaylists(),
    ]);
  }, [loadTelevision, loadQueue, loadSchedules, loadMyPlaylists]);

  useEffect(() => {
    if (!tvId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void reloadAll().finally(() => setLoading(false));
  }, [tvId, reloadAll]);

  /**
   * Les événements du serveur sont diffusés dans la room `tv:<id>` que le hook
   * temps réel a déjà rejointe. Cette page ne surveille qu'un seul écran : tout
   * événement reçu la concerne, aucun filtrage n'est nécessaire.
   */
  useEffect(() => {
    if (!tvId) return;
    const onQueueUpdated = () => {
      void loadQueue();
    };
    const onSchedulesUpdated = () => {
      void loadSchedules();
      void loadQueue();
    };

    socket.on("tv-queue-updated", onQueueUpdated);
    socket.on("tv-schedules-updated", onSchedulesUpdated);
    return () => {
      socket.off("tv-queue-updated", onQueueUpdated);
      socket.off("tv-schedules-updated", onSchedulesUpdated);
    };
  }, [tvId, loadQueue, loadSchedules]);

  /**
   * Écran de diagnostic de la TV. `null` tant qu'elle n'a pas répondu : hors
   * ligne, ou sur une version qui ne connaît pas encore le mode debug.
   */
  const [debugEnabled, setDebugEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    if (!tvId) return;
    setDebugEnabled(null);

    const onDebugState = (payload: TvDebugStatePayload) => {
      if (payload?.tvId !== tvId) return;
      setDebugEnabled(!!payload.enabled);
    };

    socket.on("tv-debug-state", onDebugState);
    // La réponse arrive par la room de l'écran, déjà rejointe par useTvRealtime.
    setTvDebug(tvId);
    return () => {
      socket.off("tv-debug-state", onDebugState);
    };
  }, [tvId]);

  const toggleDebug = (enabled: boolean) => {
    if (!tvId) return;
    // Pas de mise à jour optimiste : l'état affiché est celui que la TV confirme.
    setTvDebug(tvId, enabled);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await reloadAll();
    setRefreshing(false);
  };

  /* ── File d'attente ── */

  /**
   * Un seul endpoint pilote la file : `PATCH /playlists/:playlistId/televisionId/:tvId/status`.
   * Il n'accepte qu'une playlist à la fois, donc un déplacement se traduit par
   * une série d'appels — un par playlist dont la position change. Les positions
   * sont renormalisées sur l'index (0..n-1) : rien ne garantit en base qu'elles
   * soient contiguës, et deux positions égales seraient départagées par
   * `createdAt`, donc de façon invisible pour l'utilisateur.
   */
  const persistOrder = async (ordered: QueueEntry[]) => {
    if (!tvId) return;

    const changes = ordered
      .map((entry, index) => ({ entry, position: index }))
      .filter(({ entry, position }) => entry.position !== position);

    if (changes.length === 0) {
      // Rien à écrire, mais l'affichage optimiste doit être resynchronisé.
      await loadQueue();
      return;
    }

    setReordering(true);
    try {
      for (const { entry, position } of changes) {
        await api.patch(
          `/playlists/${entry.playlistId}/televisionId/${tvId}/status`,
          { isActive: true, position },
        );
      }
      toast.success("Ordre de diffusion mis à jour");
    } catch (error: any) {
      toast.error("Réordonnancement interrompu", {
        description: `${readError(
          error,
          "Erreur serveur",
        )} — la playlist doit être assignée à cet écran pour pouvoir être ordonnée.`,
      });
    } finally {
      await loadQueue();
      setReordering(false);
    }
  };

  const moveEntry = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= queue.length) return;

    const next = [...queue];
    const moved = next[index];
    next[index] = next[target];
    next[target] = moved;

    setQueue(next); // retour visuel immédiat, la file est rechargée ensuite
    void persistOrder(next);
  };

  const confirmRemoveFromQueue = async () => {
    const target = queueRemoveTarget;
    setQueueRemoveTarget(null);
    if (!target || !tvId) return;

    try {
      await api.patch(
        `/playlists/${target.playlistId}/televisionId/${tvId}/status`,
        { isActive: false },
      );
      toast.success("Playlist retirée de la file");
    } catch (error: any) {
      toast.error(readError(error, "Impossible de retirer cette playlist"));
    } finally {
      await loadQueue();
      await loadTelevision();
    }
  };

  /* ── Programmations ── */

  const openCreateSchedule = () => {
    setEditingSchedule(null);
    setScheduleDialogOpen(true);
  };

  const openEditSchedule = (schedule: ScheduleRecord | null) => {
    if (!schedule) return;
    setEditingSchedule(schedule);
    setScheduleDialogOpen(true);
  };

  const toggleSchedule = async (schedule: ScheduleRecord) => {
    setPendingScheduleId(schedule.id);
    try {
      const response = await api.patch(`/schedules/${schedule.id}`, {
        isActive: !(schedule.isActive ?? true),
      });
      // `SchedulesService.update` renvoie un objet `Error` sérialisé en `{}`
      // avec un statut 200 quand le planning n'appartient pas à l'utilisateur.
      const data = response?.data;
      if (!data || typeof data !== "object" || !("id" in data)) {
        throw new Error(
          "Modification refusée : cette programmation appartient à un autre utilisateur.",
        );
      }
      await loadSchedules();
      await loadQueue();
    } catch (error: any) {
      toast.error(readError(error, "Impossible de modifier la programmation"));
    } finally {
      setPendingScheduleId(null);
    }
  };

  const confirmDeleteSchedule = async () => {
    const target = scheduleDeleteTarget;
    setScheduleDeleteTarget(null);
    if (!target) return;

    try {
      await api.delete(`/schedules/${target.id}`);
      toast.success("Programmation supprimée");
    } catch (error: any) {
      toast.error(readError(error, "Impossible de supprimer la programmation"));
    } finally {
      await loadSchedules();
      await loadQueue();
    }
  };

  /* ── Zone sensible ── */

  /**
   * `GET /televisions/:tvId/user/dissociated` (`dissociatedUserToTV`) détache
   * l'écran de son propriétaire (`userId: null`) sans rien supprimer : il garde
   * son `codeConnection` et redevient donc appairable. Le service décrémente au
   * passage `usedScreens` de l'abonnement MAIN, détache les assignations de
   * playlists (`PlaylistTelevision.televisionId: null`) et rend les
   * programmations globales (`Schedule.televisionId: null`).
   *
   * ⚠️ Le service RENVOIE ses refus au lieu de les lever (televisions.service.ts:646
   * et :706) : Nest répond alors 200 avec un `Error` sérialisé en `{}` (écran
   * introuvable) ou `{ success: false, error }` (écran d'un autre compte). Sans
   * ce contrôle explicite de `success`, l'interface annoncerait une dissociation
   * qui n'a jamais eu lieu.
   *
   * ⚠️ On QUITTE la page après un succès, on ne recharge pas. Le service exige
   * `findTV.userId === user.sub` : le seul compte capable de dissocier est donc
   * le propriétaire, qui perd l'écran dans l'opération. Or `getQueue`
   * (televisions.service.ts:540) lève un `ForbiddenException` dès que
   * `television.userId !== user.sub` pour un non-ADMIN — et `userId` vient de
   * passer à `null`. Un `reloadAll()` afficherait donc un bandeau rouge
   * « Accès refusé : cet écran ne vous appartient pas » juste après avoir
   * annoncé la réussite. `setDissociating(false)` n'est fait que sur échec :
   * en cas de succès le composant est démonté par la navigation.
   */
  const handleDissociate = async () => {
    if (!tvId) return;
    setDissociating(true);
    try {
      const response = await api.get(`/televisions/${tvId}/user/dissociated`);
      const data = response?.data;
      if (!data || data.success !== true) {
        throw new Error(
          (typeof data?.error === "string" && data.error) ||
            "Dissociation refusée : cet écran n'est pas rattaché à votre compte.",
        );
      }
      setDissociateOpen(false);
      toast.success("Écran dissocié", {
        description:
          "Il reste enregistré et redevient appairable avec son code de connexion.",
      });
      navigate("/dashboard/tv");
    } catch (error: any) {
      toast.error(readError(error, "Impossible de dissocier cet écran"));
      setDissociating(false);
    }
  };

  /**
   * `DELETE /televisions/:id` (`deleteTelevisionWithCleanup`) répond
   * **204 No Content** : il n'y a aucun corps de réponse à lire. Dans une
   * transaction, le service supprime les assignations de playlists et les
   * programmations rattachées à cet écran, puis l'écran lui-même — la file
   * d'attente (`PlaylistQueueItem`) et les journaux (`TelevisionLog`) partent en
   * cascade côté schéma — et libère un écran sur l'abonnement MAIN.
   *
   * `setDeleting(false)` n'est fait que sur échec : en cas de succès on quitte la
   * page, le composant est démonté.
   */
  const handleDelete = async () => {
    if (!tvId) return;
    setDeleting(true);
    try {
      await api.delete(`/televisions/${tvId}`);
      toast.success("Écran supprimé", {
        description: "Un écran a été libéré sur l'abonnement.",
      });
      navigate("/dashboard/tv");
    } catch (error: any) {
      toast.error(readError(error, "Impossible de supprimer cet écran"));
      setDeleting(false);
    }
  };

  /* ── Dérivés ── */

  const copyCode = async () => {
    if (!tv?.codeConnection) return;
    try {
      await navigator.clipboard.writeText(String(tv.codeConnection));
      setCopied(true);
      toast.success("Code de connexion copié");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copie impossible dans ce navigateur");
    }
  };

  /** Options du Select de programmation : playlists de l'utilisateur, plus
   *  toutes celles déjà rattachées à cet écran (file, assignations, plannings). */
  const playlistOptions = useMemo(() => {
    const map = new Map<string, string>();

    const put = (id?: string | null, name?: string | null) => {
      if (!id) return;
      const current = map.get(id);
      map.set(id, name?.trim() || current || "");
    };

    myPlaylists.forEach((playlist) => put(playlist?.id, playlist?.name));
    queue.forEach((entry) => put(entry.playlistId, entry.playlist?.name));
    (tv?.playlists ?? []).forEach((link) =>
      put(link.playlistId ?? link.playlist?.id, link.playlist?.name),
    );
    schedules.forEach((schedule) =>
      put(schedule.playlistId, schedule.playlist?.name),
    );

    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name: name || `Playlist ${id.slice(0, 8)}` }))
      .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, [myPlaylists, queue, tv, schedules]);

  /**
   * Programmations affichées dans la grille : celles rattachées à cet écran
   * (`GET /schedules/tv/:tvId`) PLUS les programmations globales
   * (`televisionId: null`) remontées par la file — elles pilotent bel et bien
   * la diffusion sur cet écran alors qu'elles n'apparaissent dans aucune des
   * deux listes prises séparément.
   */
  const gridSchedules = useMemo(() => {
    const map = new Map<string, ScheduleRecord>();
    schedules.forEach((schedule) => map.set(schedule.id, schedule));
    queue.forEach((entry) =>
      (entry.schedules ?? []).forEach((schedule) => {
        if (map.has(schedule.id)) return;
        map.set(schedule.id, {
          ...schedule,
          // Le `select` de `getQueue` (televisions.service.ts:543) ne renvoie PAS
          // `playlistId` : ces programmations sont imbriquées sous la playlist.
          // Sans ce report, `scheduledPlaylistIds` restait vide pour elles (badge
          // « Programmée » jamais affiché) et `ScheduleDialog` devait deviner la
          // playlist. L'appartenance est certaine : elles proviennent de
          // `playlist.schedules` de cette entrée de file.
          playlistId: schedule.playlistId ?? entry.playlistId,
          playlist: {
            id: entry.playlistId,
            name: entry.playlist?.name ?? null,
          },
        });
      }),
    );
    return Array.from(map.values());
  }, [schedules, queue]);

  const scheduledPlaylistIds = useMemo(() => {
    const ids = new Set<string>();
    gridSchedules.forEach((schedule) => {
      if (schedule.isActive !== false && schedule.playlistId) {
        ids.add(schedule.playlistId);
      }
    });
    return ids;
  }, [gridSchedules]);

  const nowPlayingProgress = useMemo(() => {
    if (!playing?.total || playing.total <= 0) return null;
    const index = typeof playing.index === "number" ? playing.index : 0;
    const shown = Math.min(index + 1, playing.total);
    return { shown, total: playing.total, percent: (shown / playing.total) * 100 };
  }, [playing]);

  /* ── États d'attente ── */

  if (!tvId) {
    return (
      <Card className="py-16">
        <div className="space-y-3 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-amber-500" />
          <h3 className="text-lg font-semibold">Écran introuvable</h3>
          <p className="text-sm text-muted-foreground">
            Aucun identifiant d'écran dans l'URL.
          </p>
          <Link to="/dashboard/tv">
            <Button variant="outline" size="sm">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Retour aux écrans
            </Button>
          </Link>
        </div>
      </Card>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center gap-3">
        <RefreshCw className="h-8 w-8 animate-spin text-primary" />
        <span className="text-muted-foreground">Chargement de l'écran…</span>
      </div>
    );
  }

  if (!tv) {
    return (
      <Card className="py-16">
        <div className="space-y-3 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-destructive" />
          <h3 className="text-lg font-semibold">Écran indisponible</h3>
          <p className="text-sm text-muted-foreground">
            {tvError ?? "Cet écran n'existe pas ou vous n'y avez pas accès."}
          </p>
          <div className="flex items-center justify-center gap-2">
            <Link to="/dashboard/tv">
              <Button variant="outline" size="sm">
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Retour aux écrans
              </Button>
            </Link>
            <Button size="sm" onClick={handleRefresh} disabled={refreshing}>
              <RotateCcw
                className={cn("mr-1.5 h-4 w-4", refreshing && "animate-spin")}
              />
              Réessayer
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  const ownerName =
    [tv.user?.firstName, tv.user?.lastName].filter(Boolean).join(" ").trim() ||
    (tv.userId ? "Propriétaire inconnu" : "Aucun propriétaire");

  // Badge de connexion : on distingue lecture et pause, qui sont deux états
  // « en ligne » à part entière.
  const onlineLabel =
    effectiveStatus === "PLAYING"
      ? "En lecture"
      : effectiveStatus === "PAUSED"
        ? "En pause"
        : "En ligne";

  const statusLabel = effectiveStatus
    ? STATUS_LABELS[effectiveStatus] || effectiveStatus
    : "—";

  return (
    <div className="space-y-6">
      {/* ─── En-tête ─────────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Link to="/dashboard/tv">
            <Button variant="ghost" size="icon" className="h-9 w-9">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div
            className={cn(
              "flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border",
              isOnline
                ? "border-emerald-500/20 bg-emerald-500/10"
                : "border-border bg-muted",
            )}
          >
            <Monitor
              className={cn(
                "h-6 w-6",
                isOnline ? "text-emerald-500" : "text-muted-foreground",
              )}
            />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold tracking-tight">
              {tv.name || "Écran sans nom"}
            </h1>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <User className="h-3.5 w-3.5" />
                {ownerName}
              </span>
              {tv.location && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {tv.location}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-shrink-0 items-center gap-2">
          {isOnline ? (
            <Badge className="gap-1.5 border border-emerald-200 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/10">
              <Wifi className="h-3 w-3" />
              {onlineLabel}
            </Badge>
          ) : (
            <Badge variant="secondary" className="gap-1.5">
              <WifiOff className="h-3 w-3" />
              Hors ligne
            </Badge>
          )}
          {liveStatus && (
            <Badge variant="outline" className="gap-1 text-xs">
              <Radio className="h-3 w-3" />
              Temps réel
            </Badge>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            <RefreshCw
              className={cn("mr-1.5 h-4 w-4", refreshing && "animate-spin")}
            />
            Actualiser
          </Button>
        </div>
      </div>

      {tvError && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-500/10 p-3 text-xs text-amber-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>
            Les informations affichées peuvent être périmées : {tvError}
          </span>
        </div>
      )}

      <Tabs defaultValue="overview" className="space-y-6">
        <TabsList>
          <TabsTrigger value="overview">
            <Monitor className="mr-1.5 h-4 w-4" />
            Vue d'ensemble
          </TabsTrigger>
          <TabsTrigger value="activity">
            <History className="mr-1.5 h-4 w-4" />
            Journal d'activité
          </TabsTrigger>
        </TabsList>

        {/* Démonté hors de son onglet : le journal ne se charge qu'à l'ouverture. */}
        <TabsContent value="activity">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-500/10">
                  <History className="h-4 w-4 text-slate-600" />
                </div>
                Journal d'activité
              </CardTitle>
            </CardHeader>
            <CardContent>
              <TvActivityLog tvId={tvId} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="overview" className="space-y-6">
          {/* ─── Identité de l'écran ─────────────────────────────────────────── */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/10">
                  <Info className="h-4 w-4 text-blue-500" />
                </div>
                Informations de l'écran
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <InfoTile
                  icon={User}
                  label="Propriétaire"
                  value={ownerName}
                  iconClass="text-blue-500"
                  bgClass="bg-blue-500/10"
                />
                <InfoTile
                  icon={Monitor}
                  label="Statut"
                  value={statusLabel}
                  iconClass={isOnline ? "text-emerald-500" : "text-muted-foreground"}
                  bgClass={isOnline ? "bg-emerald-500/10" : "bg-muted"}
                />
                <InfoTile
                  icon={Copy}
                  label="Code de connexion"
                  value={tv.codeConnection ?? "—"}
                  mono
                  iconClass="text-violet-500"
                  bgClass="bg-violet-500/10"
                  action={
                    tv.codeConnection ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 flex-shrink-0"
                        onClick={copyCode}
                        title="Copier le code"
                      >
                        {copied ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    ) : undefined
                  }
                />
                <InfoTile
                  icon={LayoutGrid}
                  label="Orientation"
                  value={
                    ORIENTATION_LABELS[tv.orientation ?? ""] || tv.orientation || "—"
                  }
                  iconClass="text-emerald-500"
                  bgClass="bg-emerald-500/10"
                />
                <InfoTile
                  icon={ImageIcon}
                  label="Résolution"
                  value={
                    RESOLUTION_LABELS[tv.resolution ?? ""] || tv.resolution || "—"
                  }
                  iconClass="text-orange-500"
                  bgClass="bg-orange-500/10"
                />
                <InfoTile
                  icon={Clock}
                  label="Dernière activité"
                  value={formatDateTime(tv.lastSeen ?? tv.updatedAt)}
                  iconClass="text-cyan-500"
                  bgClass="bg-cyan-500/10"
                />
              </div>

              {(tv.user?.email || tv.user?.company || tv.user?.city) && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                  {tv.user?.company && (
                    <span className="flex items-center gap-1">
                      <Building2 className="h-3 w-3" />
                      {tv.user.company}
                    </span>
                  )}
                  {tv.user?.email && (
                    <span className="flex items-center gap-1">
                      <Mail className="h-3 w-3" />
                      {tv.user.email}
                    </span>
                  )}
                  {(tv.user?.city || tv.user?.department) && (
                    <span className="flex items-center gap-1">
                      <MapPin className="h-3 w-3" />
                      {[tv.user?.city, tv.user?.department]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                  )}
                  {tv.deviceId && (
                    <span className="font-mono">Device : {tv.deviceId}</span>
                  )}
                </div>
              )}

              <Separator />

              {/* ── Média en cours de lecture (temps réel) ── */}
              <div
                className={cn(
                  "rounded-xl border p-4",
                  playing
                    ? "border-emerald-500/30 bg-emerald-500/5"
                    : "border-dashed bg-muted/30",
                )}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl",
                      playing ? "bg-emerald-500/10" : "bg-muted",
                    )}
                  >
                    <Radio
                      className={cn(
                        "h-5 w-5",
                        playing
                          ? "animate-pulse text-emerald-500"
                          : "text-muted-foreground",
                      )}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Média en cours de lecture
                    </p>
                    {playing ? (
                      <>
                        <p className="truncate text-sm font-semibold">
                          {playing.mediaTitle ??
                            (playing.mediaId
                              ? `Média ${playing.mediaId.slice(0, 8)}…`
                              : "Média inconnu")}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {playing.playlistName ??
                            (playing.playlistId
                              ? `Playlist ${playing.playlistId.slice(0, 8)}…`
                              : "Playlist inconnue")}
                          {nowPlayingProgress
                            ? ` · média ${nowPlayingProgress.shown} sur ${nowPlayingProgress.total}`
                            : ""}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {isOnline
                          ? "L'écran est connecté mais n'a encore rien signalé."
                          : "Écran hors ligne — aucune lecture en cours."}
                      </p>
                    )}
                  </div>
                </div>
                {nowPlayingProgress && (
                  <Progress
                    value={nowPlayingProgress.percent}
                    className="mt-3 h-1.5"
                  />
                )}
              </div>
            </CardContent>
          </Card>

          {/* ─── File d'attente ──────────────────────────────────────────────── */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2.5 text-base">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/10">
                    <ListMusic className="h-4 w-4 text-violet-500" />
                  </div>
                  File d'attente
                  <Badge variant="secondary" className="text-xs">
                    {queue.length} playlist{queue.length !== 1 ? "s" : ""}
                  </Badge>
                </CardTitle>
                {reordering && (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Enregistrement de l'ordre…
                  </span>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              {/* Explication du modèle de diffusion */}
              <div className="flex items-start gap-2.5 rounded-xl border border-blue-300 bg-blue-500/5 p-3">
                <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-600" />
                <p className="text-xs text-blue-700">
                  Les playlists s'enchaînent sur l'écran <strong>dans cet ordre,
                  de haut en bas, puis en boucle</strong>. Une playlist pilotée par
                  une programmation n'est diffusée que pendant sa fenêtre horaire :
                  en dehors, elle est sautée et la suivante prend la main.
                </p>
              </div>

              {queueError && (
                <div className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                  <span>{queueError}</span>
                </div>
              )}

              {queue.length === 0 && !queueError ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed py-12">
                  <ListMusic className="h-7 w-7 text-muted-foreground" />
                  <p className="text-sm font-medium">File d'attente vide</p>
                  <p className="max-w-md text-center text-xs text-muted-foreground">
                    Assignez une playlist à cet écran depuis la page « Gestion des
                    playlists » pour la voir apparaître ici.
                  </p>
                  <Link to="/dashboard/playlists/manage">
                    <Button variant="outline" size="sm" className="mt-1">
                      <ListMusic className="mr-1.5 h-3.5 w-3.5" />
                      Gérer les playlists
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="space-y-2">
                  {queue.map((entry, index) => {
                    const isScheduled = scheduledPlaylistIds.has(entry.playlistId);
                    const isCurrent =
                      !!playing?.playlistId &&
                      playing.playlistId === entry.playlistId;

                    return (
                      <div
                        key={entry.id}
                        className={cn(
                          "flex flex-wrap items-center gap-3 rounded-xl border p-3 transition-colors",
                          isCurrent
                            ? "border-emerald-500/40 bg-emerald-500/5"
                            : "bg-muted/30",
                        )}
                      >
                        {/* Rang */}
                        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border bg-background text-sm font-bold tabular-nums">
                          {index + 1}
                        </div>

                        {/* Identité */}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-sm font-semibold">
                              {entry.playlist?.name ??
                                `Playlist ${entry.playlistId.slice(0, 8)}`}
                            </p>
                            {isCurrent && (
                              <Badge className="gap-1 border border-emerald-200 bg-emerald-500/10 text-[10px] text-emerald-600 hover:bg-emerald-500/10">
                                <Radio className="h-2.5 w-2.5" />
                                En cours
                              </Badge>
                            )}
                            {entry.playlist?.isActive === false && (
                              <Badge variant="secondary" className="text-[10px]">
                                Playlist inactive
                              </Badge>
                            )}
                            {isScheduled && (
                              <Badge className="gap-1 border border-amber-200 bg-amber-500/10 text-[10px] text-amber-700 hover:bg-amber-500/10">
                                <CalendarClock className="h-2.5 w-2.5" />
                                Programmée
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <ImageIcon className="h-3 w-3" />
                              {entry.mediaCount} média
                              {entry.mediaCount !== 1 ? "s" : ""}
                            </span>
                            <span className="font-mono text-[10px] opacity-70">
                              position {entry.position}
                            </span>
                            {entry.playlist?.description && (
                              <span className="truncate">
                                {entry.playlist.description}
                              </span>
                            )}
                          </p>

                          {/* Fenêtres horaires qui pilotent cette playlist */}
                          {(entry.schedules ?? []).length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {(entry.schedules ?? []).map((schedule) => (
                                <button
                                  key={schedule.id}
                                  type="button"
                                  onClick={() =>
                                    openEditSchedule(
                                      gridSchedules.find(
                                        (s) => s.id === schedule.id,
                                      ) ?? null,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 transition-colors hover:bg-amber-500/20"
                                  title="Modifier cette programmation"
                                >
                                  <Clock className="h-2.5 w-2.5" />
                                  {schedule.startTime} → {schedule.endTime}
                                  <span className="opacity-70">
                                    {formatDays(schedule.daysOfWeek)}
                                  </span>
                                  {schedule.televisionId === null && (
                                    <span className="opacity-70">· globale</span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex flex-shrink-0 items-center gap-1">
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
                            disabled={index === 0 || reordering}
                            onClick={() => moveEntry(index, -1)}
                            title="Monter dans la file"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
                            disabled={index === queue.length - 1 || reordering}
                            onClick={() => moveEntry(index, 1)}
                            title="Descendre dans la file"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            disabled={reordering}
                            onClick={() => setQueueRemoveTarget(entry)}
                            title="Retirer de la file"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* ─── Programmation ───────────────────────────────────────────────── */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2.5 text-base">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10">
                    <CalendarClock className="h-4 w-4 text-amber-500" />
                  </div>
                  Programmation
                  <Badge variant="secondary" className="text-xs">
                    {gridSchedules.length}
                  </Badge>
                </CardTitle>
                <Button size="sm" onClick={openCreateSchedule}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  Nouvelle programmation
                </Button>
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              {scheduleError && (
                <div className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                  <span>{scheduleError}</span>
                </div>
              )}

              <Tabs defaultValue="grid">
                <TabsList>
                  <TabsTrigger value="grid">
                    <LayoutGrid className="mr-1.5 h-3.5 w-3.5" />
                    Semaine
                  </TabsTrigger>
                  <TabsTrigger value="list">
                    <List className="mr-1.5 h-3.5 w-3.5" />
                    Liste
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="grid" className="pt-3">
                  <WeeklyGrid
                    schedules={gridSchedules}
                    onSelect={(picked) =>
                      openEditSchedule(
                        gridSchedules.find((s) => s.id === picked.id) ?? null,
                      )
                    }
                  />
                </TabsContent>

                <TabsContent value="list" className="pt-3">
                  {gridSchedules.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed py-12">
                      <CalendarClock className="h-7 w-7 text-muted-foreground" />
                      <p className="text-sm font-medium">Aucune programmation</p>
                      <p className="max-w-md text-center text-xs text-muted-foreground">
                        Sans programmation, chaque playlist de la file est diffusée
                        en continu, sans restriction horaire.
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-1"
                        onClick={openCreateSchedule}
                      >
                        <Plus className="mr-1.5 h-3.5 w-3.5" />
                        Créer une programmation
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {gridSchedules.map((schedule) => {
                        const isGlobal = schedule.televisionId === null;
                        const active = schedule.isActive ?? true;
                        return (
                          <div
                            key={schedule.id}
                            className={cn(
                              "flex flex-wrap items-center gap-3 rounded-xl border p-3",
                              active ? "bg-muted/30" : "bg-muted/10 opacity-70",
                            )}
                          >
                            <div
                              className={cn(
                                "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg",
                                active ? "bg-amber-500/10" : "bg-muted",
                              )}
                            >
                              <Clock
                                className={cn(
                                  "h-4 w-4",
                                  active
                                    ? "text-amber-500"
                                    : "text-muted-foreground",
                                )}
                              />
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="truncate text-sm font-semibold">
                                  {schedule.title || "Programmation"}
                                </p>
                                {isGlobal && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px]"
                                    title="Non rattachée à un écran : s'applique à toutes les diffusions de la playlist"
                                  >
                                    Globale
                                  </Badge>
                                )}
                                {schedule.priority != null && (
                                  <Badge
                                    variant="secondary"
                                    className="text-[10px]"
                                  >
                                    P{schedule.priority}
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                                <span className="flex items-center gap-1">
                                  <ListMusic className="h-3 w-3" />
                                  {schedule.playlist?.name ??
                                    (schedule.playlistId
                                      ? `Playlist ${schedule.playlistId.slice(0, 8)}`
                                      : "Aucune playlist")}
                                </span>
                                <span className="tabular-nums">
                                  {schedule.startTime} → {schedule.endTime}
                                </span>
                                <span>{formatDays(schedule.daysOfWeek)}</span>
                                {(schedule.startDate || schedule.endDate) && (
                                  <span>
                                    {schedule.startDate
                                      ? new Date(
                                          schedule.startDate,
                                        ).toLocaleDateString("fr-FR")
                                      : "…"}
                                    {" → "}
                                    {schedule.endDate
                                      ? new Date(
                                          schedule.endDate,
                                        ).toLocaleDateString("fr-FR")
                                      : "…"}
                                  </span>
                                )}
                              </p>
                            </div>

                            <div className="flex flex-shrink-0 items-center gap-1.5">
                              {pendingScheduleId === schedule.id ? (
                                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                              ) : (
                                <Switch
                                  checked={active}
                                  onCheckedChange={() => toggleSchedule(schedule)}
                                  title={active ? "Désactiver" : "Activer"}
                                />
                              )}
                              <Button
                                variant="outline"
                                size="icon"
                                className="h-8 w-8"
                                onClick={() => openEditSchedule(schedule)}
                                title="Modifier"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive hover:text-destructive"
                                onClick={() => setScheduleDeleteTarget(schedule)}
                                title="Supprimer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          {/* ─── Diagnostic ──────────────────────────────────────────────────── */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/10">
                  <Bug className="h-4 w-4 text-violet-600" />
                </div>
                Diagnostic
              </CardTitle>
            </CardHeader>

            <CardContent>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">Mode debug sur l'écran</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Affiche par-dessus la diffusion ce que la TV a reçu et ce
                    qu'elle en déduit : plannings, file d'attente, playlist en
                    cours, heures d'allumage et d'extinction, heure de l'appareil et
                    journal des derniers événements. Visible par toute personne
                    devant l'écran : pensez à le désactiver.
                  </p>
                  {debugEnabled === null && (
                    <p className="mt-1.5 text-xs text-amber-700">
                      État inconnu : l'écran ne répond pas (hors ligne ou
                      application à mettre à jour).
                    </p>
                  )}
                </div>
                <div className="flex flex-shrink-0 items-center gap-2">
                  <span className="text-xs text-muted-foreground">
                    {debugEnabled ? "Affiché" : "Masqué"}
                  </span>
                  <Switch
                    checked={!!debugEnabled}
                    onCheckedChange={toggleDebug}
                    aria-label="Mode debug sur l'écran"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* ─── Zone sensible ───────────────────────────────────────────────── */}
          <Card className="border-destructive/40">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-destructive/10">
                  <ShieldAlert className="h-4 w-4 text-destructive" />
                </div>
                Zone sensible
              </CardTitle>
            </CardHeader>

            <CardContent className="space-y-3">
              {/* ── Dissociation : réversible, l'écran survit ── */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-500/5 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-amber-700">
                    Dissocier de l'utilisateur
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {tv.userId
                      ? "L'écran n'est pas supprimé : il est seulement détaché de son propriétaire. Il conserve son code de connexion, redevient appairable, et un écran est libéré sur l'abonnement."
                      : "Cet écran n'est rattaché à aucun utilisateur : il est déjà libre et appairable."}
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="flex-shrink-0 border-amber-300 text-amber-700 hover:bg-amber-500/10 hover:text-amber-800"
                  disabled={!tv.userId || dissociating || deleting}
                  onClick={() => setDissociateOpen(true)}
                >
                  <Unlink className="mr-1.5 h-4 w-4" />
                  Dissocier
                </Button>
              </div>

              {/* ── Suppression : irréversible ── */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-destructive">
                    Supprimer l'écran
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Action irréversible : l'écran, sa file d'attente, ses
                    assignations de playlists et les programmations qui lui sont
                    rattachées disparaissent définitivement. Les playlists et les
                    médias, eux, sont conservés.
                  </p>
                </div>
                <Button
                  variant="destructive"
                  className="flex-shrink-0"
                  disabled={deleting || dissociating}
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="mr-1.5 h-4 w-4" />
                  Supprimer l'écran
                </Button>
              </div>
            </CardContent>
          </Card>

        </TabsContent>
      </Tabs>

      {/* ─── Dialogues ───────────────────────────────────────────────────── */}
      <ScheduleDialog
        open={scheduleDialogOpen}
        onOpenChange={setScheduleDialogOpen}
        schedule={editingSchedule}
        televisionId={tvId}
        playlists={playlistOptions}
        onSaved={() => {
          void loadSchedules();
          void loadQueue();
        }}
      />

      <AlertDialog
        open={!!queueRemoveTarget}
        onOpenChange={(open) => !open && setQueueRemoveTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retirer de la file d'attente ?</AlertDialogTitle>
            <AlertDialogDescription>
              «{" "}
              {queueRemoveTarget?.playlist?.name ??
                queueRemoveTarget?.playlistId}{" "}
              » ne sera plus diffusée sur cet écran. Attention : cette action
              désactive aussi la playlist elle-même (elle passe à « inactive »),
              donc sur tous les écrans où elle est assignée. Les médias ne sont
              pas supprimés et l'assignation peut être rétablie depuis la
              gestion des playlists.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmRemoveFromQueue}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Retirer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!scheduleDeleteTarget}
        onOpenChange={(open) => !open && setScheduleDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer la programmation ?</AlertDialogTitle>
            <AlertDialogDescription>
              « {scheduleDeleteTarget?.title || "Programmation"} » sera
              définitivement supprimée. Sans programmation, la playlist
              concernée redevient diffusable en continu sur les écrans où elle
              est assignée.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteSchedule}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dissociation — `event.preventDefault()` empêche la fermeture immédiate
          du dialogue par Radix : il reste ouvert le temps de l'appel réseau. */}
      <AlertDialog
        open={dissociateOpen}
        onOpenChange={(open) => {
          if (!dissociating) setDissociateOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Dissocier « {tv.name || "cet écran"} » de son utilisateur ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              L'écran <strong>n'est pas supprimé</strong> : il est détaché de{" "}
              {ownerName}, reste enregistré avec son code de connexion{" "}
              <strong className="font-mono">{tv.codeConnection ?? "—"}</strong>{" "}
              et redevient appairable — n'importe quel compte pourra le reprendre
              avec ce code. Un écran est immédiatement libéré sur l'abonnement.
              Les playlists assignées et les programmations ne sont pas
              supprimées : elles sont détachées de cet écran, et les
              programmations deviennent globales — elles continueront donc de
              s'appliquer partout où leur playlist est diffusée. Aucun média
              n'est supprimé.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={dissociating}>
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={dissociating}
              onClick={(event) => {
                event.preventDefault();
                void handleDissociate();
              }}
              className="bg-amber-600 text-white hover:bg-amber-700"
            >
              {dissociating ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Unlink className="mr-1.5 h-4 w-4" />
              )}
              Dissocier l'écran
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Suppression définitive */}
      <AlertDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Supprimer définitivement « {tv.name || "cet écran"} » ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              <strong>Cette action est irréversible.</strong> L'écran est effacé
              de la base : son code de connexion{" "}
              <strong className="font-mono">{tv.codeConnection ?? "—"}</strong>{" "}
              disparaît avec lui, et la TV devra être ré-appairée depuis zéro
              avec un nouveau code. Sont supprimés en même temps : sa file
              d'attente, ses assignations de playlists, les programmations
              rattachées à cet écran et son historique d'activité. Vos playlists,
              vos médias et les programmations globales sont conservés. Un écran
              sera libéré sur l'abonnement.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                void handleDelete();
              }}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleting ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-1.5 h-4 w-4" />
              )}
              Supprimer définitivement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default TelevisionDetail;
