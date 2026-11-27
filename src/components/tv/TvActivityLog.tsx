import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Clock,
  Info,
  Loader2,
  Monitor,
  RefreshCw,
  Search,
  Server,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import api from "@/scripts/fetch.api";
import {
  socket,
  type TvActivityEntry,
  type TvActivityLevel,
} from "@/scripts/socket";

const PAGE_SIZE = 100;

/**
 * Raison lisible d'un échec de chargement : code HTTP et message du serveur.
 * Un simple « impossible de charger » ne permettait pas de distinguer un
 * serveur pas encore déployé (404) d'un accès refusé (403).
 */
const describeError = (error: any): string => {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.message;
  if (status === 404 && !serverMessage?.includes?.("introuvable")) {
    return "le serveur ne connaît pas encore cette fonctionnalité (à redéployer)";
  }
  if (status === 403) return "accès refusé à cet écran";
  if (status === 401) return "session expirée, reconnectez-vous";
  if (status) {
    return `erreur ${status}${serverMessage ? ` : ${serverMessage}` : ""}`;
  }
  return error?.message ?? "serveur injoignable";
};

/** Écart au-delà duquel l'horloge de l'appareil est signalée comme déréglée. */
const CLOCK_DRIFT_WARNING_MS = 2 * 60_000;

const LEVELS: Record<
  TvActivityLevel,
  { label: string; icon: typeof Info; className: string }
> = {
  info: { label: "Info", icon: Info, className: "text-muted-foreground" },
  warn: { label: "Alerte", icon: AlertTriangle, className: "text-amber-600" },
  error: { label: "Erreur", icon: AlertCircle, className: "text-destructive" },
};

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });

/** Écart entre l'heure de l'appareil et celle du serveur, s'il est notable. */
const clockDrift = (entry: TvActivityEntry): number | null => {
  if (!entry.deviceAt) return null;
  const drift =
    new Date(entry.deviceAt).getTime() - new Date(entry.createdAt).getTime();
  return Math.abs(drift) >= CLOCK_DRIFT_WARNING_MS ? drift : null;
};

const formatDrift = (ms: number) => {
  const minutes = Math.round(Math.abs(ms) / 60_000);
  const hours = Math.floor(minutes / 60);
  const label =
    hours > 0
      ? `${hours} h ${String(minutes % 60).padStart(2, "0")}`
      : `${minutes} min`;
  return `${ms > 0 ? "en avance" : "en retard"} de ${label}`;
};

/**
 * Journal d'activité d'un écran : ce que la TV remonte de son journal debug
 * (plannings reçus, changements de playlist, allumage, erreurs, relances…) et
 * ce que le serveur constate (connexions, commandes reçues). Mis à jour en
 * direct par l'événement `tv-activity` de la room de l'écran.
 */
