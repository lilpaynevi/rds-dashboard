// useTvRealtime — statut et média en cours d'une liste d'écrans, en temps réel.
//
// Remplace le polling `setInterval(fetchTelevisions, 5000)` des pages TV : les statuts
// arrivent par la room `tv:<tvId>` et le média courant vient de la Map en mémoire de
// la passerelle (aucune lecture en base).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  socket,
  watchTvs,
  type DashboardNowPlayingPayload,
  type NowPlayingState,
  type TvNowPlayingClearedPayload,
  type TvPowerPayload,
  type TvStatus,
  type TvStatusUpdatePayload,
} from "@/scripts/socket";

export interface UseTvRealtimeResult {
  /** Statuts reçus depuis le montage, indexés par id d'écran. Un écran dont rien n'a
   *  changé est ABSENT : il faut retomber sur le statut chargé en REST. */
  statuses: Record<string, TvStatus>;
  /** Média en cours, indexé par id d'écran. Absent = le serveur ne sait rien de cet
   *  écran (TV jamais connectée, ou déconnectée depuis). */
  nowPlaying: Record<string, NowPlayingState>;
  /** État de la connexion websocket, pour signaler « temps réel indisponible ». */
  isConnected: boolean;
}

/** Souscrit aux rooms `tv:<id>` et expose statut + média en cours par écran. */
export function useTvRealtime(tvIds: string[]): UseTvRealtimeResult {
  const [statuses, setStatuses] = useState<Record<string, TvStatus>>({});
  const [nowPlaying, setNowPlaying] = useState<Record<string, NowPlayingState>>(
    {},
  );
  const [isConnected, setIsConnected] = useState<boolean>(socket.connected);

  // Comparaison par CONTENU et non par identité de tableau : les appelants passent
  // presque toujours un tableau recalculé à chaque rendu (`televisions.map(tv => tv.id)`),
  // qui changerait d'identité à chaque fois et réémettrait `dashboard-watch-tvs` en
  // boucle. On réduit la liste à une clé chaîne stable (dédoublonnée + triée).
  const tvIdsKey = useMemo(() => {
    const cleaned = Array.from(
      new Set(
        (tvIds ?? []).filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        ),
      ),
    );
    cleaned.sort();
    return cleaned.join(",");
  }, [tvIds]);

  // Tableau dérivé de la clé : sa référence ne change que si le contenu change.
  const watchedIds = useMemo(
    () => (tvIdsKey.length > 0 ? tvIdsKey.split(",") : []),
    [tvIdsKey],
  );

  // Périmètre courant, lu depuis les handlers d'événements. Un ref est nécessaire
  // pour ne pas réenregistrer les listeners à chaque changement de liste.
  const watchedSetRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    watchedSetRef.current = new Set(watchedIds);
  }, [watchedIds]);

  // ── Abonnement aux rooms + demande de l'état initial ──────────────────────
  useEffect(() => {
    if (watchedIds.length === 0) return;

    watchTvs(watchedIds);
    // Le média en cours n'est diffusé que lorsqu'il CHANGE : sans cet appel, un écran
    // qui lit déjà quelque chose resterait vide jusqu'au média suivant.
    socket.emit("dashboard-get-now-playing", { tvIds: watchedIds });
  }, [watchedIds]);

  // ── Écoute des événements ─────────────────────────────────────────────────
  useEffect(() => {
    const applyStatus = (tvId: string, status: TvStatus) => {
      setStatuses((prev) =>
        // Évite un rendu inutile quand le statut est déjà celui-là (les TVs
        // republient volontiers le même statut).
        prev[tvId] === status ? prev : { ...prev, [tvId]: status },
      );
    };

    const onConnect = () => {
      setIsConnected(true);
      // socket.ts a déjà réémis `dashboard-watch-tvs` sur ce même événement ; ici on
      // resynchronise le média en cours, qui a pu changer pendant la coupure.
      if (watchedSetRef.current.size > 0) {
        socket.emit("dashboard-get-now-playing", {
          tvIds: Array.from(watchedSetRef.current),
        });
      }
    };

    const onDisconnect = () => setIsConnected(false);

    const onStatusUpdate = (payload: TvStatusUpdatePayload) => {
      if (!payload?.tvId || !payload?.status) return;
      // Le serveur ne quitte jamais une room : on peut recevoir des événements
      // d'écrans retirés de la liste depuis. On filtre sur le périmètre courant.
      if (!watchedSetRef.current.has(payload.tvId)) return;
      applyStatus(payload.tvId, payload.status);
    };

    const onPower = (payload: TvPowerPayload) => {
      if (!payload?.action) return;

      // ⚠️ Le serveur diffuse `tv-power` SANS tvId dans la room. On ne peut donc
      // l'attribuer que si un seul écran est observé. Ce n'est pas une perte :
      // handleTVPower émet juste après `tv-status-update`, lui bien porteur du tvId,
      // qui est traité ci-dessus. Cet abonnement ne sert qu'à réagir un peu plus tôt
      // sur une vue mono-écran.
      const tvId =
        payload.tvId ??
        (watchedSetRef.current.size === 1
          ? Array.from(watchedSetRef.current)[0]
          : undefined);
      if (!tvId || !watchedSetRef.current.has(tvId)) return;

      applyStatus(tvId, payload.action === "ON" ? "ONLINE" : "OFFLINE");
    };

    const onNowPlaying = (payload: NowPlayingState) => {
      if (!payload?.tvId) return;
      if (!watchedSetRef.current.has(payload.tvId)) return;
      setNowPlaying((prev) => ({ ...prev, [payload.tvId]: payload }));
    };

    const onNowPlayingSnapshot = (payload: DashboardNowPlayingPayload) => {
      const states = Array.isArray(payload?.states) ? payload.states : [];

      setNowPlaying((prev) => {
        const next: Record<string, NowPlayingState> = {};

        // Les écrans hors périmètre courant ne sont pas concernés par cette réponse :
        // on garde leur état tel quel.
        for (const [tvId, state] of Object.entries(prev)) {
          if (!watchedSetRef.current.has(tvId)) next[tvId] = state;
        }

        // La réponse est autoritaire pour les écrans demandés : un écran absent des
        // `states` n'a plus d'état connu du serveur, on ne le réinjecte pas (ce qui
        // purge les médias fantômes après une reconnexion).
        for (const state of states) {
          if (state?.tvId) next[state.tvId] = state;
        }

        return next;
      });
    };

    const onNowPlayingCleared = (payload: TvNowPlayingClearedPayload) => {
      if (!payload?.tvId) return;

      setNowPlaying((prev) => {
        if (!(payload.tvId in prev)) return prev;
        const next = { ...prev };
        delete next[payload.tvId];
        return next;
      });

      // Déduction assumée : la passerelle n'émet cet événement que depuis
      // handleDisconnect, donc la TV a réellement quitté le serveur. Or rien d'autre
      // ne signale ce départ (ni `tv-status-update`, ni la base, qui reste sur
      // l'ancien statut) — sans cette ligne un écran débranché resterait affiché
      // « En ligne » indéfiniment. À retirer si la détection du hors-ligne passe
      // un jour par un heartbeat serveur.
      if (payload.reason === "disconnect") {
        applyStatus(payload.tvId, "OFFLINE");
      }
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("tv-status-update", onStatusUpdate);
    socket.on("tv-power", onPower);
    socket.on("tv-now-playing", onNowPlaying);
    socket.on("dashboard-now-playing", onNowPlayingSnapshot);
    socket.on("tv-now-playing-cleared", onNowPlayingCleared);

    return () => {
      // Le socket est partagé par toute l'application : on retire UNIQUEMENT nos
      // propres handlers (jamais socket.off("connect") sans référence, qui
      // supprimerait aussi le réabonnement installé par socket.ts) et on ne
      // déconnecte pas le socket.
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("tv-status-update", onStatusUpdate);
      socket.off("tv-power", onPower);
      socket.off("tv-now-playing", onNowPlaying);
      socket.off("dashboard-now-playing", onNowPlayingSnapshot);
      socket.off("tv-now-playing-cleared", onNowPlayingCleared);
    };
  }, []);

  return { statuses, nowPlaying, isConnected };
}

export default useTvRealtime;
