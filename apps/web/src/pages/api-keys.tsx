import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, Copy, KeyRound, Plus, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, call } from "@/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Confirm, ErrorMessage, formatDate, formValues, PageHeader } from "@/lib/helpers";

export const ApiKeysPage = () => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const keys = useQuery({ queryKey: ["api-keys"], queryFn: () => call(api["api-keys"].$get()) });

  const revoke = useMutation({
    mutationFn: (id: string) => call(api["api-keys"][":id"].$delete({ param: { id } })),
    onSuccess: () => {
      toast.success("API key revoked");
      queryClient.invalidateQueries({ queryKey: ["api-keys"] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader
        title="API Keys"
        description={
          <>
            Authenticate HTTP API calls by sending a key in the <code className="font-mono">key</code> header.
          </>
        }
        action={
          <div className="flex gap-2">
            <Button variant="outline" asChild>
              <a href="/docs" target="_blank" rel="noreferrer">
                <BookOpen /> API docs
              </a>
            </Button>
            <Button onClick={() => setOpen(true)}>
              <Plus /> New key
            </Button>
          </div>
        }
      />
      <ErrorMessage error={keys.error} />

      {!keys.data ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : keys.data.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <KeyRound />
            </EmptyMedia>
            <EmptyTitle>No API keys</EmptyTitle>
            <EmptyDescription>Create a key for each app or integration that sends messages, e.g. n8n.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => setOpen(true)}>
              <Plus /> New key
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Name</TableHead>
                <TableHead>Key</TableHead>
                <TableHead className="hidden md:table-cell">Created</TableHead>
                <TableHead>Last used</TableHead>
                <TableHead className="w-0 pr-6" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.data.map((k) => (
                <TableRow key={k.id}>
                  <TableCell className="pl-6 font-medium">{k.name}</TableCell>
                  <TableCell>
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{k.key_hint}</code>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {formatDate(k.created_at)}
                    {k.created_by_name && <span className="block text-xs">by {k.created_by_name}</span>}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{formatDate(k.last_used_at)}</TableCell>
                  <TableCell className="pr-6 text-right">
                    <Confirm
                      title={`Revoke “${k.name}”?`}
                      description="Apps using this key will immediately get 401 Unauthorized. This can't be undone."
                      action="Revoke key"
                      onConfirm={() => revoke.mutate(k.id)}
                    >
                      <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">
                        Revoke
                      </Button>
                    </Confirm>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <UsageCard />
      <NewKeyDialog open={open} onOpenChange={setOpen} />
    </>
  );
};

const UsageCard = () => (
  <Card className="mt-6">
    <CardHeader>
      <CardTitle className="text-base">Example request</CardTitle>
      <CardDescription>Send a text message from any session.</CardDescription>
    </CardHeader>
    <CardContent>
      <pre className="overflow-x-auto rounded-lg bg-muted p-4 font-mono text-xs leading-relaxed">
        {`curl -X POST ${location.origin}/message/send-text \\
  -H "key: YOUR_API_KEY" \\
  -H "content-type: application/json" \\
  -d '{"session":"SESSION_ID","to":"628123456789","text":"Hello"}'`}
      </pre>
    </CardContent>
  </Card>
);

const NewKeyDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const create = useMutation({
    mutationFn: (name: string) => call(api["api-keys"].$post({ json: { name } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["api-keys"] }),
  });
  const key = create.data?.key;

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      create.reset();
      setCopied(false);
    }
  };
  const copy = async () => {
    await navigator.clipboard.writeText(key!);
    setCopied(true);
    toast.success("Copied to clipboard");
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{key ? "Save your API key" : "New API key"}</DialogTitle>
          <DialogDescription>
            {key ? "Copy it now. For security it won't be shown again." : "Name it after the app that will use it."}
          </DialogDescription>
        </DialogHeader>
        {key ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-1 pl-3">
              <code className="min-w-0 flex-1 truncate font-mono text-sm">{key}</code>
              <Button size="sm" variant={copied ? "secondary" : "default"} onClick={copy}>
                {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
              Anyone with this key can send messages from your sessions. Store it as a secret.
            </p>
            <DialogFooter>
              <Button className="w-full sm:w-auto" onClick={() => close(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={(e) => create.mutate(formValues(e).name!)}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="key-name">Name</FieldLabel>
                <Input id="key-name" name="name" required autoFocus maxLength={100} placeholder="n8n production" />
                <FieldDescription>Only used to recognise the key later.</FieldDescription>
              </Field>
              <ErrorMessage error={create.error} />
              <Button type="submit" disabled={create.isPending}>
                {create.isPending && <Spinner />} Create key
              </Button>
            </FieldGroup>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
