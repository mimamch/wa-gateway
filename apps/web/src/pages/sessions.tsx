import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Link2, Plus, QrCode, RefreshCw, Smartphone, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, ApiError, call } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Confirm, ErrorMessage, formValues, PageHeader } from "@/lib/helpers";

type Status = "connecting" | "connected" | "disconnected";

const statusStyle: Record<Status, { label: string; dot: string }> = {
  connected: { label: "Connected", dot: "bg-emerald-500" },
  connecting: { label: "Connecting", dot: "bg-amber-500 animate-pulse" },
  disconnected: { label: "Disconnected", dot: "bg-muted-foreground" },
};

const StatusBadge = ({ status }: { status: Status }) => (
  <Badge variant="outline" className="gap-1.5">
    <span className={`size-1.5 rounded-full ${statusStyle[status].dot}`} />
    {statusStyle[status].label}
  </Badge>
);

const Stat = ({ label, value }: { label: string; value: number | undefined }) => (
  <Card size="sm">
    <CardContent>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{value ?? "–"}</p>
    </CardContent>
  </Card>
);

export const SessionsPage = () => {
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState<{ id: string; phoneNumber?: string } | null>(null);

  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: () => call(api.sessions.$get()),
    refetchInterval: 3000,
  });

  const remove = useMutation({
    mutationFn: (id: string) => call(api.sessions[":id"].$delete({ param: { id } })),
    onSuccess: (_, id) => {
      toast.success(`Session “${id}” deleted`);
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
    onError: (e) => toast.error(e.message),
  });

  const list = sessions.data;
  const connected = list?.filter((s) => s.status === "connected").length;

  return (
    <>
      <PageHeader
        title="Sessions"
        description={
          <>
            Each session is one linked WhatsApp number. Use its ID as <code className="font-mono">session</code> in API
            calls.
          </>
        }
        action={
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add session
          </Button>
        }
      />

      <div className="mb-6 grid grid-cols-3 gap-3">
        <Stat label="Total" value={list?.length} />
        <Stat label="Connected" value={connected} />
        <Stat label="Not ready" value={list && list.length - (connected ?? 0)} />
      </div>

      <ErrorMessage error={sessions.error} />

      {!list ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40 rounded-xl" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Smartphone />
            </EmptyMedia>
            <EmptyTitle>No sessions yet</EmptyTitle>
            <EmptyDescription>Link your first WhatsApp number by scanning a QR code or entering a pairing code.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => setAdding(true)}>
              <Plus /> Add session
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((s) => (
            <Card key={s.id}>
              <CardHeader>
                {/* min-w-0: CardHeader is a grid, and grid items won't shrink below their content without it */}
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Smartphone className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <CardTitle className="font-mono text-sm">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              onClick={() =>
                                navigator.clipboard.writeText(s.id).then(
                                  () => toast.success("Session ID copied"),
                                  () => toast.error("Couldn't copy"),
                                )
                              }
                              className="block max-w-full cursor-pointer truncate rounded-sm text-left hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              {s.id}
                            </button>
                          </TooltipTrigger>
                          {/* full ID too: the button truncates long ones */}
                          <TooltipContent className="max-w-xs break-all">Click to copy · {s.id}</TooltipContent>
                        </Tooltip>
                      </CardTitle>
                      <CardDescription className="truncate">
                        {s.user ? `+${s.user.phoneNumber}` : "Not linked yet"}
                      </CardDescription>
                    </div>
                  </div>
                  <span className="shrink-0">
                    <StatusBadge status={s.status} />
                  </span>
                </div>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {s.user?.name ? (
                  <>
                    WhatsApp name: <span className="text-foreground">{s.user.name}</span>
                  </>
                ) : s.status === "connected" ? (
                  "Ready to send messages."
                ) : (
                  "Waiting for a device to be linked."
                )}
              </CardContent>
              <CardFooter className="gap-2">
                {s.status !== "connected" && (
                  <Button variant="outline" size="sm" onClick={() => setLinking({ id: s.id })}>
                    <Link2 /> Link device
                  </Button>
                )}
                <Confirm
                  title={`Delete session “${s.id}”?`}
                  description="This logs the number out of the gateway. Apps using this session ID will stop working."
                  action="Delete session"
                  onConfirm={() => remove.mutate(s.id)}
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

      <AddSessionDialog
        open={adding}
        onOpenChange={setAdding}
        onCreated={(link) => {
          setAdding(false);
          setLinking(link);
        }}
      />
      {linking && <LinkDialog {...linking} onClose={() => setLinking(null)} />}
    </>
  );
};

const AddSessionDialog = ({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (link: { id: string; phoneNumber?: string }) => void;
}) => {
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<"qr" | "code">("qr");
  const create = useMutation({
    mutationFn: async (v: Record<string, string>) => {
      const phoneNumber = method === "code" ? v.phoneNumber : undefined;
      const s = await call(api.sessions.$post({ json: { id: v.id!, phoneNumber } }));
      return { id: s.id, phoneNumber };
    },
    onSuccess: (link) => {
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
      create.reset();
      onCreated(link);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add session</DialogTitle>
          <DialogDescription>Give it an ID, then choose how to link the phone.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => create.mutate(formValues(e))}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="session-id">Session ID</FieldLabel>
              <Input
                id="session-id"
                name="id"
                required
                pattern="[\w\-]{1,64}"
                placeholder="sales-team"
                autoFocus
                onInput={(e) => {
                  // spaces aren't allowed in IDs: "sales team" becomes "sales_team" as you type or paste
                  const el = e.currentTarget;
                  if (!/\s/.test(el.value)) return;
                  const caret = el.selectionStart;
                  el.value = el.value.replace(/\s/g, "_");
                  el.setSelectionRange(caret, caret);
                }}
              />
              <FieldDescription>Letters, numbers, - and _. You'll use this in API calls.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel>Link method</FieldLabel>
              <Tabs value={method} onValueChange={(v) => setMethod(v as "qr" | "code")}>
                <TabsList className="w-full">
                  <TabsTrigger value="qr">
                    <QrCode /> QR code
                  </TabsTrigger>
                  <TabsTrigger value="code">
                    <Smartphone /> Pairing code
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </Field>
            {method === "code" && (
              <Field>
                <FieldLabel htmlFor="phone">Phone number</FieldLabel>
                <Input id="phone" name="phoneNumber" required inputMode="tel" placeholder="628123456789" />
                <FieldDescription>Include the country code, without + or spaces.</FieldDescription>
              </Field>
            )}
            <ErrorMessage error={create.error} />
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Spinner />} Continue
            </Button>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const Steps = ({ items }: { items: React.ReactNode[] }) => (
  <ol className="space-y-2 text-sm text-muted-foreground">
    {items.map((item, i) => (
      <li key={i} className="flex gap-3">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-foreground">
          {i + 1}
        </span>
        <span>{item}</span>
      </li>
    ))}
  </ol>
);

const LinkDialog = ({ id, phoneNumber, onClose }: { id: string; phoneNumber?: string; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const session = useQuery({
    queryKey: ["session", id],
    queryFn: () => call(api.sessions[":id"].$get({ param: { id } })),
    refetchInterval: (q) => (q.state.data?.status === "connected" || q.state.error ? false : 1500),
  });
  const s = session.data;
  const expired = session.error instanceof ApiError && session.error.status === 404;
  // the expired session was removed on the server; starting it again under the same ID gives a fresh code
  const restart = useMutation({
    mutationFn: () => call(api.sessions.$post({ json: { id, phoneNumber } })),
    onSuccess: () => {
      queryClient.resetQueries({ queryKey: ["session", id] });
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
  });

  let body: React.ReactNode;
  if (expired) {
    body = (
      <div className="flex flex-col items-center gap-4 py-6 text-center">
        <QrCode className="size-10 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">
          The {phoneNumber ? "pairing code" : "QR code"} expired before it was used.
        </p>
        <ErrorMessage error={restart.error} />
        <Button onClick={() => restart.mutate()} disabled={restart.isPending}>
          {restart.isPending ? <Spinner /> : <RefreshCw />}
          {phoneNumber ? "Get a new code" : "Generate new QR"}
        </Button>
      </div>
    );
  } else if (s?.status === "connected") {
    body = (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <CircleCheck className="size-12 text-emerald-500" />
        <div>
          <p className="font-medium">Linked successfully</p>
          <p className="text-sm text-muted-foreground">
            {s.user?.name} · +{s.user?.phoneNumber}
          </p>
        </div>
        <Button className="mt-2 w-full" onClick={onClose}>
          Done
        </Button>
      </div>
    );
  } else if (s?.pairingCode) {
    body = (
      <div className="space-y-6">
        <div className="flex justify-center gap-1.5 font-mono text-2xl font-semibold">
          {s.pairingCode.split("").map((ch, i) => (
            <span key={i} className="flex h-12 w-9 items-center justify-center rounded-md border bg-muted/50">
              {ch}
            </span>
          ))}
        </div>
        <Steps
          items={[
            "Open WhatsApp on your phone",
            <>
              Go to <b className="text-foreground">Linked devices → Link a device</b>
            </>,
            <>
              Tap <b className="text-foreground">Link with phone number instead</b> and enter the code
            </>,
          ]}
        />
      </div>
    );
  } else if (s?.qr) {
    body = (
      <div className="space-y-6">
        <div className="mx-auto w-fit rounded-xl border bg-white p-3">
          <img src={s.qr} alt="WhatsApp QR code" className="size-60" />
        </div>
        {s.qrExpiresIn != null && (
          <p className="-mt-3 text-center text-xs text-muted-foreground tabular-nums">
            {s.qrExpiresIn > 0 ? `New code in ${s.qrExpiresIn}s` : "Getting a new code…"}
          </p>
        )}
        <Steps
          items={[
            "Open WhatsApp on your phone",
            <>
              Go to <b className="text-foreground">Settings → Linked devices</b>
            </>,
            <>
              Tap <b className="text-foreground">Link a device</b> and point your phone at this code
            </>,
          ]}
        />
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col items-center gap-3 py-10 text-sm text-muted-foreground">
        <Spinner className="size-6" />
        {s?.user ? "Reconnecting — this session is already linked." : "Waiting for WhatsApp…"}
      </div>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Link “{id}”</DialogTitle>
          <DialogDescription>The code refreshes automatically. Keep this window open.</DialogDescription>
        </DialogHeader>
        {body}
        {session.error && !expired && <ErrorMessage error={session.error} />}
      </DialogContent>
    </Dialog>
  );
};
