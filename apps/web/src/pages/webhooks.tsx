import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CircleCheck,
  CircleX,
  Clock,
  Copy,
  Eye,
  EyeOff,
  ListChecks,
  Pencil,
  Plus,
  RotateCw,
  Send,
  Trash2,
  Webhook,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, call } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Confirm, ErrorMessage, PageHeader, timeAgo } from "@/lib/helpers";

const EVENTS = [
  { id: "message.received", label: "Message received", hint: "Incoming messages, with downloaded media" },
  { id: "message.sent", label: "Message sent", hint: "Messages sent from the API or the phone" },
  { id: "message.status", label: "Message status", hint: "Delivered / read receipts" },
  { id: "call", label: "Calls", hint: "Incoming and outgoing: answered, declined, missed, ended with duration" },
  { id: "session.status", label: "Session status", hint: "Connecting, connected, disconnected" },
] as const;
type EventId = (typeof EVENTS)[number]["id"];

const ALL = "__all__";

type Hook = Awaited<ReturnType<typeof listWebhooks>>[number];
const listWebhooks = () => call(api.webhooks.$get());

const DeliveryStatus = ({ status, code }: { status: "pending" | "success" | "failed"; code?: number | null }) =>
  status === "success" ? (
    <Badge variant="outline" className="gap-1 text-emerald-600 dark:text-emerald-400">
      <CircleCheck /> {code ?? "OK"}
    </Badge>
  ) : status === "failed" ? (
    <Badge variant="destructive" className="gap-1">
      <CircleX /> {code ?? "Failed"}
    </Badge>
  ) : (
    <Badge variant="outline" className="gap-1 text-amber-600 dark:text-amber-400">
      <Clock /> {code ? `${code}, retrying` : "Pending"}
    </Badge>
  );