export function TvActivityLog({ tvId }: { tvId: string }) {
  const [entries, setEntries] = useState<TvActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [level, setLevel] = useState<"all" | TvActivityLevel>("all");
  const [source, setSource] = useState<"all" | "tv" | "server">("all");
  const [search, setSearch] = useState("");

  const load = useCallback(
    async (before?: string) => {
      const response = await api.get<TvActivityEntry[]>(
        `/televisions/${tvId}/activity`,
        { params: { limit: PAGE_SIZE, ...(before ? { before } : {}) } },
      );
      return Array.isArray(response.data) ? response.data : [];
    },
    [tvId],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await load();
      setEntries(page);
      setHasMore(page.length === PAGE_SIZE);
    } catch (loadError) {
      console.error("Journal d'activité:", loadError);
      setError(
        `Impossible de charger le journal d'activité (${describeError(loadError)})`,
      );
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const loadMore = async () => {
    const oldest = entries[entries.length - 1];
    if (!oldest) return;
    setLoadingMore(true);
    try {
      const page = await load(oldest.createdAt);
      setEntries((previous) => [...previous, ...page]);
      setHasMore(page.length === PAGE_SIZE);
    } catch (loadError) {
      console.error("Journal d'activité:", loadError);
      setError(
        `Impossible de charger les entrées plus anciennes (${describeError(loadError)})`,
      );
    } finally {
      setLoadingMore(false);
    }
  };

  // Temps réel : la room de l'écran est déjà rejointe par useTvRealtime.
  useEffect(() => {
    const onActivity = (entry: TvActivityEntry) => {
      if (entry?.tvId !== tvId) return;
      setEntries((previous) =>
        previous.some((existing) => existing.id === entry.id)
          ? previous
          : [entry, ...previous],
      );
    };
    socket.on("tv-activity", onActivity);
    return () => {
      socket.off("tv-activity", onActivity);
    };
  }, [tvId]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return entries.filter(
      (entry) =>
        (level === "all" || entry.level === level) &&
        (source === "all" || entry.source === source) &&
        (!needle || entry.message.toLowerCase().includes(needle)),
    );
  }, [entries, level, source, search]);

  const counts = useMemo(
    () => ({
      warn: entries.filter((entry) => entry.level === "warn").length,
      error: entries.filter((entry) => entry.level === "error").length,
    }),
    [entries],
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher dans les messages…"
            className="pl-8"
          />
        </div>
        <Select
          value={level}
          onValueChange={(value) => setLevel(value as typeof level)}
        >
          <SelectTrigger className="w-[160px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les niveaux</SelectItem>
            <SelectItem value="info">Infos</SelectItem>
            <SelectItem value="warn">Alertes ({counts.warn})</SelectItem>
            <SelectItem value="error">Erreurs ({counts.error})</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={source}
          onValueChange={(value) => setSource(value as typeof source)}
        >
          <SelectTrigger className="w-[160px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toutes sources</SelectItem>
            <SelectItem value="tv">Écran</SelectItem>
            <SelectItem value="server">Serveur</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void reload()}
          disabled={loading}
        >
          <RefreshCw
            className={cn("mr-1.5 h-4 w-4", loading && "animate-spin")}
          />
          Actualiser
        </Button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-2.5 text-xs text-destructive">
          <AlertCircle className="h-4 w-4" />
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Chargement du journal…
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-10 text-center text-sm text-muted-foreground">
          {entries.length === 0
            ? "Aucun événement enregistré pour cet écran. Le journal se remplit dès que l'écran (avec une application à jour) se connecte."
            : "Aucun événement ne correspond aux filtres."}
        </div>
      ) : (
        <div className="divide-y rounded-xl border">
          {filtered.map((entry) => {
            const meta = LEVELS[entry.level] ?? LEVELS.info;
            const LevelIcon = meta.icon;
            const drift = clockDrift(entry);
            return (
              <div
                key={entry.id}
                className={cn(
                  "flex items-start gap-3 px-3 py-2 text-sm",
                  entry.level === "error" && "bg-destructive/5",
                  entry.level === "warn" && "bg-amber-500/5",
                )}
              >
                <span className="w-[120px] flex-shrink-0 font-mono text-xs text-muted-foreground tabular-nums pt-0.5">
                  {formatDateTime(entry.createdAt)}
                </span>
                <LevelIcon
                  className={cn("mt-0.5 h-4 w-4 flex-shrink-0", meta.className)}
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "break-words",
                      entry.level !== "info" && meta.className,
                    )}
                  >
                    {entry.message}
                  </p>
                  {drift !== null && entry.deviceAt && (
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-amber-600">
                      <Clock className="h-3 w-3" />
                      Horloge de l'écran : {formatTime(entry.deviceAt)} (
                      {formatDrift(drift)})
                    </p>
                  )}
                </div>
                <Badge
                  variant="outline"
                  className="flex-shrink-0 gap-1 text-xs font-normal"
                  title={
                    entry.source === "tv"
                      ? "Remonté par l'écran"
                      : "Constaté par le serveur"
                  }
                >
                  {entry.source === "tv" ? (
                    <Monitor className="h-3 w-3" />
                  ) : (
                    <Server className="h-3 w-3" />
                  )}
                  {entry.source === "tv" ? "Écran" : "Serveur"}
                </Badge>
              </div>
            );
          })}
        </div>
      )}

      {hasMore && !loading && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={loadMore}
            disabled={loadingMore}
          >
            {loadingMore && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Charger les événements plus anciens
          </Button>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Les événements sont conservés 30 jours. Heures affichées : celles du
        serveur à la réception.
      </p>
    </div>
  );
}

export default TvActivityLog;
