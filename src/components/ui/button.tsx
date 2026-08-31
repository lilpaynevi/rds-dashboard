import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * ⚠️ Ce fichier avait été réduit à un talon : `buttonVariants` ignorait ses
 * arguments et renvoyait toujours la même classe bleue, et le type des props
 * n'exposait ni `variant` ni `size`. Conséquences, dans toute l'application :
 *
 * 1. `<Button variant="destructive">`, `variant="ghost"`, `size="icon"`… étaient
 *    des erreurs TypeScript (ces props n'existaient pas sur le composant) et
 *    partaient telles quelles sur le `<button>` du DOM.
 * 2. Tous les boutons s'affichaient à l'identique : un bouton « Supprimer
 *    définitivement » ne se distinguait plus d'un « Annuler », et les boutons
 *    icône (corbeille, crayon) devenaient de gros blocs pleins.
 * 3. `alert-dialog.tsx` appelle `buttonVariants()` et
 *    `buttonVariants({ variant: "outline" })` : les deux rendaient la même chose,
 *    donc l'action et l'annulation d'un dialogue de confirmation avaient le même
 *    poids visuel.
 *
 * Restauration de l'implémentation shadcn/ui v4, alignée sur `badge.tsx` qui est
 * resté intact (mêmes tokens, `text-white` pour le variant destructive puisque
 * `--destructive-foreground` n'existe pas dans `index.css`).
 */
const buttonVariants = cva(
  // `:not([class*='h-'])` en plus de la règle shadcn d'origine : les pages du
  // dashboard dimensionnent souvent leurs icônes à la main (`h-3.5 w-3.5`),
  // le dimensionnement automatique ne doit pas écraser ce choix.
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium outline-none transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-']):not([class*='h-'])]:size-4 focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
  {
    variants: {
      // Variantes alignées sur l'application mobile : aucune ombre — l'app n'en
      // met sur aucun bouton —, et un voile blanc translucide en guise de fond
      // secondaire, la profondeur venant du dégradé de page qui transparaît.
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/85",
        destructive:
          "bg-destructive text-white hover:bg-destructive/85 focus-visible:ring-destructive/30",
        // `bg-background` a été retiré : sur le fond sombre, il produisait un
        // bloc opaque bleu nuit au lieu du voile translucide de l'app, et
        // masquait le dégradé de page au lieu de le laisser transparaître.
        outline:
          "border border-border bg-white-10 text-foreground hover:bg-white/12",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-white/12",
        ghost: "text-foreground/80 hover:bg-white-10 hover:text-foreground",
        link: "text-cyan underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2 has-[>svg]:px-3",
        sm: "h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5",
        lg: "h-11 rounded-lg px-6 has-[>svg]:px-4",
        // Rayon plus court sur les boutons carrés, comme dans l'app où les
        // commandes icône font 28×28 en rayon 8 : à 12, un carré de cette
        // taille paraît presque circulaire.
        icon: "size-9 rounded-sm",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