export const WebhooksPage = () => {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Hook | "new" | null>(null);
  const [inspecting, setInspecting] = useState<Hook | null>(null);
  const hooks = useQuery({ queryKey: ["webhooks"], queryFn: listWebhooks, refetchInterval: 5000 });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["webhooks"] });

  const toggle = useMutation({
    mutationFn: (h: Hook) =>
      call(
        api.webhooks[":id"].$put({
          param: { id: h.id },
          json: { url: h.url, sessionId: h.sessionId, events: h.events, enabled: !h.enabled },
        }),
      ),
    onSuccess: (h) => {
      toast.success(h.enabled ? "Webhook enabled" : "Webhook paused");
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => call(api.webhooks[":id"].$delete({ param: { id } })),
    onSuccess: () => {
      toast.success("Webhook deleted");
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const test = useMutation({
    mutationFn: (id: string) => call(api.webhooks[":id"].test.$post({ param: { id } })),
    onSuccess: () => {
      toast.success("Test event queued");
      setTimeout(refresh, 1500);
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader
        title="Webhooks"
        description="Get an HTTP POST on your server whenever something happens. Failed deliveries are retried for ~40 minutes."
        action={
          <Button onClick={() => setEditing("new")}>
            <Plus /> Add webhook
          </Button>
        }
      />
      <ErrorMessage error={hooks.error} />

      {!hooks.data ? (
        <Skeleton className="h-44 rounded-xl" />
      ) : hooks.data.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Webhook />
            </EmptyMedia>
            <EmptyTitle>No webhooks yet</EmptyTitle>
            <EmptyDescription>
              Forward incoming messages to n8n, your CRM or any backend. Each request is signed so you can verify it.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => setEditing("new")}>
              <Plus /> Add webhook
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid gap-4">
          {hooks.data.map((h) => (
            <Card key={h.id} className={h.enabled ? "" : "opacity-70"}>
              <CardHeader>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="truncate font-mono text-sm font-medium">{h.url}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="secondary">{h.sessionId ? `Session: ${h.sessionId}` : "All sessions"}</Badge>
                      {h.events.map((e) => (
                        <Badge key={e} variant="outline" className="font-mono">
                          {e}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <Switch
                    checked={h.enabled}
                    disabled={toggle.isPending}
                    onCheckedChange={() => toggle.mutate(h)}
                    aria-label={h.enabled ? "Pause webhook" : "Enable webhook"}
                  />
                </div>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted-foreground">Signing secret</p>
                  <Secret value={h.secret} />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Last delivery</p>
                  <div className="mt-1 flex items-center gap-2">
                    {h.lastDelivery ? (
                      <>
                        <DeliveryStatus status={h.lastDelivery.status} code={h.lastDelivery.response_status} />
                        <span className="text-muted-foreground">{timeAgo(h.lastDelivery.updated_at)}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Nothing sent yet</span>
                    )}
                  </div>
                </div>
              </CardContent>
              <CardFooter className="flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setInspecting(h)}>
                  <ListChecks /> Deliveries
                </Button>
                <Button variant="outline" size="sm" disabled={test.isPending} onClick={() => test.mutate(h.id)}>
                  <Send /> Send test
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setEditing(h)}>
                  <Pencil /> Edit
                </Button>
                <Confirm
                  title="Delete this webhook?"
                  description="Its delivery history is deleted too. Pending retries are cancelled."
                  action="Delete webhook"
                  onConfirm={() => remove.mutate(h.id)}
                >
                  <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground hover:text-destructive">
                    <Trash2 /> Delete
                  </Button>
                </Confirm>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      <SignatureCard />
      {editing && <WebhookDialog hook={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {inspecting && <DeliveriesSheet hook={inspecting} onClose={() => setInspecting(null)} />}
    </>
  );
};

const Secret = ({ value }: { value: string }) => {
  const [shown, setShown] = useState(false);
  return (
    <div className="mt-1 flex items-center gap-1">
      <code className="min-w-0 truncate font-mono text-xs">{shown ? value : `whsec_${"•".repeat(16)}`}</code>
      <Button variant="ghost" size="icon-xs" onClick={() => setShown(!shown)} aria-label={shown ? "Hide" : "Show"}>
        {shown ? <EyeOff /> : <Eye />}
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Copy secret"
        onClick={() => navigator.clipboard.writeText(value).then(() => toast.success("Secret copied"))}
      >
        <Copy />
      </Button>
    </div>
  );
};

const SignatureCard = () => (
  <Card className="mt-6">
    <CardHeader>
      <p className="font-medium">Payload & signature</p>
      <p className="text-sm text-muted-foreground">
        Every request is a JSON <code className="font-mono">POST</code> with headers{" "}
        <code className="font-mono">x-wag-event</code>, <code className="font-mono">x-wag-delivery</code> and{" "}
        <code className="font-mono">x-wag-signature</code> (HMAC-SHA256 of the raw body with your signing secret). Reply
        with any 2xx status within 10 seconds.
      </p>
    </CardHeader>
    <CardContent>
      <pre className="overflow-x-auto rounded-lg bg-muted p-4 font-mono text-xs leading-relaxed">
        {`{
  "event": "message.received",
  "session": "sales-team",
  "timestamp": "2026-12-01T10:21:00.000Z",
  "data": { "id": "3EB0…", "from": "628123456789@s.whatsapp.net", "type": "text", "text": "Halo", … }
}

// Node.js verification
const expected = "sha256=" + crypto.createHmac("sha256", SECRET).update(rawBody).digest("hex");
const valid = expected === req.headers["x-wag-signature"];`}
      </pre>
    </CardContent>
  </Card>
);

const WebhookDialog = ({ hook, onClose }: { hook: Hook | null; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState(hook?.url ?? "");
  const [sessionId, setSessionId] = useState(hook?.sessionId ?? ALL);
  const [events, setEvents] = useState<EventId[]>(hook?.events ?? ["message.received"]);
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => call(api.sessions.$get()) });
  const sessionIds = [...new Set([...(sessions.data?.map((s) => s.id) ?? []), ...(hook?.sessionId ? [hook.sessionId] : [])])];

  const save = useMutation({
    mutationFn: () => {
      const json = { url, sessionId: sessionId === ALL ? null : sessionId, events, enabled: hook?.enabled ?? true };
      return call(
        hook ? api.webhooks[":id"].$put({ param: { id: hook.id }, json }) : api.webhooks.$post({ json }),
      );
    },
    onSuccess: () => {
      toast.success(hook ? "Webhook updated" : "Webhook created");
      queryClient.invalidateQueries({ queryKey: ["webhooks"] });
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{hook ? "Edit webhook" : "Add webhook"}</DialogTitle>
          <DialogDescription>We'll POST a JSON payload to this URL for every selected event.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="hook-url">Endpoint URL</FieldLabel>
              <Input
                id="hook-url"
                type="url"
                required
                autoFocus
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://n8n.example.com/webhook/whatsapp"
              />
            </Field>
            <Field>
              <FieldLabel>Session</FieldLabel>
              <Select value={sessionId} onValueChange={setSessionId}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All sessions</SelectItem>
                  {sessionIds.map((id) => (
                    <SelectItem key={id} value={id}>
                      {id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Events</FieldLabel>
              <div className="grid gap-2 sm:grid-cols-2">
                {EVENTS.map((ev) => (
                  <label
                    key={ev.id}
                    className="flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/5"
                  >
                    <Checkbox
                      checked={events.includes(ev.id)}
                      onCheckedChange={(on) =>
                        setEvents(on ? [...events, ev.id] : events.filter((x) => x !== ev.id))
                      }
                    />
                    <span className="space-y-0.5">
                      <span className="block text-sm font-medium leading-none">{ev.label}</span>
                      <span className="block text-xs text-muted-foreground">{ev.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <FieldDescription>
                Test events (<code className="font-mono">webhook.test</code>) are always delivered.
              </FieldDescription>
            </Field>
            <ErrorMessage error={save.error} />
            <Button type="submit" disabled={save.isPending || !events.length}>
              {save.isPending && <Spinner />} {hook ? "Save changes" : "Create webhook"}
            </Button>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const DeliveriesSheet = ({ hook, onClose }: { hook: Hook; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const deliveries = useQuery({
    queryKey: ["deliveries", hook.id],
    queryFn: () => call(api.webhooks[":id"].deliveries.$get({ param: { id: hook.id } })),
    refetchInterval: 3000,
  });
  const retry = useMutation({
    mutationFn: (deliveryId: string) =>
      call(api.webhooks[":id"].deliveries[":deliveryId"].retry.$post({ param: { id: hook.id, deliveryId } })),
    onSuccess: () => {
      toast.success("Delivery re-queued");
      queryClient.invalidateQueries({ queryKey: ["deliveries", hook.id] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 sm:max-w-xl">
        <SheetHeader className="border-b">
          <SheetTitle>Deliveries</SheetTitle>
          <SheetDescription className="truncate font-mono">{hook.url}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4">
          {!deliveries.data ? (
            <Spinner className="mx-auto mt-10 size-6 text-muted-foreground" />
          ) : deliveries.data.length === 0 ? (
            <p className="mt-10 text-center text-sm text-muted-foreground">No deliveries in the last 7 days.</p>
          ) : (
            <ul className="space-y-2">
              {deliveries.data.map((d) => (
                <li key={d.id}>
                  <details className="group rounded-lg border">
                    <summary className="flex cursor-pointer list-none items-center gap-3 p-3 text-sm">
                      <DeliveryStatus status={d.status} code={d.response_status} />
                      <span className="min-w-0 flex-1 truncate font-mono text-xs">{d.event}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(d.created_at)}</span>
                    </summary>
                    <div className="space-y-3 border-t p-3 text-xs">
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                        <span>Attempts: {d.attempts}</span>
                        {d.duration_ms != null && <span>Took {d.duration_ms} ms</span>}
                        {d.next_attempt_at && <span>Next try {timeAgo(d.next_attempt_at)}</span>}
                        {d.error && <span className="text-destructive">{d.error}</span>}
                      </div>
                      <div>
                        <p className="mb-1 font-medium">Payload</p>
                        <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 font-mono">
                          {JSON.stringify(JSON.parse(d.payload), null, 2)}
                        </pre>
                      </div>
                      {d.response_body && (
                        <div>
                          <p className="mb-1 font-medium">Response</p>
                          <pre className="max-h-40 overflow-auto rounded-md bg-muted p-2 font-mono whitespace-pre-wrap">
                            {d.response_body}
                          </pre>
                        </div>
                      )}
                      {d.status !== "pending" && (
                        <Button variant="outline" size="sm" disabled={retry.isPending} onClick={() => retry.mutate(d.id)}>
                          <RotateCw /> Resend
                        </Button>
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};
