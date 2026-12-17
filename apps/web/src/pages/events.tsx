import { useQuery } from "@tanstack/react-query";
import { Activity, Pause, Play, Trash2 } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { api, call } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { PageHeader } from "@/lib/helpers";

type MonitorEvent = { id: number; at: string; session: string; event: string; data: Record<string, unknown> };

const EVENT_TYPES = ["message.received", "message.sent", "message.status", "call", "session.status"] as const;
const KEEP = 500;

const eventBadge: Record<string, string> = {
  "message.received": "bg-primary/10 text-primary",
  "message.sent": "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  "message.status": "bg-muted text-muted-foreground",
  call: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  "session.status": "bg-amber-500/10 text-amber-700 dark:text-amber-400",
};

const who = (jid: unknown) => (typeof jid === "string" ? jid.split("@")[0] : "");

const summary = ({ event, data }: MonitorEvent) => {
  if (event === "session.status") return String(data.status);
  if (event === "message.status") return `${String(data.id)} → ${String(data.status)}${data.result ? ` · ${String(data.result)}` : ""}${data.duration != null ? ` (${String(data.duration)}s)` : ""}`;
  if (event === "call") {
    const kind = data.is_video ? "video call" : "voice call";
    return `${kind} ${data.from_me ? "to" : "from"} ${who(data.chat)}${data.is_group ? ` (${who(data.from)})` : ""}: ${String(data.status)}`;
  }
  const body = (data.text as string | null) || `[${String(data.type)}]`;
  return `${data.from_me ? "to" : "from"} ${who(data.chat)}${data.is_group ? ` (${who(data.from)})` : ""}: ${body}`;
};

/** Live stream of the last events; the server replays its recent buffer on every (re)connect. */
const useMonitor = () => {
  const [events, setEvents] = useState<MonitorEvent[]>([]);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const source = new EventSource("/rest/monitor");
    source.onopen = () => {
      setLive(true);
      setEvents([]); // the replay that follows covers everything we had
    };
    source.onerror = () => setLive(false);
    source.addEventListener("event", (e) => {
      const ev = JSON.parse((e as MessageEvent).data) as MonitorEvent;
      setEvents((list) => [ev, ...list].slice(0, KEEP));
    });
    return () => source.close();
  }, []);
  return { events, setEvents, live };
};

export const EventsPage = () => {
  const { events, setEvents, live } = useMonitor();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => call(api.sessions.$get()) });
  const [session, setSession] = useState("all");
  const [type, setType] = useState("all");
  const [frozen, setFrozen] = useState<MonitorEvent[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  const shown = (frozen ?? events).filter(
    (e) => (session === "all" || e.session === session) && (type === "all" || e.event === type),
  );
  const newWhilePaused = frozen ? events.filter((e) => e.id > (frozen[0]?.id ?? 0)).length : 0;

  return (
    <>
      <PageHeader
        title="Events"
        description="Live WhatsApp events from every session: the same payloads your webhooks receive."
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setFrozen(frozen ? null : events)}>
              {frozen ? <Play /> : <Pause />}
              {frozen ? `Resume${newWhilePaused ? ` (${newWhilePaused} new)` : ""}` : "Pause"}
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Clear"
              title="Clear"
              onClick={() => {
                setEvents([]);
                setFrozen(frozen && []);
              }}
            >
              <Trash2 />
            </Button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Select value={session} onValueChange={setSession}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sessions</SelectItem>
            {sessions.data?.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All events</SelectItem>
            {EVENT_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
          <span className={cn("size-2 rounded-full", frozen ? "bg-amber-500" : live ? "animate-pulse bg-primary" : "bg-destructive")} />
          {frozen ? "Paused" : live ? "Live" : "Reconnecting…"}
        </span>
      </div>

      {!shown.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Activity />
            </EmptyMedia>
            <EmptyTitle>Waiting for events</EmptyTitle>
            <EmptyDescription>
              Send a message to or from a connected session and it shows up here. The server keeps the last 200 events in
              memory.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Card className="py-0">
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="w-24 pl-4">Time</TableHead>
                <TableHead className="w-40">Event</TableHead>
                <TableHead className="hidden w-32 sm:table-cell">Session</TableHead>
                <TableHead>Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((e) => (
                <Fragment key={e.id}>
                  <TableRow className="cursor-pointer" onClick={() => setOpen(open === e.id ? null : e.id)} data-state={open === e.id ? "selected" : undefined}>
                    <TableCell className="pl-4 font-mono text-xs text-muted-foreground">
                      {new Date(e.at).toLocaleTimeString()}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn("border-transparent font-mono", eventBadge[e.event])}>
                        {e.event}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden truncate sm:table-cell">{e.session}</TableCell>
                    <TableCell className="truncate text-muted-foreground">{summary(e)}</TableCell>
                  </TableRow>
                  {open === e.id && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={4} className="p-0">
                        <pre className="max-h-96 overflow-auto bg-muted/50 px-4 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                          {JSON.stringify({ event: e.event, session: e.session, timestamp: e.at, data: e.data }, null, 2)}
                        </pre>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
};
