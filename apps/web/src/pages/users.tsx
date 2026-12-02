import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Link2, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, call } from "@/api";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Confirm, ErrorMessage, formatDate, formValues, initials, PageHeader } from "@/lib/helpers";

const roleBadge = {
  owner: "default",
  admin: "secondary",
  member: "outline",
} as const;

const inviteUrl = (token: string) => `${location.origin}/invite/${token}`;

export const UsersPage = ({ me }: { me: { id: string } }) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const users = useQuery({ queryKey: ["users"], queryFn: () => call(api.users.$get()) });

  // the server only keeps a hash, so "copy link" mints a new one (and the old link stops working)
  const relink = useMutation({
    mutationFn: (id: string) => call(api.users[":id"].invite.$post({ param: { id } })),
    onSuccess: ({ token }) => {
      setLink(inviteUrl(token));
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (e) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => call(api.users[":id"].$delete({ param: { id } })),
    onSuccess: () => {
      toast.success("User removed");
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader
        title="Users"
        description="Members can manage sessions. Admins can also manage users and API keys."
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus /> Invite user
          </Button>
        }
      />
      <ErrorMessage error={users.error} />

      {!users.data ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="hidden md:table-cell">Joined</TableHead>
                <TableHead className="w-0 pr-6" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.data.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="pl-6">
                    <div className="flex items-center gap-3">
                      <Avatar>
                        <AvatarFallback className="bg-primary/10 text-xs text-primary">{initials(u.name)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {u.name}
                          {u.id === me.id && <span className="font-normal text-muted-foreground"> (you)</span>}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant={roleBadge[u.role]} className="capitalize">
                        {u.role}
                      </Badge>
                      {u.invite && (
                        <Badge variant="outline" className="text-muted-foreground">
                          {u.invite.expiresAt && u.invite.expiresAt > new Date().toISOString() ? "Invited" : "Invite expired"}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{formatDate(u.created_at)}</TableCell>
                  <TableCell className="pr-6 text-right whitespace-nowrap">
                    {u.invite && (
                      <Button variant="ghost" size="sm" disabled={relink.isPending} onClick={() => relink.mutate(u.id)}>
                        <Link2 /> New link
                      </Button>
                    )}
                    {u.role !== "owner" && u.id !== me.id && (
                      <Confirm
                        title={u.invite ? `Cancel the invite for ${u.name}?` : `Remove ${u.name}?`}
                        description={u.invite ? "Their invite link stops working." : "They will be signed out and lose access to this gateway."}
                        action={u.invite ? "Cancel invite" : "Remove user"}
                        onConfirm={() => remove.mutate(u.id)}
                      >
                        <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">
                          {u.invite ? "Cancel" : "Remove"}
                        </Button>
                      </Confirm>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <InviteDialog open={open} onOpenChange={setOpen} onInvited={(token) => setLink(inviteUrl(token))} />
      <InviteLinkDialog link={link} onClose={() => setLink(null)} />
    </>
  );
};

const InviteLinkDialog = ({ link, onClose }: { link: string | null; onClose: () => void }) => (
  <Dialog open={!!link} onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Invite link</DialogTitle>
        <DialogDescription>
          Send this link to them; they pick their own password. It works once, expires in 7 days, and is only shown now.
        </DialogDescription>
      </DialogHeader>
      <div className="flex gap-2">
        <Input readOnly value={link ?? ""} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" aria-label="Invite link" />
        <Button
          onClick={() =>
            navigator.clipboard.writeText(link!).then(
              () => toast.success("Link copied"),
              () => toast.error("Couldn't copy"),
            )
          }
        >
          <Copy /> Copy
        </Button>
      </div>
    </DialogContent>
  </Dialog>
);

const InviteDialog = ({
  open,
  onOpenChange,
  onInvited,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInvited: (token: string) => void;
}) => {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<"admin" | "member">("member");
  const create = useMutation({
    mutationFn: (v: Record<string, string>) => call(api.users.$post({ json: { name: v.name!, email: v.email!, role } })),
    onSuccess: ({ token }) => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      create.reset();
      onOpenChange(false);
      onInvited(token);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite user</DialogTitle>
          <DialogDescription>You'll get a link to send them. They set their own password.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => create.mutate(formValues(e))}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="user-name">Name</FieldLabel>
              <Input id="user-name" name="name" required autoFocus />
            </Field>
            <Field>
              <FieldLabel htmlFor="user-email">Email</FieldLabel>
              <Input id="user-email" name="email" type="email" required />
            </Field>
            <Field>
              <FieldLabel>Role</FieldLabel>
              <Select value={role} onValueChange={(v) => setRole(v as "admin" | "member")}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member · manage sessions</SelectItem>
                  <SelectItem value="admin">Admin · also users & API keys</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <ErrorMessage error={create.error} />
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Spinner />} Create invite link
            </Button>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
};
