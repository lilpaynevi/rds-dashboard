import { AppSidebar } from "@/components/app-sidebar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Outlet, useLocation } from "react-router-dom";

const routeLabels: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/dashboard/users": "Utilisateurs",
  "/dashboard/verify": "Approbation",
  "/dashboard/tv": "Télévisions",
  "/dashboard/playlists": "Playlists",
  "/dashboard/playlists/create": "Créer une playlist",
  "/dashboard/playlists/manage": "Gestion des playlists",
};

/**
 * Les pages de détail portent un identifiant dans l'URL : aucune correspondance
 * exacte n'est possible. On remonte alors au parent connu et on nomme la feuille,
 * plutôt que d'afficher « Page ».
 */
const detailLabels: Record<string, { parent: string; leaf: string }> = {
  "/dashboard/tv": { parent: "Télévisions", leaf: "Écran" },
  "/dashboard/playlists": { parent: "Playlists", leaf: "Playlist" },
};

function resolveTrail(pathname: string): { parent?: string; label: string } {
  const exact = routeLabels[pathname];
  if (exact) return { label: exact };

  const parentPath = pathname.slice(0, pathname.lastIndexOf("/"));
  const detail = detailLabels[parentPath];
  if (detail) return { parent: detail.parent, label: detail.leaf };

  return { label: "Page" };
}

export function AppLayout() {
  const location = useLocation();
  const { parent, label: pageLabel } = resolveTrail(location.pathname);

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className="flex h-16 shrink-0 items-center gap-2 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="flex items-center gap-2 px-4 w-full">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-2 h-4" />
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem className="hidden md:block">
                  <BreadcrumbLink href="/dashboard">RDS Connect</BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden md:block" />
                {parent && (
                  <>
                    <BreadcrumbItem className="hidden md:block">
                      <BreadcrumbPage className="text-muted-foreground">
                        {parent}
                      </BreadcrumbPage>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator className="hidden md:block" />
                  </>
                )}
                <BreadcrumbItem>
                  <BreadcrumbPage>{pageLabel}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </header>
        {/* Largeur de contenu bornée à 1280 px et centrée, comme l'impose le
            système. Sans cette borne, les tableaux et grilles s'étiraient sur
            toute la largeur d'un écran large et les lignes devenaient trop
            longues pour être lues confortablement. */}
        <main className="flex-1">
          <div className="mx-auto w-full max-w-[1280px] px-6 py-8 md:px-8 md:py-10">
            <Outlet />
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
