import React, { useState, useEffect, useMemo, type ElementType } from 'react';
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { toast } from "sonner";
import {
  Plus, Monitor, Wifi, WifiOff, Play, Volume2,
  LayoutGrid, Table as TableIcon, Filter, X, MapPin, User,
  Pencil, Check, Loader2, Info, Calendar, Clock, Eye, Repeat,
  Power, PowerOff, ChevronRight, Trash2,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import api from '@/scripts/fetch.api';
import { powerTv } from '@/scripts/socket';
import { useTvRealtime } from '@/hooks/useTvRealtime';

// ─── Edit Dialog sub-components ──────────────────────────────────────────────

function EditSection({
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
        <div className={cn("flex h-8 w-8 items-center justify-center rounded-lg flex-shrink-0", bgClass)}>
          <Icon className={cn("h-4 w-4", iconClass)} />
        </div>
        <h3 className="font-semibold text-sm">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function OptionChips({
  options,
  value,
  onChange,
  activeClass = "bg-primary/10 text-primary border-primary/30",
}: {
  options: { label: string; value: any }[];
  value: any;
  onChange: (v: any) => void;
  activeClass?: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={cn(
            "px-3 py-1.5 rounded-full text-xs font-semibold border transition-all",
            value === opt.value
              ? activeClass
              : "bg-muted text-muted-foreground border-border hover:border-primary/20 hover:bg-accent"
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function SwitchRow({
  icon: Icon,
  title,
  description,
  checked,
  onChange,
  iconClass = "text-primary",
  bgClass = "bg-primary/10",
}: {
  icon: ElementType;
  title: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  iconClass?: string;
  bgClass?: string;
}) {
  return (
    <div className="flex items-center justify-between rounded-xl border bg-muted/30 p-3 gap-3">
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div className={cn("flex h-9 w-9 items-center justify-center rounded-lg flex-shrink-0", bgClass)}>
          <Icon className={cn("h-4 w-4", iconClass)} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

// ─── EditTVDialog ─────────────────────────────────────────────────────────────

// Valeurs strictement alignées sur l'enum Prisma `Resolution`
// (HD_720P | HD_1080P | UHD_4K) : toute autre valeur fait échouer le PATCH.
const RESOLUTION_OPTIONS = [
  { label: "HD 720p", value: "HD_720P" },
  { label: "Full HD 1080p", value: "HD_1080P" },
  { label: "4K Ultra HD", value: "UHD_4K" },
];
const ORIENTATION_OPTIONS = [
  { label: "Paysage", value: "LANDSCAPE" },
  { label: "Portrait", value: "PORTRAIT" },
];
const TRANSITION_OPTIONS = [
  { label: "Fondu", value: "FADE" },
  { label: "Glissement", value: "SLIDE" },
  { label: "Zoom", value: "ZOOM" },
  { label: "Aucune", value: "NONE" },
];
const DAY_LABELS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];

function EditTVDialog({
  tv,
  open,
  onOpenChange,
  onSave,
}: {
  tv: any;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSave: (updated: any) => void;
}) {
  const [formData, setFormData] = useState({
    id: "",
    name: "",
    description: "",
    resolution: "HD_1080P",
    orientation: "LANDSCAPE",
    volume: 50,
    autoPlay: false,
    loop: false,
    transition: "FADE",
    // "" = programmation désactivée ; envoyé en null au serveur
    powerOnTime: "",
    powerOffTime: "",
  });
  const [isLoading, setIsLoading] = useState(false);
  const [schedules, setSchedules] = useState<any[]>([]);

  useEffect(() => {
    if (open && tv) {
      setFormData({
        id: tv.id ?? "",
        name: tv.name ?? "",
        description: tv.description ?? "",
        resolution: tv.resolution ?? "HD_1080P",
        orientation: tv.orientation ?? "LANDSCAPE",
        volume: tv.volume ?? 50,
        autoPlay: tv.autoPlay ?? false,
        loop: tv.loop ?? false,
        transition: tv.transition ?? "FADE",
        // <input type="time"> n'accepte que "HH:mm" (ou "HH:mm:ss") : on tronque
        // au cas où la base contiendrait des secondes.
        powerOnTime: (tv.powerOnTime ?? "").slice(0, 5),
        powerOffTime: (tv.powerOffTime ?? "").slice(0, 5),
      });
      api.get(`/schedules/tv/${tv.id}`)
        .then((res) => setSchedules(res.data))
        .catch(() => setSchedules([]));
    }
  }, [open, tv]);

  const update = (field: string, value: any) =>
    setFormData((prev) => ({ ...prev, [field]: value }));

  const toggleSchedule = async (scheduleId: string, current: boolean) => {
    try {
      const response = await api.patch(`/schedules/${scheduleId}`, {
        isActive: !current,
      });
      // `SchedulesService.update` RENVOIE `new Error(...)` au lieu de le lever
      // quand le planning n'appartient pas à l'utilisateur (schedules.service.ts:92) :
      // Nest sérialise cet objet en `{}` avec un statut 200. Sans ce contrôle,
      // l'interrupteur basculait sur une modification jamais appliquée.
      const data = response?.data;
      if (!data || typeof data !== "object" || !("id" in data)) {
        throw new Error(
          "Modification refusée : cette programmation appartient à un autre utilisateur.",
        );
      }
      setSchedules((prev) =>
        prev.map((s) => (s.id === scheduleId ? { ...s, isActive: !current } : s))
      );
    } catch (error: any) {
      const serverMessage = error?.response?.data?.message;
      toast.error(
        (Array.isArray(serverMessage)
          ? serverMessage.join(" · ")
          : typeof serverMessage === "string" && serverMessage
            ? serverMessage
            : error?.message) || "Impossible de modifier la programmation",
      );
    }
  };

  const handleSave = async () => {
    if (!formData.name.trim()) {
      toast.error("Le nom de la télévision est requis");
      return;
    }
    setIsLoading(true);
    try {
      // Un champ horaire vidé doit remettre la colonne à null (= programmation
      // désactivée) et non enregistrer la chaîne vide.
      const payload = {
        ...formData,
        powerOnTime: formData.powerOnTime || null,
        powerOffTime: formData.powerOffTime || null,
      };
      await api.patch("/televisions/" + formData.id, payload);
      onSave({ ...tv, ...payload, updatedAt: new Date().toISOString() });
      toast.success("Télévision mise à jour avec succès");
      onOpenChange(false);
    } catch {
      toast.error("Impossible de mettre à jour la télévision");
    } finally {
      setIsLoading(false);
    }
  };

  if (!tv) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg p-0 gap-0 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <DialogTitle className="flex items-center gap-2.5 text-base">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
              <Monitor className="h-4 w-4 text-primary" />
            </div>
            Modifier la télévision
          </DialogTitle>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={isLoading}
            className="h-8 px-3"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span className="ml-1.5">{isLoading ? "Enregistrement..." : "Enregistrer"}</span>
          </Button>
        </div>

        <ScrollArea className="max-h-[75vh]">
          <div className="px-5 py-5 space-y-6">

            {/* ── Informations générales ── */}
            <EditSection icon={Info} title="Informations générales" iconClass="text-foreground" bgClass="bg-brand-lavender/25">
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground uppercase tracking-wide">Nom *</Label>
                  <Input
                    value={formData.name}
                    onChange={(e) => update("name", e.target.value)}
                    placeholder="Ex: Samsung TV Salon"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground uppercase tracking-wide">Description</Label>
                  <Textarea
                    value={formData.description}
                    onChange={(e) => update("description", e.target.value)}
                    placeholder="Description optionnelle…"
                    rows={2}
                    className="resize-none"
                  />
                </div>
              </div>
            </EditSection>

            <Separator />

            {/* ── Paramètres d'affichage ── */}
            <EditSection icon={Monitor} title="Paramètres d'affichage" iconClass="text-foreground" bgClass="bg-brand-mint/40">
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground uppercase tracking-wide">Résolution</Label>
                  <OptionChips
                    options={RESOLUTION_OPTIONS}
                    value={formData.resolution}
                    onChange={(v) => update("resolution", v)}
                    activeClass="bg-primary text-primary-foreground border-primary"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground uppercase tracking-wide">Orientation</Label>
                  <OptionChips
                    options={ORIENTATION_OPTIONS}
                    value={formData.orientation}
                    onChange={(v) => update("orientation", v)}
                    activeClass="bg-primary text-primary-foreground border-primary"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground uppercase tracking-wide">Transition</Label>
                  <OptionChips
                    options={TRANSITION_OPTIONS}
                    value={formData.transition}
                    onChange={(v) => update("transition", v)}
                    activeClass="bg-primary text-primary-foreground border-primary"
                  />
                </div>
              </div>
            </EditSection>

            <Separator />

            {/* ── Volume ── */}
            <EditSection icon={Volume2} title={`Volume : ${formData.volume}%`} iconClass="text-foreground" bgClass="bg-brand-peach/40">
              <div className="space-y-1.5 px-1">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={formData.volume}
                  onChange={(e) => update("volume", parseInt(e.target.value))}
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-muted [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:cursor-pointer"
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>0%</span>
                  <span>100%</span>
                </div>
              </div>
            </EditSection>

            <Separator />

            {/* ── Paramètres de lecture ── */}
            <EditSection icon={Play} title="Paramètres de lecture" iconClass="text-foreground" bgClass="bg-brand-pink/20">
              <div className="space-y-2.5">
                <SwitchRow
                  icon={Play}
                  title="Lecture automatique"
                  description="Démarre automatiquement la lecture"
                  checked={formData.autoPlay}
                  onChange={(v) => update("autoPlay", v)}
                  iconClass="text-foreground"
                  bgClass="bg-brand-lavender/25"
                />
                <SwitchRow
                  icon={Repeat}
                  title="Lecture en boucle"
                  description="Répète la lecture indéfiniment"
                  checked={formData.loop}
                  onChange={(v) => update("loop", v)}
                  iconClass="text-foreground"
                  bgClass="bg-brand-pink/20"
                />
              </div>
            </EditSection>

            <Separator />

            {/* ── Allumage programmé ── */}
            <EditSection icon={Power} title="Allumage programmé" iconClass="text-foreground" bgClass="bg-brand-coral/25">
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  L'écran s'allume et s'éteint automatiquement à ces heures, chaque jour.
                  Laissez un champ vide pour désactiver.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide">Allumage</Label>
                    <Input
                      type="time"
                      value={formData.powerOnTime}
                      onChange={(e) => update("powerOnTime", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide">Extinction</Label>
                    <Input
                      type="time"
                      value={formData.powerOffTime}
                      onChange={(e) => update("powerOffTime", e.target.value)}
                    />
                  </div>
                </div>
                {(formData.powerOnTime || formData.powerOffTime) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-muted-foreground"
                    onClick={() => {
                      update("powerOnTime", "");
                      update("powerOffTime", "");
                    }}
                  >
                    <X className="h-3 w-3 mr-1" />
                    Désactiver la programmation
                  </Button>
                )}
              </div>
            </EditSection>

            <Separator />

            {/* ── Programmation ── */}
            <EditSection icon={Calendar} title="Programmation" iconClass="text-foreground" bgClass="bg-brand-ochre/30">
              {schedules.length === 0 ? (
                <div className="flex items-center justify-center rounded-xl border bg-muted/30 py-6">
                  <p className="text-sm text-muted-foreground">Aucune programmation assignée</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {schedules.map((sch) => (
                    <div
                      key={sch.id}
                      className="flex items-center justify-between rounded-xl border bg-muted/30 p-3 gap-3"
                    >
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-ochre/30 flex-shrink-0">
                          <Clock className="h-4 w-4 text-foreground" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">
                            {sch.playlist?.name ?? sch.title ?? "Programmation"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {sch.startTime} → {sch.endTime}
                            {sch.daysOfWeek?.length > 0 &&
                              `  ·  ${sch.daysOfWeek.map((d: number) => DAY_LABELS[d]).join(", ")}`}
                          </p>
                        </div>
                      </div>
                      <Switch
                        checked={sch.isActive}
                        onCheckedChange={() => toggleSchedule(sch.id, sch.isActive)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </EditSection>

            <Separator />

            {/* ── Résumé ── */}
            <EditSection icon={Eye} title="Résumé" iconClass="text-foreground" bgClass="bg-brand-lavender/25">
              <div className="rounded-xl border divide-y overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-xs text-muted-foreground">Device ID</span>
                  <span className="text-xs font-mono font-medium">{tv?.deviceId ?? "—"}</span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-xs text-muted-foreground">Code de connexion</span>
                  <span className="text-xs font-mono font-semibold tracking-widest">{tv?.codeConnection ?? "—"}</span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-xs text-muted-foreground">Statut actuel</span>
                  {tv?.status === "ONLINE" ? (
                    <Badge className="bg-success/10 text-success border border-success/30 hover:bg-success/10 text-xs gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-success" />
                      En ligne
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="text-xs gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />
                      Hors ligne
                    </Badge>
                  )}
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-xs text-muted-foreground">Dernière activité</span>
                  <span className="text-xs text-muted-foreground">
                    {tv?.updatedAt ? new Date(tv.updatedAt).toLocaleString("fr-FR") : "—"}
                  </span>
                </div>
              </div>
            </EditSection>

          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

// ─── Contrôle d'alimentation ──────────────────────────────────────────────────

/**
 * Allumer / Éteindre un écran. La commande part en websocket (`tv-power`), qui est
 * le seul canal écouté par la TV.
 *
 * Les boutons ne sont jamais désactivés, même sur un écran affiché « hors ligne » :
 * le statut vient de la base et peut être périmé, on ne veut pas rendre un écran
 * réellement allumé incontrôlable. L'extinction est un écran noir côté TV, pas une
 * déconnexion — le statut ne renseigne donc pas sur l'état d'alimentation, et un
 * simple bouton bascule serait mensonger : d'où deux actions explicites.
 */
function PowerButtons({
  tvId,
  compact = false,
  onSend,
}: {
  tvId: string;
  compact?: boolean;
  onSend: (tvId: string, action: "ON" | "OFF") => void;
}) {
  const send = (e: React.MouseEvent, action: "ON" | "OFF") => {
    e.stopPropagation(); // ne pas déclencher la navigation de la ligne / carte
    onSend(tvId, action);
  };

  if (compact) {
    return (
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          title="Allumer l'écran"
          aria-label="Allumer l'écran"
          className="h-7 w-7 text-success hover:text-success hover:bg-success/10"
          onClick={(e) => send(e, "ON")}
        >
          <Power size={14} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="Éteindre l'écran"
          aria-label="Éteindre l'écran"
          className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
          onClick={(e) => send(e, "OFF")}
        >
          <PowerOff size={14} />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <Button
        variant="outline"
        size="sm"
        className="h-7 gap-1 px-2 text-xs text-success hover:text-success hover:bg-success/10"
        onClick={(e) => send(e, "ON")}
      >
        <Power size={12} />
        Allumer
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
        onClick={(e) => send(e, "OFF")}
      >
        <PowerOff size={12} />
        Éteindre
      </Button>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

// Un écran dans l'un de ces états est joignable : le statut brut de la base peut
// valoir PLAYING/PAUSED, qui signifient bien « connecté ».
const CONNECTED_STATUSES = ['ONLINE', 'PLAYING', 'PAUSED'];

// Le sondage rappelle `fetchTelevisions` toutes les 60 s : sans ce drapeau, un
// compte non-ADMIN verrait le message de repli réapparaître à chaque cycle.
let adminFallbackNotified = false;

/**
 * Écrans supprimés pendant cette session.
 *
 * `fetchTelevisions` REMPLACE toute la liste. Une réponse de sondage partie
 * AVANT la suppression mais reçue APRÈS contient encore l'écran effacé : sans
 * ce filet, l'écran réapparaissait dans la liste jusqu'au cycle suivant (60 s),
 * cliquable, et menait à un détail en 404. La fenêtre est étroite mais réelle,
 * la confirmation de suppression pouvant tomber pendant un aller-retour du
 * sondage. Les identifiants sont des UUID : aucun risque de masquer un futur
 * écran légitime.
 */
const deletedTvIds = new Set<string>();

// Le message serveur passe avant `error.message` : une erreur axios brute
// afficherait « null » ou « Request failed with status code 500 ».
function readError(error: any, fallback: string): string {
  const message = error?.response?.data?.message;
  if (Array.isArray(message) && message.length > 0) return message.join(' · ');
  if (typeof message === 'string' && message) return message;
  if (typeof error?.message === 'string' && error.message) return error.message;
  return fallback;
}

const TelevisionManagement = () => {
  const navigate = useNavigate();
  const [televisions, setTelevisions] = useState<any[]>([]);
  const [selectedTVs, setSelectedTVs] = useState<string[]>([]);

  // Edit state
  const [editingTV, setEditingTV] = useState<any>(null);
  const [showEditDialog, setShowEditDialog] = useState(false);

  // Suppression : l'écran visé par la confirmation, null = dialogue fermé.
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);

  const [viewMode, setViewMode] = useState('cards');
  const [filters, setFilters] = useState({
    city: 'all',
    department: 'all',
    status: 'all',
  });

  // Temps réel : identité de tableau stable tant que l'ensemble des ids ne change
  // pas, sinon le hook re-souscrirait à chaque rendu.
  const tvIdsKey = televisions.map((tv: any) => tv.id).sort().join(',');
  const tvIds = useMemo(() => (tvIdsKey ? tvIdsKey.split(',') : []), [tvIdsKey]);
  const { statuses, nowPlaying } = useTvRealtime(tvIds);

  useEffect(() => {
    fetchTelevisions();
    // 60 s : le websocket porte désormais les changements de statut et de lecture.
    // Ce sondage ne sert plus qu'à rattraper les créations/suppressions d'écrans et
    // les modifications faites ailleurs.
    const interval = setInterval(fetchTelevisions, 60000);
    return () => clearInterval(interval);
  }, []);

  // Retire les écrans supprimés dans cette session d'une réponse potentiellement
  // antérieure à la suppression (voir `deletedTvIds`).
  const withoutDeleted = (list: any): any[] =>
    (Array.isArray(list) ? list : []).filter(
      (tv: any) => !deletedTvIds.has(tv?.id),
    );

  const fetchTelevisions = async () => {
    try {
      const response = await api.get('/televisions/dashboard');
      setTelevisions(withoutDeleted(response.data));
    } catch (error: any) {
      // `GET /televisions/dashboard` est désormais réservé aux ADMIN
      // (televisions.controller.ts:45) : sans ce repli, la page affichait
      // « Aucune télévision trouvée » à tout compte USER, sans le moindre
      // message. `GET /televisions/me` ne porte pas la relation `user`, donc les
      // colonnes propriétaire/ville retombent sur « — » : dégradation assumée,
      // préférable à une page morte.
      try {
        const fallback = await api.get('/televisions/me');
        setTelevisions(withoutDeleted(fallback.data));
        if (error?.response?.status === 403 && !adminFallbackNotified) {
          adminFallbackNotified = true;
          toast.warning('Vue limitée à vos écrans (accès administrateur refusé)');
        }
      } catch (fallbackError) {
        console.error('Erreur lors du fetch des télévisions:', fallbackError);
        toast.error('Impossible de charger les télévisions');
      }
    }
  };

  // Le statut live prime sur celui du dernier chargement.
  const effectiveStatus = (tv: any): string => statuses[tv.id] ?? tv.status;
  const isConnected = (tv: any) => CONNECTED_STATUSES.includes(effectiveStatus(tv));

  const openDetail = (tvId: string) => navigate(`/dashboard/tv/${tvId}`);
  const stopPropagation = (e: React.MouseEvent) => e.stopPropagation();

  const sendPower = (tvId: string, action: 'ON' | 'OFF') => {
    powerTv(tvId, action);
    toast.success(
      action === 'ON' ? "Commande d'allumage envoyée" : "Commande d'extinction envoyée"
    );
  };

  const sendPowerToSelection = (action: 'ON' | 'OFF') => {
    if (selectedTVs.length === 0) return;
    selectedTVs.forEach((tvId) => powerTv(tvId, action));
    toast.success(
      `${action === 'ON' ? 'Allumage' : 'Extinction'} envoyé à ${selectedTVs.length} écran${selectedTVs.length > 1 ? 's' : ''}`
    );
  };

  const handleTVUpdate = (updatedTV: any) => {
    setTelevisions((prev) =>
      prev.map((tv) => (tv.id === updatedTV.id ? updatedTV : tv))
    );
  };

  const openEdit = (tv: any) => {
    setEditingTV(tv);
    setShowEditDialog(true);
  };

  /**
   * `DELETE /televisions/:id` (`deleteTelevisionWithCleanup`) répond
   * **204 No Content** : il n'y a aucun corps de réponse à lire. Le service
   * supprime, dans une transaction, les assignations de playlists et les
   * programmations rattachées à l'écran, puis l'écran lui-même — file d'attente
   * et journaux partent en cascade — et libère un écran sur l'abonnement.
   *
   * L'état local n'est modifié qu'APRÈS le succès de l'appel : sur échec, la
   * liste reste intacte et seul un toast signale le problème. On retire l'écran
   * de `televisions` au lieu de tout recharger, pour éviter un aller-retour
   * réseau et le clignotement de la liste.
   */
  const confirmDelete = async () => {
    const target = deleteTarget;
    if (!target) return;

    setDeleting(true);
    try {
      await api.delete(`/televisions/${target.id}`);
      // AVANT le retrait local : une réponse de sondage en vol doit elle aussi
      // être filtrée, sinon elle réinjecte l'écran qu'on vient d'effacer.
      deletedTvIds.add(target.id);
      setTelevisions((prev) => prev.filter((tv) => tv.id !== target.id));
      setSelectedTVs((prev) => prev.filter((id) => id !== target.id));
      toast.success(`« ${target.name || 'Écran'} » supprimé`, {
        description: "Un écran a été libéré sur l'abonnement.",
      });
      setDeleteTarget(null);
    } catch (error: any) {
      toast.error(readError(error, "Impossible de supprimer cet écran"));
    } finally {
      setDeleting(false);
    }
  };

  const filterOptions = useMemo(() => {
    const cities = [...new Set(televisions.map((tv: any) => tv.user?.city).filter(Boolean))];
    const departments = [...new Set(televisions.map((tv: any) => tv.user?.department).filter(Boolean))];
    return { cities: (cities as string[]).sort(), departments: (departments as string[]).sort() };
  }, [televisions]);

  const filteredTelevisions = useMemo(() => {
    return televisions.filter((tv) => {
      const cityMatch = filters.city === 'all' || tv.user?.city === filters.city;
      const departmentMatch = filters.department === 'all' || tv.user?.department === filters.department;
      // Filtre aligné sur le statut affiché (live inclus), sinon un écran passé
      // hors ligne resterait listé sous le filtre « En ligne ».
      const statusMatch =
        filters.status === 'all' ||
        (filters.status === 'ONLINE' ? isConnected(tv) : !isConnected(tv));
      return cityMatch && departmentMatch && statusMatch;
    });
  }, [televisions, filters, statuses]);

  const clearFilters = () => setFilters({ city: 'all', department: 'all', status: 'all' });
  const activeFiltersCount = Object.values(filters).filter((v) => v !== 'all').length;

  const getActivePlaylists = (tv: any) => tv.playlists?.filter((p: any) => p.isActive) || [];

  const toggleTVSelection = (tvId: string, checked: boolean) => {
    if (checked) setSelectedTVs((prev) => [...prev, tvId]);
    else setSelectedTVs((prev) => prev.filter((id) => id !== tvId));
  };

  // ── Table view ──
  //
  // ⚠️ Fonctions de RENDU (appelées `renderTableView()`), pas composants montés
  // via `<TableView />`. Déclarées dans le corps de `TelevisionManagement`,
  // elles ont une identité neuve à chaque rendu : montées comme composants,
  // React démontait puis remontait toute la liste à CHAQUE rendu du parent —
  // donc à chaque événement websocket de statut, à chaque coche de case et à
  // chaque ouverture de la confirmation de suppression. Conséquences réelles :
  // perte du focus clavier après une coche, et restitution du focus par Radix,
  // à la fermeture du dialogue, vers un nœud détaché. Les appeler inline colle
  // leur JSX dans l'arbre du parent et supprime ce cycle. Elles n'utilisent
  // aucun hook : l'appel direct est sûr.
  const renderTableView = () => (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-12" />
            <TableHead>Télévision</TableHead>
            <TableHead>Propriétaire</TableHead>
            <TableHead>Localisation</TableHead>
            <TableHead>Statut</TableHead>
            <TableHead>Volume</TableHead>
            <TableHead>Playlists</TableHead>
            <TableHead>Code</TableHead>
            <TableHead className="w-24 text-center">Alimentation</TableHead>
            <TableHead className="w-20" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {filteredTelevisions.map((tv: any) => {
            const activePlaylists = getActivePlaylists(tv);
            const connected = isConnected(tv);
            return (
              <TableRow
                key={tv.id}
                tabIndex={0}
                className="cursor-pointer"
                onClick={() => openDetail(tv.id)}
                onKeyDown={(e) => {
                  // `e.target === e.currentTarget` : ne pas naviguer quand la touche
                  // Entrée vise une commande de la ligne (case à cocher, boutons).
                  if (e.key === 'Enter' && e.target === e.currentTarget) openDetail(tv.id);
                }}
              >
                <TableCell onClick={stopPropagation}>
                  <Checkbox
                    checked={selectedTVs.includes(tv.id)}
                    onCheckedChange={(checked) => toggleTVSelection(tv.id, !!checked)}
                  />
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Monitor size={16} />
                    <div>
                      <div className="font-medium">{tv.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {tv.orientation === 'LANDSCAPE' ? 'Paysage' : 'Portrait'}
                      </div>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <User size={14} />
                    <span className="text-sm font-medium">{tv.user?.firstName} {tv.user?.lastName}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1 text-sm">
                    <MapPin size={12} />
                    <div>
                      <div>{tv.user?.city || '—'}</div>
                      <div className="text-xs text-muted-foreground">{tv.user?.department || '—'}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  {connected ? (
                    <Badge className="bg-success/10 text-success border border-success/30 hover:bg-success/10 gap-1">
                      <Wifi size={11} /> En ligne
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="gap-1">
                      <WifiOff size={11} /> Hors ligne
                    </Badge>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <Volume2 size={14} /> {tv.volume}%
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <Play size={12} />
                    <span className="text-sm">{activePlaylists.length}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <span className="font-mono text-xs">{tv.codeConnection}</span>
                </TableCell>
                <TableCell onClick={stopPropagation}>
                  <div className="flex justify-center">
                    <PowerButtons tvId={tv.id} compact onSend={sendPower} />
                  </div>
                </TableCell>
                <TableCell onClick={stopPropagation}>
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Modifier la télévision"
                      className="h-7 w-7 text-muted-foreground hover:text-foreground"
                      onClick={() => openEdit(tv)}
                    >
                      <Pencil size={14} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Supprimer l'écran"
                      aria-label="Supprimer l'écran"
                      className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={(e) => {
                        // La ligne entière navigue vers le détail : sans cet
                        // arrêt, ouvrir la confirmation quitterait la page.
                        e.stopPropagation();
                        setDeleteTarget(tv);
                      }}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );

  // ── Cards view ── (même remarque que `renderTableView` ci-dessus)
  const renderCardsView = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {filteredTelevisions.map((tv: any) => {
        const activePlaylists = getActivePlaylists(tv);
        const connected = isConnected(tv);
        const playing = nowPlaying[tv.id];
        return (
          <Card
            key={tv.id}
            role="button"
            tabIndex={0}
            onClick={() => openDetail(tv.id)}
            onKeyDown={(e) => {
              // Idem vue tableau : Entrée sur une commande interne ne navigue pas.
              if (e.key === 'Enter' && e.target === e.currentTarget) openDetail(tv.id);
            }}
            className={cn(
              "transition-all duration-200 cursor-pointer hover:border-primary/40",
              connected ? "border-success/40" : "border-border"
            )}
          >
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span onClick={stopPropagation} className="flex-shrink-0">
                    <Checkbox
                      checked={selectedTVs.includes(tv.id)}
                      onCheckedChange={(checked) => toggleTVSelection(tv.id, !!checked)}
                    />
                  </span>
                  <CardTitle className="text-base flex items-center gap-2 truncate">
                    <Monitor size={16} className="flex-shrink-0" />
                    <span className="truncate">{tv.name}</span>
                  </CardTitle>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  {connected ? (
                    <Badge className="bg-success/10 text-success border border-success/30 hover:bg-success/10 gap-1 text-xs">
                      <Wifi size={10} /> En ligne
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="gap-1 text-xs">
                      <WifiOff size={10} /> Hors ligne
                    </Badge>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Modifier la télévision"
                    className="h-7 w-7 text-muted-foreground hover:text-foreground flex-shrink-0"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEdit(tv);
                    }}
                  >
                    <Pencil size={13} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Supprimer l'écran"
                    aria-label="Supprimer l'écran"
                    className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10 flex-shrink-0"
                    onClick={(e) => {
                      // La carte entière navigue vers le détail : sans cet arrêt,
                      // ouvrir la confirmation quitterait la page.
                      e.stopPropagation();
                      setDeleteTarget(tv);
                    }}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
              <CardDescription className="font-mono text-xs">
                {tv.codeConnection}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-3">
              <div className="flex items-center gap-2 p-2.5 bg-muted/50 rounded-lg">
                <User size={15} className="flex-shrink-0" />
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate">
                    {tv.user?.firstName} {tv.user?.lastName}
                  </div>
                  {/* Ligne affichée seulement s'il y a une localisation : sans
                      cette garde, un utilisateur sans ville laissait une épingle
                      isolée suivie de rien. */}
                  {(tv.user?.city || tv.user?.department) && (
                    <div className="text-xs text-muted-foreground flex items-center gap-1">
                      <MapPin size={10} className="flex-shrink-0" />
                      <span className="truncate">
                        {[tv.user?.city, tv.user?.department]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {playing?.mediaTitle && (
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-success/5 border border-success/30">
                  <Play size={13} className="text-success flex-shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{playing.mediaTitle}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {playing.playlistName ?? "En lecture"}
                      {typeof playing.index === "number" && typeof playing.total === "number"
                        ? `  ·  ${playing.index + 1}/${playing.total}`
                        : ""}
                    </div>
                  </div>
                </div>
              )}

              {activePlaylists.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Play size={12} />
                    {activePlaylists.length} playlist{activePlaylists.length > 1 ? "s" : ""} active{activePlaylists.length > 1 ? "s" : ""}
                  </div>
                  {/* Le NOM de la playlist, pas son identifiant. Un « #6fdab691… »
                      en chasse fixe n'apprend rien à l'utilisateur ; l'UUID ne
                      sert que de repli si la relation n'est pas chargée. */}
                  {activePlaylists.map((playlist: any) => (
                    <div key={playlist.id} className="flex items-center justify-between gap-2 text-xs p-2 bg-muted rounded-lg">
                      <span className="truncate font-medium">
                        {playlist.playlist?.name ?? (
                          <span className="font-mono text-muted-foreground">
                            #{String(playlist.playlistId).slice(0, 8)}…
                          </span>
                        )}
                      </span>
                      <Badge
                        variant="secondary"
                        title={`Priorité de diffusion : ${playlist.priority}`}
                        className="text-xs flex-shrink-0"
                      >
                        Priorité {playlist.priority}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-3 border-t">
                <PowerButtons tvId={tv.id} onSend={sendPower} />
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  Détails
                  <ChevronRight size={12} />
                </span>
              </div>

              <div className="text-xs text-muted-foreground">
                Mis à jour : {new Date(tv.updatedAt).toLocaleString("fr-FR")}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );

  return (
    /* Plus de `container mx-auto p-6` : la coque applique déjà la largeur
       maximale et les marges de page. Cumulés, les deux décalaient le contenu
       vers la droite et doublaient le rembourrage. */
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h1 className="clay-display-sm">Gestion des télévisions</h1>
          <p className="text-sm text-muted-foreground">
            {filteredTelevisions.length} télévision{filteredTelevisions.length !== 1 ? "s" : ""} trouvée{filteredTelevisions.length !== 1 ? "s" : ""}
          </p>
        </div>

        {/* La création de playlist se fait sur sa page dédiée : le dialogue qui
            existait ici postait sur une URL relative, sans jeton, et doublait ce
            parcours. */}
        {/* Action SECONDAIRE : un écran s'ajoute en appairant un code depuis
            l'application mobile, jamais depuis ici. Un bouton principal noir
            intitulé « Nouvelle playlist » sur une page « Gestion des
            télévisions » promettait une action que la page ne rend pas. */}
        <Link to="/dashboard/playlists/create">
          <Button variant="outline" className="gap-2">
            <Plus size={16} />
            Nouvelle playlist
          </Button>
        </Link>
      </div>

      {/* Actions groupées sur la sélection */}
      {selectedTVs.length > 0 && (
        <Card className="flex flex-col sm:flex-row items-start sm:items-center gap-3 p-3 border-primary/30 bg-primary/5">
          <span className="text-sm font-medium">
            {selectedTVs.length} écran{selectedTVs.length > 1 ? "s" : ""} sélectionné{selectedTVs.length > 1 ? "s" : ""}
          </span>
          <div className="flex items-center gap-2 sm:ml-auto">
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => sendPowerToSelection('ON')}>
              <Power size={14} />
              Allumer
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => sendPowerToSelection('OFF')}>
              <PowerOff size={14} />
              Éteindre
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSelectedTVs([])}>
              Annuler la sélection
            </Button>
          </div>
        </Card>
      )}

      {/* Filters + view toggle */}
      <Card className="p-4">
        <div className="flex flex-col lg:flex-row gap-4 items-start lg:items-center justify-between">
          <div className="flex flex-wrap gap-3 items-center">
            <div className="flex items-center gap-2">
              <Filter size={16} />
              <span className="text-sm font-medium">Filtres :</span>
            </div>
            {/* Largeurs calées sur l'option la PLUS LONGUE de chaque liste.
                À 140 px, « Tous les statuts », « Toutes les villes » et « Tous
                les départements » étaient tronqués en plein mot — « Tous les
                statu », « Toutes les vill » —, ce qui rendait le filtre actif
                illisible. `min-w` plutôt qu'une largeur fixe : une ville ou un
                département au nom long élargit le champ au lieu d'être coupé. */}
            <Select value={filters.status} onValueChange={(v) => setFilters((p) => ({ ...p, status: v }))}>
              <SelectTrigger className="w-auto min-w-[170px]"><SelectValue placeholder="Statut" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les statuts</SelectItem>
                <SelectItem value="ONLINE">En ligne</SelectItem>
                <SelectItem value="OFFLINE">Hors ligne</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filters.city} onValueChange={(v) => setFilters((p) => ({ ...p, city: v }))}>
              <SelectTrigger className="w-auto min-w-[180px]"><SelectValue placeholder="Ville" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes les villes</SelectItem>
                {filterOptions.cities.map((city) => <SelectItem key={city} value={city}>{city}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filters.department} onValueChange={(v) => setFilters((p) => ({ ...p, department: v }))}>
              <SelectTrigger className="w-auto min-w-[215px]"><SelectValue placeholder="Département" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les départements</SelectItem>
                {filterOptions.departments.map((dept) => <SelectItem key={dept} value={dept}>{dept}</SelectItem>)}
              </SelectContent>
            </Select>
            {activeFiltersCount > 0 && (
              <Button variant="outline" size="sm" onClick={clearFilters} className="gap-1">
                <X size={12} /> Effacer ({activeFiltersCount})
              </Button>
            )}
          </div>
          <ToggleGroup type="single" value={viewMode} onValueChange={(v) => v && setViewMode(v)}>
            <ToggleGroupItem value="cards"><LayoutGrid size={16} /></ToggleGroupItem>
            <ToggleGroupItem value="table"><TableIcon size={16} /></ToggleGroupItem>
          </ToggleGroup>
        </div>
      </Card>

      {/* Content */}
      {viewMode === 'table' ? renderTableView() : renderCardsView()}

      {filteredTelevisions.length === 0 && televisions.length > 0 && (
        <Card className="p-12 text-center">
          <Filter size={48} className="mx-auto text-muted-foreground mb-4" />
          <h3 className="text-lg font-semibold mb-2">Aucun résultat</h3>
          <p className="text-muted-foreground mb-4">Aucune télévision ne correspond aux filtres sélectionnés.</p>
          <Button variant="outline" onClick={clearFilters}>Effacer les filtres</Button>
        </Card>
      )}

      {televisions.length === 0 && (
        <Card className="p-12 text-center">
          <Monitor size={48} className="mx-auto text-muted-foreground mb-4" />
          <h3 className="text-lg font-semibold mb-2">Aucune télévision trouvée</h3>
          <p className="text-muted-foreground">Les télévisions connectées apparaîtront ici automatiquement.</p>
        </Card>
      )}

      {/* Edit dialog */}
      <EditTVDialog
        tv={editingTV}
        open={showEditDialog}
        onOpenChange={setShowEditDialog}
        onSave={handleTVUpdate}
      />

      {/* Confirmation de suppression, partagée par la vue cartes et la vue
          tableau. Rendue ici, au niveau de la page, et pas dans une des deux
          fonctions de rendu : elle doit survivre au basculement cartes/tableau
          et rester montée pendant l'appel réseau. */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Supprimer définitivement « {deleteTarget?.name || 'cet écran'} » ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              <strong>Cette action est irréversible.</strong> L'écran est effacé
              de la base : son code de connexion{' '}
              <strong className="font-mono">
                {deleteTarget?.codeConnection ?? '—'}
              </strong>{' '}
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
                // Radix ferme le dialogue au clic : on l'en empêche pour garder
                // l'indicateur de chargement visible pendant l'appel réseau.
                event.preventDefault();
                void confirmDelete();
              }}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleting ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
              ) : (
                <Trash2 className="h-4 w-4 mr-1.5" />
              )}
              Supprimer définitivement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default TelevisionManagement;
