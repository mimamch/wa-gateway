import { useInfiniteQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { cn } from "cn";
import { api, call } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorMessage, formatDate, PageHeader } from "@/lib/helpers";

const LABELS: Record<string, string> = {
  "auth.setup": "Completed setup",
  "auth.login": "Signed in",
  "auth.login_failed": "Failed sign-in",
  "auth.logout": "Signed out",
  "user.password_change": "Changed password",
  "user.rename": "Changed name",
  "user.create": "Added user",
  "user.invite": "Invited user",
  "user.invite_accept": "Accepted invite",
  "user.password_reset_link": "Created password reset link",
  "user.password_reset": "Reset password",
  "user.sessions": "Changed session access",
  "user.delete": "Removed user",
  "session.create": "Created session",
  "session.delete": "Deleted session",
  "api_key.create": "Created API key",
  "api_key.delete": "Revoked API key",
  "webhook.create": "Added webhook",
  "webhook.update": "Updated webhook",
  "webhook.disable": "Disabled webhook",
  "webhook.delete": "Deleted webhook",
};

const danger = (action: string) => action === "auth.login_failed" || action.endsWith(".delete");

export const AuditPage = () => {
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const log = useInfiniteQuery({
    queryKey: ["audit", q],
    queryFn: ({ pageParam }) => call(api.audit.$get({ query: { q: q || undefined, before: pageParam } })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length === 100 ? last.at(-1)!.created_at : undefined),
  });
  const rows = log.data?.pages.flat();

  return (
    <>
      <PageHeader title="Audit log" description="Sign-ins and changes to sessions, users, API keys and webhooks." />
      <div className="relative mb-4 max-w-sm">
        <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-8" placeholder="Search user, action, target or IP" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <ErrorMessage error={log.error} />

      {!rows ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Time</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Target</TableHead>
                <TableHead className="hidden md:table-cell">IP</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-6 whitespace-nowrap text-muted-foreground">{formatDate(r.created_at)}</TableCell>
                  <TableCell className="max-w-56 truncate">{r.actor}</TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      title={r.action}
                      className={cn(danger(r.action) && "border-destructive/30 bg-destructive/10 text-destructive")}
                    >
                      {LABELS[r.action] ?? r.action}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-64 truncate font-mono text-xs">{r.target ?? "—"}</TableCell>
                  <TableCell className="hidden font-mono text-xs text-muted-foreground md:table-cell">{r.ip ?? "—"}</TableCell>
                </TableRow>
              ))}
              {!rows.length && (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                    {q ? "No matching entries." : "Nothing recorded yet."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      )}
      {log.hasNextPage && (
        <div className="mt-4 flex justify-center">
          <Button variant="outline" onClick={() => log.fetchNextPage()} disabled={log.isFetchingNextPage}>
            Load older
          </Button>
        </div>
      )}
    </>
  );
};
