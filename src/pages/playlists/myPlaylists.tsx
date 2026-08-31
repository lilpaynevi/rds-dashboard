"use client";

import { useState, useEffect, useMemo, type ElementType } from "react";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import {
  ListMusic,
  Monitor,
  MoreHorizontal,
  Trash2,
  Pencil,
  Plus,
  Shuffle,
  Repeat,
  Image as ImageIcon,
  Video,
  Play,
  Search,
  RefreshCw,
  Check,
  CheckCircle2,
  Loader2,
  Tv,
  User,
  Building2,
  X,
  Radio,
  Mail,
  Clock,
  Eye,
  ChevronDown,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import api, { baseURL } from "@/scripts/fetch.api";

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * Enum Prisma `RepeatMode` (server/prisma/schema.prisma:401) : NONE | LOOP |
 * REPEAT_ONE. Le formulaire envoyait « ONCE », valeur inexistante côté base :
 * `PlaylistsService.update` la transmet telle quelle à Prisma, qui rejette la
 * requête — tout enregistrement en « Une seule fois » échouait.
 */
type RepeatMode = "NONE" | "LOOP" | "REPEAT_ONE";

interface PlaylistItem {
  id: string;
  order: number;
  media: {
    id: string;
    type: string;
    title: string;
    duration?: number;
    s3Url?: string;
    thumbnail?: string;
    mimeType?: string;
    fileSize?: number;
  };
}

interface TelevisionReference {
  id: string;
  televisionId: string;
  isActive: boolean;
  priority: number;
  assignedAt: string;
  television: { id: string; name: string };
}

interface Schedule {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  daysOfWeek: number[];
  isActive: boolean;
}

interface PlaylistUser {
  id: string;
  firstName?: string;
  lastName?: string;
  email: string;
  company?: string;
}

interface Playlist {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  isActive: boolean;
  shuffleMode: boolean;
  /** Valeurs de l'enum Prisma `RepeatMode` (schema.prisma:401) : il n'existe PAS
   *  de valeur "ONCE" — c'est REPEAT_ONE. */
  repeatMode: RepeatMode;
  createdAt: string;
  updatedAt: string;
  userId: string;
  items: PlaylistItem[];
  televisions: TelevisionReference[];
  schedules: Schedule[];
  user?: PlaylistUser;
}

interface Television {
  id: string;
  name: string;
  location?: string;
  status: "ONLINE" | "OFFLINE";
  user?: { firstName?: string; lastName?: string };
}

/**
 * Une section de la liste groupée.
 *
 * `user` et `tv` portent l'entité d'origine du regroupement : l'en-tête peut
 * alors afficher la société et le courriel, ou l'état de connexion de l'écran,
 * plutôt qu'un simple intitulé. Les deux sont absents pour « Sans
 * regroupement » et pour la section fourre-tout « Aucun écran assigné ».
 */
interface PlaylistGroup {
  key: string;
  label: string;
  playlists: Playlist[];
  user?: PlaylistUser;
  tv?: Television;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function SectionCard({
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
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2.5">
        <div
          className={cn(
            "flex h-8 w-8 items-center justify-center rounded-lg flex-shrink-0",
            bgClass,
          )}
        >
          <Icon className={cn("h-4 w-4", iconClass)} />
        </div>
        <h3 className="font-semibold text-sm">{title}</h3>
      </div>
      {children}
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getRepeatLabel(mode: string) {
  return mode === "LOOP"
    ? "Boucle"
    : mode === "REPEAT_ONE"
      ? "Une fois"
      : "Aucune";
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Message d'erreur réellement renvoyé par l'API, plutôt qu'un libellé
 * générique : sans ça, un 404 de route, un 401 et une erreur métier
 * s'affichaient tous à l'identique. Nest expose `message` sous forme de chaîne
 * ou de tableau (erreurs de validation).
 */
function extractApiError(error: any, fallback: string) {
  const message = error?.response?.data?.message;

  if (Array.isArray(message)) {
    const joined = message.filter(Boolean).join(" · ");
    if (joined) return joined;
  }
  if (typeof message === "string" && message.trim()) return message.trim();

  return fallback;
}

/** Page de détail d'une playlist. */
function playlistDetailPath(playlistId: string) {
  return `/dashboard/playlists/${playlistId}`;
}

/**
 * Intitulé d'un utilisateur : nom complet quand il existe, courriel sinon.
 *
 * Le courriel est le seul champ obligatoire du modèle — se rabattre dessus
 * évite les entrées vides dans le filtre, et les libellés « undefined
 * undefined » quand le prénom et le nom ne sont pas renseignés.
 */
/**
 * Fiche d'un compte : la page Utilisateurs, avec son panneau de détail déplié
 * sur ce compte. On y renvoie plutôt que de reconstruire une fiche ici — cet
 * écran porte déjà les écrans, les playlists et les compteurs de l'utilisateur.
 */
function userAccountPath(userId: string) {
  return `/dashboard/users?user=${encodeURIComponent(userId)}`;
}

function userLabel(user: PlaylistUser): string {
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ");
  return fullName || user.email || "Utilisateur";
}

// ─── Edit Playlist Dialog ─────────────────────────────────────────────────────

function EditPlaylistDialog({
  playlist,
  open,
  onOpenChange,
  onSave,
}: {
  playlist: Playlist | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSave: (updated: Playlist) => void;
}) {
  const [form, setForm] = useState({
    name: "",
    description: "",
    isActive: false,
    shuffleMode: false,
    repeatMode: "LOOP" as RepeatMode,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && playlist) {
      setForm({
        name: playlist.name ?? "",
        description: playlist.description ?? "",
        isActive: playlist.isActive ?? false,
        shuffleMode: playlist.shuffleMode ?? false,
        repeatMode: playlist.repeatMode ?? "LOOP",
      });
    }
  }, [open, playlist]);

  const handleSave = async () => {
    if (!playlist || !form.name.trim()) {
      toast.error("Le nom est requis");
      return;
    }
    setSaving(true);
    try {
      // PATCH /playlists/:id est un endpoint multipart qui gère aussi les
      // médias et les programmations. On n'envoie donc QUE les cinq champs que
      // PlaylistsService.update lit réellement : tout champ de planning
      // (dateLancement, heureLancement, removeSchedule…) déclencherait la
      // création ou la suppression d'un Schedule, ce que ce dialogue ne fait
      // pas. Corps JSON volontairement (et non FormData) : le service teste
      // `?? existant` sur les booléens, or un FormData les transmettrait en
      // chaînes — "false" étant truthy, isActive/shuffleMode ne pourraient plus
      // jamais repasser à false.
      const { data } = await api.patch(`/playlists/${playlist.id}`, {
        name: form.name.trim(),
        description: form.description,
        isActive: form.isActive,
        shuffleMode: form.shuffleMode,
        repeatMode: form.repeatMode,
      });

      // Le serveur renvoie la playlist telle qu'enregistrée : on aligne la
      // carte sur cette vérité, et non sur le formulaire. C'est ce qui évite
      // d'afficher une description vidée alors que le serveur a conservé
      // l'ancienne valeur (son test `parsedData.description ? … : existant`
      // ignore la chaîne vide).
      const saved = data?.playlist;
      onSave(
        saved
          ? {
              ...playlist,
              name: saved.name ?? form.name.trim(),
              description: saved.description ?? "",
              isActive: saved.isActive ?? form.isActive,
              shuffleMode: saved.shuffleMode ?? form.shuffleMode,
              repeatMode: saved.repeatMode ?? form.repeatMode,
              updatedAt: saved.updatedAt ?? playlist.updatedAt,
            }
          : { ...playlist, ...form },
      );
      toast.success("Playlist mise à jour");
      onOpenChange(false);
    } catch (error: any) {
      toast.error(extractApiError(error, "Erreur lors de la mise à jour"));
    } finally {
      setSaving(false);
    }
  };

  if (!playlist) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <DialogTitle className="flex items-center gap-2.5 text-base">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/10">
              <ListMusic className="h-4 w-4 text-violet-500" />
            </div>
            Modifier la playlist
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

        <div className="px-5 py-5 space-y-5">
          {/* Infos */}
          <SectionCard
            icon={ListMusic}
            title="Informations"
            iconClass="text-violet-500"
            bgClass="bg-violet-500/10"
          >
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground uppercase tracking-wide">
                  Nom *
                </Label>
                <Input
                  value={form.name}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, name: e.target.value }))
                  }
                  placeholder="Nom de la playlist"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground uppercase tracking-wide">
                  Description
                </Label>
                <Textarea
                  value={form.description}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="Description optionnelle…"
                  rows={2}
                  className="resize-none"
                />
                <p className="text-[11px] text-muted-foreground">
                  Vider ce champ ne supprime pas la description : le serveur
                  conserve la valeur précédente.
                </p>
              </div>
            </div>
          </SectionCard>

          <Separator />

          {/* Statut */}
          <SectionCard
            icon={form.isActive ? Radio : ListMusic}
            title="Statut"
            iconClass={form.isActive ? "text-emerald-500" : "text-amber-500"}
            bgClass={form.isActive ? "bg-emerald-500/10" : "bg-amber-500/10"}
          >
            <div className="flex items-center justify-between rounded-xl border bg-muted/30 p-3">
              <div>
                <p className="text-sm font-semibold">
                  {form.isActive ? "Active" : "Inactive"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {form.isActive
                    ? "Diffusée sur les écrans assignés"
                    : "Non diffusée"}
                </p>
              </div>
              <Switch
                checked={form.isActive}
                onCheckedChange={(v) => setForm((p) => ({ ...p, isActive: v }))}
              />
            </div>
          </SectionCard>

          <Separator />

          {/* Lecture */}
          <SectionCard
            icon={Repeat}
            title="Mode de lecture"
            iconClass="text-blue-500"
            bgClass="bg-blue-500/10"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-xl border bg-muted/30 p-3">
                <div>
                  <p className="text-sm font-semibold">Mode aléatoire</p>
                  <p className="text-xs text-muted-foreground">
                    Mélange l'ordre des médias
                  </p>
                </div>
                <Switch
                  checked={form.shuffleMode}
                  onCheckedChange={(v) =>
                    setForm((p) => ({ ...p, shuffleMode: v }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground uppercase tracking-wide">
                  Répétition
                </Label>
                <Select
                  value={form.repeatMode}
                  onValueChange={(v) =>
                    setForm((p) => ({ ...p, repeatMode: v as any }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {/* Valeurs strictement alignées sur l'enum Prisma RepeatMode */}
                    <SelectItem value="LOOP">Boucle infinie</SelectItem>
                    <SelectItem value="REPEAT_ONE">Une seule fois</SelectItem>
                    <SelectItem value="NONE">Aucune répétition</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </SectionCard>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Assign TV Dialog ─────────────────────────────────────────────────────────

function AssignTVDialog({
  playlist,
  televisions,
  open,
  onOpenChange,
  onAssigned,
}: {
  playlist: Playlist | null;
  televisions: Television[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onAssigned: (playlistId: string, assignments: TelevisionReference[]) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [initialIds, setInitialIds] = useState<string[]>([]);
  const [loadingAssigned, setLoadingAssigned] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !playlist) return;

    // Amorçage avec ce que la liste connaît déjà…
    const seeded = (playlist.televisions ?? [])
      .map((t) => t.televisionId ?? t.television?.id)
      .filter((id): id is string => Boolean(id));
    setSelectedIds(seeded);
    setInitialIds(seeded);

    // …puis relecture de l'état réel des assignations.
    //
    // Indispensable : la liste est construite depuis GET /users, dont le
    // `include` ne descend pas jusqu'à playlists.televisions — `seeded` est donc
    // TOUJOURS vide. Or cette route reçoit l'état FINAL voulu : confirmer avec
    // une sélection amorcée à vide désassignerait en silence tous les écrans
    // déjà en place. Le bouton Confirmer reste désactivé jusqu'à la réponse.
    let cancelled = false;
    setLoadingAssigned(true);
    api
      .get(`/playlists/${playlist.id}`)
      .then(({ data }) => {
        if (cancelled || !Array.isArray(data?.televisions)) return;
        const assigned = data.televisions
          .map((t: any) => t?.televisionId ?? t?.television?.id)
          .filter(
            (id: any): id is string => typeof id === "string" && id.length > 0,
          );
        setSelectedIds(assigned);
        setInitialIds(assigned);
      })
      .catch((error: any) => {
        if (cancelled) return;
        toast.error(
          extractApiError(error, "Impossible de lire les écrans déjà assignés"),
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingAssigned(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, playlist]);

  const toggleTV = (id: string) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  const handleSave = async () => {
    // Le corps envoyé remplace l'intégralité des assignations : ne rien
    // soumettre avant d'avoir lu l'état de départ.
    if (!playlist || loadingAssigned) return;
    setSaving(true);
    try {
      // Assignation en lot : PUT /playlists/:playlistId/televisions, corps
      // { televisionIds } = état final voulu (le serveur calcule lui-même les
      // ajouts et les retraits). L'ancien appel POST sur cette même URL visait
      // une route inexistante et échouait en 404 silencieux ; le serveur expose
      // aujourd'hui un alias POST, mais il est explicitement temporaire — d'où
      // le PUT, qui est le verbe canonique.
      const { data } = await api.put(`/playlists/${playlist.id}/televisions`, {
        televisionIds: selectedIds,
      });

      // On préfère l'état renvoyé par le serveur (ids de relation, priorité et
      // date d'assignation réels) à une liste reconstruite à la main : c'est ce
      // que la carte réaffiche juste après.
      const assignments: TelevisionReference[] = Array.isArray(
        data?.televisions,
      )
        ? data.televisions
            .filter((a: any) => a?.televisionId)
            .map((a: any) => ({
              id: a.id ?? a.televisionId,
              televisionId: a.televisionId,
              isActive: a.isActive ?? true,
              priority: a.priority ?? 5,
              assignedAt: a.assignedAt ?? new Date().toISOString(),
              television: {
                id: a.television?.id ?? a.televisionId,
                name:
                  a.television?.name ??
                  televisions.find((t) => t.id === a.televisionId)?.name ??
                  "TV",
              },
            }))
        : // Repli si le serveur ne renvoie pas le détail des assignations
          selectedIds.map((tvId) => ({
            id: tvId,
            televisionId: tvId,
            isActive: true,
            priority: 5,
            assignedAt: new Date().toISOString(),
            television: {
              id: tvId,
              name: televisions.find((t) => t.id === tvId)?.name ?? tvId,
            },
          }));

      onAssigned(playlist.id, assignments);
      toast.success(
        assignments.length > 0
          ? `Assignation mise à jour · ${assignments.length} écran${
              assignments.length > 1 ? "s" : ""
            }`
          : "Playlist retirée de tous les écrans",
      );
      onOpenChange(false);
    } catch (error: any) {
      toast.error(extractApiError(error, "Erreur lors de l'assignation"));
    } finally {
      setSaving(false);
    }
  };

  if (!playlist) return null;

  // Nombre d'écrans réellement assignés (relu depuis le serveur), et non
  // `playlist.televisions.length`, que GET /users laisse toujours à 0.
  const alreadyCount = initialIds.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <DialogTitle className="flex items-center gap-2.5 text-base">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-500/10">
              <Tv className="h-4 w-4 text-purple-500" />
            </div>
            Assigner aux écrans
          </DialogTitle>
          {/* Désactivé tant que les assignations réelles ne sont pas chargées :
              confirmer avant aurait retiré la playlist de tous ses écrans. */}
          <Button
            size="sm"
            onClick={handleSave}
            disabled={saving || loadingAssigned}
            className="bg-emerald-600 hover:bg-emerald-700 text-white h-8 px-3"
          >
            {saving || loadingAssigned ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span className="ml-1.5">
              {loadingAssigned
                ? "Chargement…"
                : `Confirmer (${selectedIds.length})`}
            </span>
          </Button>
        </div>

        {/* Playlist info */}
        <div className="px-5 pt-4 pb-0">
          <div className="flex items-center gap-3 p-3 rounded-xl bg-primary/5 border border-primary/20">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/10 flex-shrink-0">
              <ListMusic className="h-4 w-4 text-violet-500" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-sm truncate">{playlist.name}</p>
              <p className="text-xs text-muted-foreground">
                {playlist.items.length} média
                {playlist.items.length !== 1 ? "s" : ""}
                {alreadyCount > 0 &&
                  ` · ${alreadyCount} TV${alreadyCount > 1 ? "s" : ""} déjà assignée${alreadyCount > 1 ? "s" : ""}`}
              </p>
            </div>
            {selectedIds.length > 0 && (
              <Badge className="ml-auto bg-primary/10 text-primary border-primary/20 flex-shrink-0">
                {selectedIds.length} sélectionné
                {selectedIds.length > 1 ? "s" : ""}
              </Badge>
            )}
          </div>
          {selectedIds.length > 0 && (
            <button
              onClick={() => setSelectedIds([])}
              className="text-xs text-muted-foreground hover:text-foreground mt-2 ml-1"
            >
              Tout désélectionner
            </button>
          )}
        </div>

        <ScrollArea className="max-h-80 px-5 py-3">
          {televisions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
                <Monitor className="h-6 w-6 text-muted-foreground" />
              </div>
              <p className="text-sm text-muted-foreground">
                Aucun écran disponible
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {televisions.map((tv) => {
                const isSelected = selectedIds.includes(tv.id);
                return (
                  <button
                    key={tv.id}
                    onClick={() => toggleTV(tv.id)}
                    className={cn(
                      "relative flex items-center gap-3 w-full p-3 rounded-xl border text-left transition-all",
                      isSelected
                        ? "border-primary/50 bg-primary/5"
                        : "border-border hover:border-primary/30 hover:bg-accent/50",
                    )}
                  >
                    {isSelected && (
                      <div className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r bg-primary" />
                    )}
                    <div
                      className={cn(
                        "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl border",
                        tv.status === "ONLINE"
                          ? "bg-emerald-500/10 border-emerald-500/20"
                          : "bg-muted border-border",
                      )}
                    >
                      <Monitor
                        className={cn(
                          "h-5 w-5",
                          tv.status === "ONLINE"
                            ? "text-emerald-500"
                            : "text-muted-foreground",
                        )}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm truncate">
                        {tv.name}
                      </p>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full flex-shrink-0",
                            tv.status === "ONLINE"
                              ? "bg-emerald-500"
                              : "bg-gray-400",
                          )}
                        />
                        <span
                          className={cn(
                            "text-xs font-medium",
                            tv.status === "ONLINE"
                              ? "text-emerald-600"
                              : "text-muted-foreground",
                          )}
                        >
                          {tv.status === "ONLINE" ? "En ligne" : "Hors ligne"}
                        </span>
                        {tv.location && (
                          <>
                            <span className="text-muted-foreground text-xs">
                              ·
                            </span>
                            <span className="text-xs text-muted-foreground truncate">
                              {tv.location}
                            </span>
                          </>
                        )}
                      </div>
                      {tv.user && (
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          {tv.user.firstName} {tv.user.lastName}
                        </p>
                      )}
                    </div>
                    {isSelected && (
                      <CheckCircle2 className="h-5 w-5 text-primary flex-shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function PlaylistDashboard() {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [televisions, setTelevisions] = useState<Television[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [ownerFilter, setOwnerFilter] = useState("all");
  /** Identifiant d'utilisateur, ou "all". */
  const [userFilter, setUserFilter] = useState("all");
  /** Identifiant d'écran, ou "all". */
  const [tvFilter, setTvFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"recent" | "name" | "medias">("recent");
  const [groupBy, setGroupBy] = useState<"none" | "user" | "tv">("none");

  const [editingPlaylist, setEditingPlaylist] = useState<Playlist | null>(null);
  const [assigningPlaylist, setAssigningPlaylist] = useState<Playlist | null>(
    null,
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const fetchData = async () => {
    // `Promise.allSettled` et non `Promise.all` : `GET /televisions/dashboard`
    // est désormais réservé aux ADMIN (televisions.controller.ts:45). Avec
    // `Promise.all`, son 403 rejetait l'ensemble et la page restait
    // ENTIÈREMENT vide, playlists comprises, alors que `GET /users` — qui les
    // porte — avait parfaitement répondu.
    const [usersResult, tvsResult] = await Promise.allSettled([
      api.get("/users"),
      api.get("/televisions/dashboard"),
    ]);

    if (usersResult.status === "fulfilled") {
      const allPlaylists: Playlist[] = (
        (usersResult.value.data as any[]) ?? []
      ).flatMap((user: any) =>
        (user.playlists ?? []).map((playlist: any) => ({
          ...playlist,
          items: playlist.items ?? [],
          televisions: playlist.televisions ?? [],
          schedules: playlist.schedules ?? [],
          user: {
            id: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            company: user.company,
          },
        })),
      );
      setPlaylists(allPlaylists);
    } else {
      toast.error(
        extractApiError(
          usersResult.reason,
          "Erreur lors du chargement des playlists",
        ),
      );
    }

    if (tvsResult.status === "fulfilled") {
      setTelevisions(tvsResult.value.data ?? []);
    } else {
      // Repli sur le parc de l'utilisateur : le dialogue « Assigner aux écrans »
      // est inutilisable sans liste d'écrans. Le message dit explicitement que
      // la vue est réduite, pour ne pas laisser croire à un parc vide.
      const status = tvsResult.reason?.response?.status;
      try {
        const { data } = await api.get("/televisions/me");
        setTelevisions(data ?? []);
        if (status === 403) {
          toast.warning(
            "Vue administrateur refusée : seuls vos écrans sont proposés à l'assignation",
          );
        }
      } catch (error: any) {
        setTelevisions([]);
        toast.error(
          extractApiError(
            error,
            status === 403
              ? "Accès refusé : la liste complète des écrans nécessite un compte administrateur"
              : "Erreur lors du chargement des écrans",
          ),
        );
      }
    }

    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  const handleSaveEdit = (updated: Playlist) => {
    setPlaylists((prev) =>
      prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)),
    );
  };

  const handleAssigned = (
    playlistId: string,
    assignments: TelevisionReference[],
  ) => {
    setPlaylists((prev) =>
      prev.map((p) =>
        p.id === playlistId ? { ...p, televisions: assignments } : p,
      ),
    );
  };

  const handleDelete = async () => {
    if (!deletingId) return;
    try {
      await api.delete(`/playlists/${deletingId}`);
      setPlaylists((prev) => prev.filter((p) => p.id !== deletingId));
      toast.success("Playlist supprimée");
    } catch (error: any) {
      toast.error(extractApiError(error, "Erreur lors de la suppression"));
    } finally {
      setIsDeleteOpen(false);
      setDeletingId(null);
    }
  };

  const openEdit = (p: Playlist) => {
    setEditingPlaylist(p);
    setIsEditOpen(true);
  };
  const openAssign = (p: Playlist) => {
    setAssigningPlaylist(p);
    setIsAssignOpen(true);
  };
  const openDelete = (id: string) => {
    setDeletingId(id);
    setIsDeleteOpen(true);
  };

  // Unique companies for filter
  const uniqueOwners = useMemo(() => {
    const companies = [
      ...new Set(playlists.map((p) => p.user?.company).filter(Boolean)),
    ] as string[];
    return companies.sort();
  }, [playlists]);

  /**
   * Écrans assignés, par playlist — reconstruits depuis la liste des ÉCRANS.
   *
   * `playlist.televisions` ne peut pas servir : les playlists viennent de
   * `GET /users`, dont l'`include` ne descend pas jusqu'aux assignations. Ce
   * tableau est donc toujours vide, ce qui rendait muettes la section « Écrans
   * assignés » des cartes et la statistique « Assignées à une TV », et aurait
   * rendu un filtre par écran incapable de trouver quoi que ce soit.
   *
   * `GET /televisions/dashboard` porte la même relation dans l'autre sens :
   * chaque écran liste ses playlists. On la retourne une fois pour toutes.
   */
  const tvsByPlaylist = useMemo(() => {
    const map = new Map<string, Television[]>();
    (televisions as any[]).forEach((tv) => {
      (tv?.playlists ?? []).forEach((assignment: any) => {
        const playlistId = assignment?.playlistId;
        if (!playlistId) return;
        const list = map.get(playlistId) ?? [];
        list.push(tv);
        map.set(playlistId, list);
      });
    });
    return map;
  }, [televisions]);

  const assignedTvsOf = (playlistId: string): Television[] =>
    tvsByPlaylist.get(playlistId) ?? [];

  /** Utilisateurs présents dans les playlists, pour le filtre et le regroupement. */
  const uniqueUsers = useMemo(() => {
    const byId = new Map<string, PlaylistUser>();
    playlists.forEach((p) => {
      if (p.user?.id) byId.set(p.user.id, p.user);
    });
    return [...byId.values()].sort((a, b) =>
      userLabel(a).localeCompare(userLabel(b), "fr"),
    );
  }, [playlists]);

  /** Écrans qui portent au moins une playlist, pour le filtre et le regroupement. */
  const usableTelevisions = useMemo(
    () =>
      [...televisions]
        .filter((tv) => tvsByPlaylist.has(tv.id))
        .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "fr")),
    [televisions, tvsByPlaylist],
  );

  const filtered = useMemo(() => {
    const needle = searchTerm.trim().toLowerCase();

    return playlists.filter((p) => {
      const matchSearch =
        !needle ||
        p.name?.toLowerCase().includes(needle) ||
        p.description?.toLowerCase().includes(needle) ||
        p.user?.firstName?.toLowerCase().includes(needle) ||
        p.user?.lastName?.toLowerCase().includes(needle) ||
        p.user?.email?.toLowerCase().includes(needle) ||
        p.user?.company?.toLowerCase().includes(needle) ||
        // La recherche couvre aussi le nom des écrans : c'est le réflexe le
        // plus direct pour « quelles playlists tournent sur cet écran ? ».
        assignedTvsOf(p.id).some((tv) =>
          tv.name?.toLowerCase().includes(needle),
        );

      const matchStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && p.isActive) ||
        (statusFilter === "inactive" && !p.isActive);

      const matchOwner =
        ownerFilter === "all" || p.user?.company === ownerFilter;

      const matchUser = userFilter === "all" || p.user?.id === userFilter;

      const matchTv =
        tvFilter === "all" ||
        // "none" isole les playlists qu'aucun écran ne diffuse — celles qui
        // dorment sans qu'on s'en aperçoive.
        (tvFilter === "none"
          ? assignedTvsOf(p.id).length === 0
          : assignedTvsOf(p.id).some((tv) => tv.id === tvFilter));

      return matchSearch && matchStatus && matchOwner && matchUser && matchTv;
    });
  }, [
    playlists,
    searchTerm,
    statusFilter,
    ownerFilter,
    userFilter,
    tvFilter,
    tvsByPlaylist,
  ]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    if (sortBy === "name") {
      list.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "fr"));
    } else if (sortBy === "medias") {
      list.sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0));
    } else {
      list.sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    }
    return list;
  }, [filtered, sortBy]);

  /**
   * Regroupement en sections.
   *
   * Une playlist diffusée sur plusieurs écrans apparaît dans CHAQUE section
   * d'écran : c'est la réalité de la diffusion, et la masquer sous un seul
   * écran donnerait une vue fausse du parc.
   */
  const groups = useMemo<PlaylistGroup[]>(() => {
    if (groupBy === "none") {
      return [{ key: "all", label: "", playlists: sorted }];
    }

    if (groupBy === "user") {
      const buckets = new Map<string, PlaylistGroup>();
      sorted.forEach((p) => {
        const key = p.user?.id ?? "unknown";
        const bucket = buckets.get(key) ?? {
          key,
          label: p.user ? userLabel(p.user) : "Sans propriétaire",
          playlists: [],
          user: p.user,
        };
        bucket.playlists.push(p);
        buckets.set(key, bucket);
      });
      return [...buckets.values()].sort((a, b) =>
        a.label.localeCompare(b.label, "fr"),
      );
    }

    const buckets = new Map<string, PlaylistGroup>();
    const orphans: Playlist[] = [];

    sorted.forEach((p) => {
      const tvs = assignedTvsOf(p.id);
      if (tvs.length === 0) {
        orphans.push(p);
        return;
      }
      tvs.forEach((tv) => {
        const bucket = buckets.get(tv.id) ?? {
          key: tv.id,
          label: tv.name ?? "Écran",
          playlists: [],
          tv,
        };
        bucket.playlists.push(p);
        buckets.set(tv.id, bucket);
      });
    });

    const result = [...buckets.values()].sort((a, b) =>
      a.label.localeCompare(b.label, "fr"),
    );

    // Toujours en dernier : c'est un fourre-tout, pas un écran.
    if (orphans.length > 0) {
      result.push({
        key: "unassigned",
        label: "Aucun écran assigné",
        playlists: orphans,
      });
    }
    return result;
  }, [sorted, groupBy, tvsByPlaylist]);

  /**
   * Sections REPLIÉES, et non dépliées.
   *
   * Stocker le négatif fait qu'une section nouvellement apparue — changement de
   * filtre, de regroupement, ou playlist créée entre-temps — s'affiche dépliée
   * par défaut, sans avoir à synchroniser cet état avec la liste des groupes.
   */
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    () => new Set(),
  );

  const toggleGroup = (key: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const collapseAll = () =>
    setCollapsedGroups(new Set(groups.map((g) => g.key)));
  const expandAll = () => setCollapsedGroups(new Set());

  const allCollapsed =
    groups.length > 0 && groups.every((g) => collapsedGroups.has(g.key));

  const hasActiveFilters =
    Boolean(searchTerm) ||
    statusFilter !== "all" ||
    ownerFilter !== "all" ||
    userFilter !== "all" ||
    tvFilter !== "all";

  const resetFilters = () => {
    setSearchTerm("");
    setStatusFilter("all");
    setOwnerFilter("all");
    setUserFilter("all");
    setTvFilter("all");
  };

  // Stats
  const totalMedias = playlists.reduce((s, p) => s + (p.items?.length ?? 0), 0);
  const activeCount = playlists.filter((p) => p.isActive).length;
  // Compté sur la relation reconstruite : `p.televisions` étant toujours vide,
  // cette statistique affichait invariablement 0.
  const assignedCount = playlists.filter(
    (p) => assignedTvsOf(p.id).length > 0,
  ).length;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <RefreshCw className="h-8 w-8 animate-spin text-primary" />
        <span className="text-muted-foreground">Chargement des playlists…</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-500/10">
            <ListMusic className="h-6 w-6 text-violet-500" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Toutes les playlists
            </h1>
            <p className="text-sm text-muted-foreground">
              {playlists.length} playlist{playlists.length !== 1 ? "s" : ""} sur
              la plateforme
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            <RefreshCw
              className={cn("h-4 w-4 mr-1.5", refreshing && "animate-spin")}
            />
            Actualiser
          </Button>
          {/* Chemin absolu : cette page est montée sur
              /dashboard/playlists/manage, un `to="create"` relatif visait donc
              /dashboard/playlists/manage/create, qui n'existe pas. */}
          <Link to="/dashboard/playlists/create">
            <Button size="sm">
              <Plus className="h-4 w-4 mr-1.5" />
              Nouvelle playlist
            </Button>
          </Link>
        </div>
      </div>

      {/* Stats */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: "Total",
            value: playlists.length,
            icon: ListMusic,
            color: "text-violet-500",
            bg: "bg-violet-500/10",
          },
          {
            label: "Actives",
            value: activeCount,
            icon: Radio,
            color: "text-emerald-500",
            bg: "bg-emerald-500/10",
          },
          {
            label: "Assignées à une TV",
            value: assignedCount,
            icon: Tv,
            color: "text-blue-500",
            bg: "bg-blue-500/10",
          },
          {
            label: "Médias au total",
            value: totalMedias,
            icon: ImageIcon,
            color: "text-orange-500",
            bg: "bg-orange-500/10",
          },
        ].map(({ label, value, icon: Icon, color, bg }) => (
          <Card key={label} className="border-0 shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {label}
              </CardTitle>
              <div
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-lg",
                  bg,
                )}
              >
                <Icon className={cn("h-5 w-5", color)} />
              </div>
            </CardHeader>
            <div className="px-6 pb-4">
              <div className="text-2xl font-bold">{value}</div>
            </div>
          </Card>
        ))}
      </div>

      {/* Filters — deux rangées : la recherche seule en haut, les listes en
          dessous. Alignées sur une seule ligne, les cinq contrôles se
          comprimaient jusqu'à tronquer leurs propres libellés. */}
      <Card className="p-4 space-y-3">
        <div className="flex gap-3 items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Rechercher par nom, description, propriétaire, écran…"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9"
            />
          </div>
          {hasActiveFilters && (
            <Button
              variant="outline"
              size="sm"
              onClick={resetFilters}
              className="gap-1 flex-shrink-0"
            >
              <X className="h-3.5 w-3.5" />
              Réinitialiser
            </Button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-auto min-w-[160px]">
              <SelectValue placeholder="Statut" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les statuts</SelectItem>
              <SelectItem value="active">Actives</SelectItem>
              <SelectItem value="inactive">Inactives</SelectItem>
            </SelectContent>
          </Select>

          <Select value={userFilter} onValueChange={setUserFilter}>
            <SelectTrigger className="w-auto min-w-[190px]">
              <SelectValue placeholder="Utilisateur" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les utilisateurs</SelectItem>
              {uniqueUsers.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {userLabel(u)}
                  {u.company ? ` — ${u.company}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={tvFilter} onValueChange={setTvFilter}>
            <SelectTrigger className="w-auto min-w-[180px]">
              <SelectValue placeholder="Écran" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les écrans</SelectItem>
              <SelectItem value="none">Aucun écran assigné</SelectItem>
              {usableTelevisions.map((tv) => (
                <SelectItem key={tv.id} value={tv.id}>
                  {tv.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {uniqueOwners.length > 0 && (
            <Select value={ownerFilter} onValueChange={setOwnerFilter}>
              <SelectTrigger className="w-auto min-w-[180px]">
                <SelectValue placeholder="Société" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes les sociétés</SelectItem>
                {uniqueOwners.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <div className="ml-auto flex flex-wrap gap-2">
            <Select
              value={sortBy}
              onValueChange={(v) => setSortBy(v as typeof sortBy)}
            >
              <SelectTrigger className="w-auto min-w-[195px]">
                <SelectValue placeholder="Trier" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="recent">Modifiées récemment</SelectItem>
                <SelectItem value="name">Nom (A → Z)</SelectItem>
                <SelectItem value="medias">Nombre de médias</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={groupBy}
              onValueChange={(v) => setGroupBy(v as typeof groupBy)}
            >
              <SelectTrigger className="w-auto min-w-[190px]">
                <SelectValue placeholder="Grouper" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sans regroupement</SelectItem>
                <SelectItem value="user">Grouper par utilisateur</SelectItem>
                <SelectItem value="tv">Grouper par écran</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {filtered.length !== playlists.length && (
          <p className="text-xs text-muted-foreground">
            {filtered.length} résultat{filtered.length !== 1 ? "s" : ""} sur{" "}
            {playlists.length}
          </p>
        )}
      </Card>

      {/* Playlist grid */}
      {filtered.length === 0 ? (
        <Card className="py-16">
          <div className="text-center space-y-3">
            <ListMusic className="h-12 w-12 mx-auto text-muted-foreground" />
            <h3 className="text-lg font-semibold">Aucune playlist trouvée</h3>
            <p className="text-sm text-muted-foreground">
              {hasActiveFilters
                ? "Modifiez vos critères de recherche"
                : "Aucune playlist enregistrée sur la plateforme"}
            </p>
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          {/* Commandes globales : sans elles, replier un parc de vingt écrans
              demanderait vingt clics. Masquées hors regroupement, où il n'y a
              qu'une seule section sans en-tête. */}
          {groupBy !== "none" && groups.length > 1 && (
            <div className="flex items-center justify-end gap-2">
              <span className="text-xs text-muted-foreground">
                {groups.length} section{groups.length > 1 ? "s" : ""}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={allCollapsed ? expandAll : collapseAll}
              >
                {allCollapsed ? "Tout déplier" : "Tout replier"}
              </Button>
            </div>
          )}

          {groups.map((group) => {
            const isCollapsed = collapsedGroups.has(group.key);
            const activeInGroup = group.playlists.filter(
              (p) => p.isActive,
            ).length;

            return (
              <section key={group.key} className="space-y-3">
                {group.label && (
                  /* Conteneur NON interactif, avec un bouton de repli et un
                     lien de compte côte à côte. L'en-tête était un `<button>`
                     englobant : y imbriquer un lien aurait produit un contrôle
                     interactif dans un autre, ce que HTML interdit et dont le
                     comportement clavier est indéfini. */
                  <div
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg border bg-surface-card/60 px-4 py-3 transition-colors",
                      "hover:bg-surface-card",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.key)}
                      aria-expanded={!isCollapsed}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                    >
                      <ChevronDown
                        className={cn(
                          "h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform",
                          isCollapsed && "-rotate-90",
                        )}
                      />

                      <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-background border">
                        {group.tv ? (
                          <Monitor className="h-4 w-4" />
                        ) : (
                          <User className="h-4 w-4" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="clay-title-sm truncate">{group.label}</p>
                        {/* Sous-titre porté par l'entité du regroupement : la
                            société et le courriel pour un utilisateur, la
                            localisation pour un écran. */}
                        <p className="text-xs text-muted-foreground truncate">
                          {group.user
                            ? [group.user.company, group.user.email]
                                .filter(Boolean)
                                .join(" · ")
                            : (group.tv?.location ?? "")}
                        </p>
                      </div>
                    </button>

                    <div className="flex flex-shrink-0 items-center gap-2">
                      {group.user && (
                        <Link
                          to={userAccountPath(group.user.id)}
                          title="Voir le compte de cet utilisateur"
                          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <User className="h-3.5 w-3.5" />
                          Voir le compte
                        </Link>
                      )}
                      {group.tv && (
                        <Badge
                          variant={
                            group.tv.status === "ONLINE"
                              ? undefined
                              : "secondary"
                          }
                          className={cn(
                            "text-xs gap-1",
                            group.tv.status === "ONLINE" &&
                              "bg-success/10 text-success border border-success/30 hover:bg-success/10",
                          )}
                        >
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              group.tv.status === "ONLINE"
                                ? "bg-success"
                                : "bg-muted-foreground",
                            )}
                          />
                          {group.tv.status === "ONLINE"
                            ? "En ligne"
                            : "Hors ligne"}
                        </Badge>
                      )}
                      {activeInGroup > 0 && (
                        <Badge className="bg-success/10 text-success border border-success/30 hover:bg-success/10 text-xs">
                          {activeInGroup} active{activeInGroup > 1 ? "s" : ""}
                        </Badge>
                      )}
                      <Badge variant="secondary" className="text-xs">
                        {group.playlists.length} playlist
                        {group.playlists.length > 1 ? "s" : ""}
                      </Badge>
                    </div>
                  </div>
                )}

                {!isCollapsed && (
                  <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
                    {group.playlists.map((playlist) => (
                      <PlaylistCard
                        // La clé inclut la section : groupées par écran, une
                        // même playlist diffusée sur deux écrans apparaît dans
                        // les deux, et son seul identifiant serait en double.
                        key={`${group.key}:${playlist.id}`}
                        playlist={playlist}
                        assignedTvs={assignedTvsOf(playlist.id)}
                        onEdit={() => openEdit(playlist)}
                        onAssign={() => openAssign(playlist)}
                        onDelete={() => openDelete(playlist.id)}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Dialogs */}
      <EditPlaylistDialog
        playlist={editingPlaylist}
        open={isEditOpen}
        onOpenChange={setIsEditOpen}
        onSave={handleSaveEdit}
      />
      <AssignTVDialog
        playlist={assigningPlaylist}
        televisions={televisions}
        open={isAssignOpen}
        onOpenChange={setIsAssignOpen}
        onAssigned={handleAssigned}
      />
      <AlertDialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer la playlist ?</AlertDialogTitle>
            <AlertDialogDescription>
              Cette action est irréversible. La playlist et toutes ses
              associations seront supprimées.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ─── Playlist Card ─────────────────────────────────────────────────────────────

function MediaThumb({ item }: { item: PlaylistItem }) {
  const src =
    item.media?.type === "IMAGE"
      ? (item.media.s3Url ?? item.media.thumbnail)
      : item.media?.thumbnail;

  return (
    <div className="relative aspect-square rounded-md overflow-hidden border bg-muted flex-shrink-0 group">
      {src ? (
        <img
          src={baseURL + src}
          alt={item.media?.title ?? ""}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          {item.media?.type === "VIDEO" ? (
            <Video className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ImageIcon className="h-4 w-4 text-muted-foreground" />
          )}
        </div>
      )}
      {item.media?.type === "VIDEO" && (
        <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
          <Play className="h-3.5 w-3.5 text-white fill-white" />
        </div>
      )}
      {item.media?.title && (
        <div className="absolute bottom-0 left-0 right-0 bg-black/60 px-1.5 py-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <p className="text-white text-[9px] truncate">{item.media.title}</p>
        </div>
      )}
    </div>
  );
}

function PlaylistCard({
  playlist,
  assignedTvs,
  onEdit,
  onAssign,
  onDelete,
}: {
  playlist: Playlist;
  /**
   * Écrans qui diffusent cette playlist, calculés par la page depuis la liste
   * des écrans. `playlist.televisions` n'est PAS utilisable ici : les playlists
   * viennent de `GET /users`, qui ne descend pas jusqu'aux assignations, si
   * bien que ce tableau reste vide et que la section ci-dessous ne s'affichait
   * jamais.
   */
  assignedTvs: Television[];
  onEdit: () => void;
  onAssign: () => void;
  onDelete: () => void;
}) {
  const navigate = useNavigate();
  const detailPath = playlistDetailPath(playlist.id);

  // La carte entière est cliquable, mais elle contient des contrôles (menu,
  // boutons d'action) : sans stopPropagation, chacun déclencherait aussi la
  // navigation vers le détail.
  const stopPropagation = (e: React.MouseEvent) => e.stopPropagation();

  const items = playlist.items ?? [];
  const tvs = assignedTvs;
  const imageCount = items.filter((i) => i.media?.type === "IMAGE").length;
  const videoCount = items.filter((i) => i.media?.type === "VIDEO").length;
  const previewItems = items.slice(0, 8);
  const remaining = items.length - 8;

  // `Media.duration` est stocké en MILLISECONDES par le serveur (le commentaire
  // « in seconds » du schéma est périmé) : `changeDurationMedia` valide 1000 à
  // 600000 ms, `createMultiple` écrit `duration * 1000` et `update` met 3000 par
  // défaut pour une image. Sans cette division, 10 s de média s'affichaient
  // « 166min ».
  const formatDuration = (ms: number) => {
    const totalSeconds = Math.round(ms / 1000);
    const m = Math.floor(totalSeconds / 60);
    return m > 0 ? `${m}min` : `${totalSeconds}s`;
  };
  const totalDuration = items.reduce(
    (acc, i) => acc + (i.media?.duration ?? 0),
    0,
  );

  return (
    <Card
      role="link"
      tabIndex={0}
      aria-label={`Voir le détail de la playlist ${playlist.name}`}
      onClick={() => navigate(detailPath)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          navigate(detailPath);
        }
      }}
      className={cn(
        "overflow-hidden transition-all hover:shadow-md flex flex-col",
        "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        playlist.isActive ? "border-emerald-200" : "border-border",
      )}
    >
      {playlist.isActive && <div className="h-0.5 bg-emerald-500" />}

      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-500/10 flex-shrink-0">
              <ListMusic className="h-4 w-4 text-violet-500" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-sm truncate">{playlist.name}</p>
              {playlist.description && (
                <p className="text-xs text-muted-foreground line-clamp-1">
                  {playlist.description}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            {playlist.isActive ? (
              <Badge className="bg-emerald-500/10 text-emerald-600 border border-emerald-200 hover:bg-emerald-500/10 text-xs">
                Active
              </Badge>
            ) : (
              <Badge variant="secondary" className="text-xs">
                Inactive
              </Badge>
            )}
            {/* Le menu est rendu dans un portail, mais son déclencheur reste
                un enfant de la carte : sans stopPropagation, l'ouvrir
                naviguerait vers le détail. */}
            <div onClick={stopPropagation}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-7 w-7">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => navigate(detailPath)}>
                    <Eye className="mr-2 h-4 w-4" /> Voir le détail
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onEdit}>
                    <Pencil className="mr-2 h-4 w-4" /> Modifier
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onAssign}>
                    <Tv className="mr-2 h-4 w-4" /> Assigner à une TV
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={onDelete}
                    className="text-destructive focus:text-destructive"
                  >
                    <Trash2 className="mr-2 h-4 w-4" /> Supprimer
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 pt-0 flex-1 flex flex-col">
        {/* ── Propriétaire ── */}
        {playlist.user && (
          <div className="rounded-xl border bg-muted/30 p-3 space-y-1.5">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Propriétaire
            </p>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/10 flex-shrink-0">
                <User className="h-4 w-4 text-blue-500" />
              </div>
              <div className="min-w-0">
                {/* Le nom mène à la fiche du compte. `stopPropagation` est
                    indispensable : la carte entière navigue vers le détail de
                    la playlist, et sans lui le clic partirait aussi là-bas. */}
                <Link
                  to={userAccountPath(playlist.user.id)}
                  onClick={stopPropagation}
                  className="text-sm font-semibold truncate block hover:underline underline-offset-2"
                  title="Voir le compte de cet utilisateur"
                >
                  {userLabel(playlist.user)}
                </Link>
                <div className="flex items-center gap-2 flex-wrap">
                  {playlist.user.company && (
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Building2 className="h-3 w-3" />
                      {playlist.user.company}
                    </span>
                  )}
                  <span className="flex items-center gap-1 text-xs text-muted-foreground truncate">
                    <Mail className="h-3 w-3 flex-shrink-0" />
                    {playlist.user.email}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── Aperçu médias ── */}
        {items.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Contenu ({items.length})
              </p>
              <div className="flex items-center gap-2">
                {totalDuration > 0 && (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {formatDuration(totalDuration)}
                  </span>
                )}
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {previewItems.map((item) => (
                <MediaThumb key={item.id} item={item} />
              ))}
              {remaining > 0 && (
                <div className="aspect-square rounded-md bg-muted border flex items-center justify-center">
                  <span className="text-xs font-semibold text-muted-foreground">
                    +{remaining}
                  </span>
                </div>
              )}
            </div>
            <div className="flex gap-2 flex-wrap">
              {imageCount > 0 && (
                <Badge className="bg-blue-500/10 text-blue-600 border border-blue-200 hover:bg-blue-500/10 gap-1 text-xs">
                  <ImageIcon className="h-3 w-3" /> {imageCount} image
                  {imageCount > 1 ? "s" : ""}
                </Badge>
              )}
              {videoCount > 0 && (
                <Badge className="bg-purple-500/10 text-purple-600 border border-purple-200 hover:bg-purple-500/10 gap-1 text-xs">
                  <Video className="h-3 w-3" /> {videoCount} vidéo
                  {videoCount > 1 ? "s" : ""}
                </Badge>
              )}
              {playlist.shuffleMode && (
                <Badge variant="outline" className="gap-1 text-xs">
                  <Shuffle className="h-3 w-3" /> Aléatoire
                </Badge>
              )}
              <Badge variant="outline" className="gap-1 text-xs">
                <Repeat className="h-3 w-3" />{" "}
                {getRepeatLabel(playlist.repeatMode)}
              </Badge>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-4 rounded-xl border border-dashed gap-1.5 text-muted-foreground">
            <ImageIcon className="h-6 w-6" />
            <p className="text-xs">Aucun média</p>
          </div>
        )}

        {/* ── TVs assignées ── */}
        {tvs.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Écrans assignés ({tvs.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {tvs.slice(0, 4).map((tv) => (
                <span
                  key={tv.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-ochre/25 border border-brand-ochre/40 text-foreground text-xs font-medium"
                >
                  <Monitor className="h-2.5 w-2.5" />
                  {tv.name ?? "Écran"}
                </span>
              ))}
              {tvs.length > 4 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-muted text-xs text-muted-foreground">
                  +{tvs.length - 4}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="flex-1" />

        <Separator />

        {/* ── Actions ── */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {formatDate(playlist.updatedAt)}
          </span>
          <div className="flex gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs px-2.5"
              onClick={(e) => {
                e.stopPropagation();
                onEdit();
              }}
            >
              <Pencil className="h-3 w-3 mr-1" /> Modifier
            </Button>
            <Button
              size="sm"
              className="h-7 text-xs px-2.5"
              onClick={(e) => {
                e.stopPropagation();
                onAssign();
              }}
            >
              <Tv className="h-3 w-3 mr-1" /> Assigner
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default PlaylistDashboard;
