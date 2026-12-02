import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ChevronsUpDown,
  CircleArrowUp,
  ScrollText,
  Inbox as InboxIcon,
  KeyRound,
  Webhook,
  LogOut,
  Monitor,
  Moon,
  Smartphone,
  Sun,
  UserRound,
  Users,
} from "lucide-react";
import { useTheme } from "next-themes";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { api, call } from "@/api";
import { LogoMark } from "@/components/logo";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { initials } from "@/lib/helpers";
import { isNewer } from "@/lib/version";

declare const __APP_VERSION__: string;

const REPO = "mimamch/wa-gateway";

export type Me = {
  id: string;
  name: string;
  email: string;
  role: "owner" | "admin" | "member";
  avatar: string;
};

const navGroups = [
  {
    label: "Messaging",
    items: [
      { to: "/inbox", label: "Inbox", icon: InboxIcon, adminOnly: false },
      { to: "/sessions", label: "Sessions", icon: Smartphone, adminOnly: false },
      { to: "/events", label: "Events", icon: Activity, adminOnly: false },
    ],
  },
  {
    label: "Developers",
    items: [
      { to: "/api-keys", label: "API Keys", icon: KeyRound, adminOnly: true },
      { to: "/webhooks", label: "Webhooks", icon: Webhook, adminOnly: true },
    ],
  },
  {
    label: "Administration",
    items: [
      { to: "/users", label: "Users", icon: Users, adminOnly: true },
      { to: "/audit", label: "Audit log", icon: ScrollText, adminOnly: true },
    ],
  },
];

const nav = navGroups.flatMap((g) => g.items);

const UserMenu = ({ user }: { user: Me }) => {
  const queryClient = useQueryClient();
  const update = useQuery({
    queryKey: ["update"],
    queryFn: () => call(api.update.$get()),
    enabled: user.role !== "member",
    staleTime: 3600_000,
  });
  const latest = update.data?.latest;
  const newer = latest && isNewer(latest.version, __APP_VERSION__) ? latest : null;
  const { isMobile, setOpenMobile } = useSidebar();
  const { theme, setTheme } = useTheme();

  const logout = async () => {
    await api.logout.$post();
    queryClient.clear();
    queryClient.invalidateQueries({ queryKey: ["status"] });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          size="lg"
          className="data-[state=open]:bg-sidebar-accent"
        >
          <span className="relative">
            <Avatar className="size-8 rounded-lg">
              <AvatarImage src={user.avatar} alt="" />
              <AvatarFallback className="rounded-lg bg-primary/10 text-primary">
                {initials(user.name)}
              </AvatarFallback>
            </Avatar>
            {newer && (
              <span
                className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-sidebar bg-primary"
                aria-label="Update available"
              />
            )}
          </span>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{user.name}</span>
            <span className="truncate text-xs text-muted-foreground">
              {user.email}
            </span>
          </div>
          <ChevronsUpDown className="ml-auto size-4" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-60"
        side={isMobile ? "bottom" : "right"}
        align="end"
        sideOffset={8}
      >
        <DropdownMenuLabel className="font-normal">
          <p className="font-medium">{user.name}</p>
          <p className="text-xs text-muted-foreground capitalize">
            {user.role}
          </p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/account" onClick={() => setOpenMobile(false)}>
            <UserRound /> Account
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs text-muted-foreground">
            Theme
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
            <DropdownMenuRadioItem value="light">
              <Sun /> Light
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">
              <Moon /> Dark
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="system">
              <Monitor /> System
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={logout}>
          <LogOut /> Sign out
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {newer && (
          <DropdownMenuItem asChild>
            <a href={newer.url} target="_blank" rel="noreferrer" className="text-primary">
              <CircleArrowUp className="text-primary" />
              <span className="flex-1">Update available</span>
              <span className="text-xs">v{newer.version}</span>
            </a>
          </DropdownMenuItem>
        )}
        <a
          href={`https://github.com/${REPO}/releases`}
          target="_blank"
          rel="noreferrer"
          className="block px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
        >
          WA Gateway v{__APP_VERSION__}
        </a>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const AppSidebar = ({ user }: { user: Me }) => {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  return (
    <Sidebar variant="inset">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link to="/inbox">
                <LogoMark />
                <div className="grid text-left leading-tight">
                  <span className="font-heading font-semibold">WA Gateway</span>
                  <span className="text-xs text-muted-foreground">
                    Self-hosted
                  </span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {navGroups.map((g) => {
          const items = g.items.filter(
            (n) => !n.adminOnly || user.role !== "member",
          );
          if (!items.length) return null;
          return (
            <SidebarGroup key={g.label}>
              <SidebarGroupLabel>{g.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {items.map((n) => (
                    <SidebarMenuItem key={n.to}>
                      <SidebarMenuButton
                        asChild
                        isActive={pathname.startsWith(n.to)}
                        tooltip={n.label}
                      >
                        <Link to={n.to} onClick={() => setOpenMobile(false)}>
                          <n.icon />
                          <span>{n.label}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <UserMenu user={user} />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
};

const GitHubMark = () => (
  <svg viewBox="0 0 16 16" aria-hidden className="size-4" fill="currentColor">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

const RepoLink = () => (
  <a
    href={`https://github.com/${REPO}`}
    target="_blank"
    rel="noreferrer"
    aria-label={`${REPO} on GitHub`}
    title={`${REPO} on GitHub`}
    className="ml-auto flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
  >
    <GitHubMark />
  </a>
);

export const AppShell = ({
  user,
  children,
}: {
  user: Me;
  children: ReactNode;
}) => {
  const { pathname } = useLocation();
  const fullBleed = pathname.startsWith("/inbox");
  const title =
    nav.find((n) => pathname.startsWith(n.to))?.label ??
    (pathname.startsWith("/account") ? "Account" : "");
  return (
    <SidebarProvider>
      <AppSidebar user={user} />
      {/* the inbox manages its own scrolling panes, so it gets a fixed-height, edge-to-edge area */}
      <SidebarInset
        className={
          fullBleed
            ? "h-svh overflow-hidden md:h-[calc(100svh-1rem)]"
            : undefined
        }
      >
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
          <span className="text-sm font-medium">{title}</span>
          <RepoLink />
        </header>
        <div
          className={
            fullBleed
              ? "flex min-h-0 min-w-0 flex-1"
              : "mx-auto w-full max-w-5xl flex-1 p-4 md:p-8"
          }
        >
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
};
