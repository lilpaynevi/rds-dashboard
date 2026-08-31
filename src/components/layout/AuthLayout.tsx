import { Outlet } from "react-router-dom";

import { Logo } from "@/components/brand/Logo";

export function AuthLayout() {
  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Panneau marque.
          Le fond plein `bg-primary` a été remplacé par le dégradé de
          l'application mobile : un aplat bleu vif sur toute la hauteur jurait
          avec le reste du tableau de bord, désormais bleu nuit. Le filet à
          droite sépare les deux panneaux, tous deux sombres. */}
      <div className="hidden lg:flex flex-col justify-between border-r border-border bg-[linear-gradient(160deg,#0F1642_0%,#0D1B4B_55%,#0A0E27_100%)] p-12">
        <Logo size="lg" />

        <div className="space-y-6">
          <div>
            <h1 className="text-4xl font-extrabold leading-tight tracking-tight">
              Gérez vos écrans TV
              <br />
              intelligemment.
            </h1>
            <p className="mt-4 text-lg text-white-60">
              Centralisez la gestion de toutes vos télévisions et playlists
              depuis un seul endroit.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4">
            {[
              { value: "24/7", label: "Disponible" },
              { value: "HD", label: "Qualité" },
              { value: "∞", label: "Écrans" },
            ].map(({ value, label }) => (
              <div
                key={label}
                className="rounded-xl border border-border bg-white-10 p-4 text-center"
              >
                <div className="text-2xl font-extrabold text-cyan">{value}</div>
                <div className="mt-1 text-xs text-white-40">{label}</div>
              </div>
            ))}
          </div>
        </div>

        <p className="text-sm text-white-40">
          © 2025 RDS Info. Tous droits réservés.
        </p>
      </div>

      {/* Panneau formulaire.
          Fond transparent : le dégradé peint sur `body` transparaît, comme sur
          les écrans de l'application mobile. */}
      <div className="flex flex-col items-center justify-center p-8">
        <div className="w-full max-w-sm">
          {/* Le logo n'apparaît ici qu'en dessous de `lg`, quand le panneau
              marque est masqué — sans quoi il serait affiché deux fois. */}
          <div className="mb-8 flex justify-center lg:hidden">
            <Logo size="lg" />
          </div>
          <Outlet />
        </div>
      </div>
    </div>
  );
}
