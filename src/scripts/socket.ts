// socket.ts — client websocket unique du dashboard (namespace "tv").
//
// Le serveur déclare @WebSocketGateway({ namespace: 'tv' }). socket.io normalise ce
// nom en "/tv" (il préfixe un "/" quand il manque), d'où l'URL baseURL + "/tv".
//
// Ce module expose un socket UNIQUE partagé par toute l'application : plusieurs
// pages/hooks peuvent s'y abonner sans ouvrir plusieurs connexions.

import { io, type Socket } from "socket.io-client";
import { baseURL } from "@/scripts/fetch.api";

// ─── Types du contrat serveur ────────────────────────────────────────────────
// Recopiés de websockets.gateway.ts. Toute divergence ici est un bug côté client.

/** Valeurs de l'enum Prisma TelevisionStatus. */
export type TvStatus = "ONLINE" | "OFFLINE" | "PLAYING" | "PAUSED" | "ERROR";

export type TvPowerAction = "ON" | "OFF";

/**
 * Média en cours sur un écran. Tous les champs hors `tvId` et `receivedAt` sont
 * optionnels : la TV n'envoie que ce qu'elle connaît au moment du changement.
 */
export interface NowPlayingState {
  tvId: string;
  mediaId?: string;
  mediaTitle?: string;
  playlistId?: string;
  playlistName?: string;
  index?: number;
  total?: number;
  /** ISO 8601, horodaté par le serveur à la réception. */
  receivedAt: string;
}

/** Émis dans la room `tv:<tvId>` par handleTVPower et par TelevisionsService.updateStatus. */
export interface TvStatusUpdatePayload {
  tvId: string;
  status: TvStatus;
}

/**
 * Émis dans la room `tv:<tvId>` par handleTVPower.
 * ⚠️ Le serveur n'y met QUE `{ action }` (websockets.gateway.ts, `notifyTV(data.tvId,
 * 'tv-power', { action: data.action })`) : le tvId est absent. Il est déclaré optionnel
 * ici pour rester correct si le serveur le rajoute un jour.
 */
export interface TvPowerPayload {
  tvId?: string;
  action: TvPowerAction;
}

/** Réponse à `dashboard-get-now-playing`, envoyée au seul socket appelant. */
export interface DashboardNowPlayingPayload {
  states: NowPlayingState[];
}

/** Émis quand une TV enregistrée se déconnecte : son média courant est purgé. */
export interface TvNowPlayingClearedPayload {
  tvId: string;
  reason: string;
}

// ─── Connexion ───────────────────────────────────────────────────────────────

/**
 * Dernière liste d'écrans transmise à `watchTvs`, mémorisée au niveau du module.
 *
 * Indispensable : à chaque reconnexion socket.io ouvre un socket avec un NOUVEL id
 * et les rooms rejointes précédemment sont perdues côté serveur. Sans réémission de
 * `dashboard-watch-tvs`, le dashboard ne recevrait plus aucun événement après une
 * simple coupure réseau — en silence, sans erreur visible.
 */
let watchedTvIds: string[] = [];

/** Socket unique du dashboard, partagé par toutes les pages. */
export const socket: Socket = io(`${baseURL}/tv`, {
  // Transports laissés par défaut (polling puis upgrade websocket) : la passerelle
  // autorise toutes les origines (cors: { origin: '*' }), et garder le polling
  // préserve le repli si un proxy bloque les websockets.
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  timeout: 10000,
});

// Réabonnement automatique après (re)connexion.
socket.on("connect", () => {
  if (watchedTvIds.length > 0) {
    socket.emit("dashboard-watch-tvs", { tvIds: watchedTvIds });
  }
});

/**
 * Abonne le dashboard aux rooms des écrans passés en argument. À partir de là, le
 * socket reçoit pour ces écrans : `tv-status-update`, `tv-power`, `tv-now-playing`,
 * `tv-now-playing-cleared`, ainsi que les autres diffusions de room
 * (`tv-queue-updated`, `tv-schedules-updated`, `tv-change-playlist-success`…).
 *
 * ⚠️ Deux limites côté serveur, non contournables depuis le client :
 * - le handler `dashboard-watch-tvs` ne fait que REJOINDRE des rooms, il n'en quitte
 *   aucune. Réduire la liste ne désabonne donc pas des écrans retirés jusqu'à la
 *   prochaine reconnexion ; c'est au consommateur de filtrer (useTvRealtime le fait).
 * - un seul appelant à la fois : cette fonction remplace la liste mémorisée, donc
 *   deux composants montés simultanément avec des listes différentes se marchent
 *   dessus au moment de la reconnexion (le dernier appel gagne).
 */
export const watchTvs = (tvIds: string[]) => {
  watchedTvIds = [...tvIds];
  // Émis même si le socket est encore déconnecté : socket.io tamponne le paquet et
  // le rejoue à la connexion. Le doublon avec le handler "connect" ci-dessus est
  // sans effet, rejoindre une room deux fois étant idempotent.
  socket.emit("dashboard-watch-tvs", { tvIds: watchedTvIds });
};

/**
 * Allume ou éteint un écran. Le serveur met le statut à jour en base puis diffuse
 * `tv-power` à la TV et `tv-status-update` (avec tvId) à toute la room : inutile de
 * mettre l'état local à jour ici, il arrivera par l'événement.
 */
export const powerTv = (tvId: string, action: TvPowerAction) => {
  socket.emit("tv-power", { tvId, action });
};

// ─── Mode debug de la TV ─────────────────────────────────────────────────────

/**
 * Émis dans la room `tv:<tvId>` par la TV elle-même (relayé par handleTVDebugState)
 * à chaque changement de son écran de diagnostic — depuis le dashboard, l'app
 * mobile ou la télécommande — et en réponse à une simple demande d'état.
 */
export interface TvDebugStatePayload {
  tvId: string;
  enabled: boolean;
}

/**
 * Affiche ou masque l'écran de diagnostic d'une TV. Sans `enabled`, demande
 * seulement son état : la TV répond par `tv-debug-state`.
 */
export const setTvDebug = (tvId: string, enabled?: boolean) => {
  socket.emit("tv-debug", { tvId, enabled });
};

// ─── Journal d'activité ──────────────────────────────────────────────────────

export type TvActivityLevel = "info" | "warn" | "error";

/**
 * Entrée du journal d'activité d'un écran. Même forme pour `GET
 * /televisions/:tvId/activity` et pour l'événement temps réel `tv-activity`,
 * diffusé dans la room `tv:<tvId>` à chaque nouvelle entrée.
 */
export interface TvActivityEntry {
  id: string;
  tvId: string;
  /** CONNECTED, DISCONNECTED, POWER_COMMAND, TV_EVENT… */
  action: string;
  level: TvActivityLevel;
  message: string;
  /** `tv` : remonté par l'écran ; `server` : constaté par le serveur. */
  source: "tv" | "server";
  /** ISO 8601, heure du serveur à l'enregistrement. */
  createdAt: string;
  /** ISO 8601, heure de l'appareil (entrées `tv` uniquement). */
  deviceAt?: string | null;
}
