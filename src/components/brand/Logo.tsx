import { useState } from "react";
import { Monitor } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Logo RDS Info.
 *
 * Le fichier est servi depuis `public/`, donc référencé par une URL ABSOLUE et
 * non par un `import`. C'est la règle de Vite : le contenu de `public/` est
 * recopié tel quel dans `dist/` sans passer par le graphe de modules ;
 * l'importer produirait une seconde copie du fichier, avec une empreinte dans
 * le nom, en plus de l'original.
 *
 * Deux propriétés du visuel dictent le rendu :
 *
 * 1. Son fond bleu nuit est OPAQUE, pas transparent. Posé à nu sur le dégradé
 *    de la page, il afficherait un rectangle d'un bleu légèrement différent,
 *    aux arêtes franches. Il est donc assumé comme une tuile — coin arrondi et
 *    filet — plutôt que présenté comme une image détourée.
 * 2. Le dessin comporte une marge interne généreuse : la marque n'occupe
 *    qu'environ la moitié de la hauteur du fichier. D'où des hauteurs
 *    d'affichage plus grandes qu'il n'y paraît nécessaire ; les réduire rendrait
 *    le sigle minuscule au centre d'un cadre vide.
 *
 * `onError` bascule sur une marque de repli : un chemin de `public/` n'est pas
 * vérifié à la compilation, une faute de frappe ne se voit donc qu'à
 * l'exécution — autant qu'elle ne laisse pas une image cassée sur l'écran de
 * connexion.
 */
const LOGO_SRC = "/rds-logo-black.png";

const SIZES = {
  sm: { tile: "h-10", icon: "h-5 w-5", text: "text-base" },
  md: { tile: "h-16", icon: "h-6 w-6", text: "text-xl" },
  lg: { tile: "h-54", icon: "h-8 w-8", text: "text-2xl" },
} as const;

export function Logo({
  className,
  size = "md",
}: {
  className?: string;
  size?: keyof typeof SIZES;
}) {
  const [failed, setFailed] = useState(false);
  const { tile, icon, text } = SIZES[size];

  // Repli : le fichier porte déjà le mot « RDS INFO », le texte n'est donc
  // utile que lorsque l'image est absente.
  if (failed) {
    return (
      <div className={cn("flex items-center gap-3", className)}>
        <div
          className={cn(
            "flex aspect-square items-center justify-center rounded-xl border border-cyan/25 bg-cyan/15",
            tile,
          )}
        >
          <Monitor className={cn("text-cyan", icon)} />
        </div>
        <span className={cn("font-extrabold tracking-tight", text)}>
          RDS Info
        </span>
      </div>
    );
  }

  return (
    <img
      src={LOGO_SRC}
      alt="RDS Info"
      onError={() => setFailed(true)}
      className={cn("w-auto object-contain", tile, className)}
    />
  );
}

export default Logo;
