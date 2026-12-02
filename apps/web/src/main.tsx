import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useMatch } from "react-router";
import { api, ApiError, call } from "@/api";
import { AppShell } from "@/components/app-shell";
import { Spinner } from "@/components/ui/spinner";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "@/index.css";
import { AccountPage } from "@/pages/account";
import { AuditPage } from "@/pages/audit";
import { EventsPage } from "@/pages/events";
import { ApiKeysPage } from "@/pages/api-keys";
import { WebhooksPage } from "@/pages/webhooks";
import { InvitePage, LoginPage, SetupPage } from "@/pages/auth";
import { InboxPage } from "@/pages/inbox";
import { SessionsPage } from "@/pages/sessions";
import { UsersPage } from "@/pages/users";

const queryClient: QueryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
  // A 401 anywhere means the login expired: re-check status, which swaps to the login screen.
  queryCache: new QueryCache({
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401)
        queryClient.invalidateQueries({ queryKey: ["status"] });
    },
  }),
});

const App = () => {
  const invite = useMatch("/invite/:token");
  const { data, error } = useQuery({
    queryKey: ["status"],
    queryFn: () => call(api.status.$get()),
  });
  // before the login check: whoever opens an invite link is signed out, or about to become someone else
  if (invite) return <InvitePage token={invite.params.token!} />;
  if (error)
    return (
      <p className="p-8 text-destructive">
        Cannot reach the server: {error.message}
      </p>
    );
  if (!data)
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Spinner className="size-6 text-muted-foreground" />
      </div>
    );
  if (data.setupRequired) return <SetupPage />;
  if (!data.user) return <LoginPage />;

  const isAdmin = data.user.role !== "member";
  return (
    <AppShell user={data.user}>
      <Routes>
        <Route path="/inbox" element={<InboxPage />} />
        <Route path="/sessions" element={<SessionsPage />} />
        <Route path="/events" element={<EventsPage />} />
        {isAdmin && <Route path="/api-keys" element={<ApiKeysPage />} />}
        {isAdmin && <Route path="/webhooks" element={<WebhooksPage />} />}
        {isAdmin && (
          <Route path="/users" element={<UsersPage me={data.user} />} />
        )}
        {isAdmin && <Route path="/audit" element={<AuditPage />} />}
        <Route path="/account" element={<AccountPage user={data.user} />} />
        <Route path="*" element={<Navigate to="/inbox" replace />} />
      </Routes>
    </AppShell>
  );
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
          <Toaster richColors position="top-right" />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
