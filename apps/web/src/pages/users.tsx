import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Link2, MoreHorizontal, Plus, Smartphone, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, call } from "@/api";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorMessage, formatDate, formValues, initials, PageHeader } from "@/lib/helpers";

const roleBadge = {
  owner: "default",
  admin: "secondary",
  member: "outline",
} as const;

const inviteUrl = (token: string) => `${location.origin}/invite/${token}`;

export const UsersPage = ({ me }: { me: { id: string } }) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<{ url: string; reset: boolean } | null>(null);
  // the confirm dialog lives outside the menu: a dialog inside a menu item unmounts when the menu closes
  const [removing, setRemoving] = useState<{ id: string; name: string; pending: boolean } | null>(null);
  const [access, setAccess] = useState<{ id: string; name: string; sessions: string[] } | null>(null);
  const users = useQuery({ queryKey: ["users"], queryFn: () => call(api.users.$get()) });

  // the server only keeps a hash, so every link is a new one (and the old link stops working)
  const relink = useMutation({
    mutationFn: (u: { id: string; reset: boolean }) => call(api.users[":id"].invite.$post({ param: { id: u.id } })),
    onSuccess: ({ token }, u) => {
      setLink({ url: inviteUrl(token), reset: u.reset });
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
        description="Members only see the sessions you give them. Admins see everything and can also manage users and API keys."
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
                <TableHead className="hidden sm:table-cell">Sessions</TableHead>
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
                        <AvatarImage src={u.avatar} alt="" />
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
                  <TableCell className="hidden max-w-48 truncate font-mono text-xs text-muted-foreground sm:table-cell">
                    {u.sessions ? u.sessions.join(", ") || <span className="font-sans">None</span> : <span className="font-sans">All</span>}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{formatDate(u.created_at)}</TableCell>
                  <TableCell className="pr-6 text-right">
                    {u.role !== "owner" && u.id !== me.id && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${u.name}`} disabled={relink.isPending}>
                            {relink.isPending && relink.variables?.id === u.id ? <Spinner /> : <MoreHorizontal />}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          {u.invite ? (
                            <DropdownMenuItem onSelect={() => relink.mutate({ id: u.id, reset: false })}>
                              <Link2 /> New invite link
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onSelect={() => relink.mutate({ id: u.id, reset: true })}>
                              <KeyRound /> Reset password
                            </DropdownMenuItem>
                          )}
                          {u.sessions && (
                            <DropdownMenuItem onSelect={() => setAccess({ id: u.id, name: u.name, sessions: u.sessions! })}>
                              <Smartphone /> Session access
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => setRemoving({ id: u.id, name: u.name, pending: !!u.invite })}>
                            <Trash2 /> {u.invite ? "Cancel invite" : "Remove user"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <InviteDialog open={open} onOpenChange={setOpen} onInvited={(token) => setLink({ url: inviteUrl(token), reset: false })} />
      <InviteLinkDialog link={link} onClose={() => setLink(null)} />
      {access && <SessionAccessDialog user={access} onClose={() => setAccess(null)} />}
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{removing?.pending ? `Cancel the invite for ${removing.name}?` : `Remove ${removing?.name}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.pending ? "Their invite link stops working." : "They will be signed out and lose access to this gateway."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => remove.mutate(removing!.id)}>
              {removing?.pending ? "Cancel invite" : "Remove user"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

/** Checkbox list of every session (admins get all of them from /sessions). */
const SessionPicker = ({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) => {
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => call(api.sessions.$get()) });
  if (!sessions.data) return <Skeleton className="h-12 rounded-lg" />;
  if (!sessions.data.length) return <p className="text-sm text-muted-foreground">No sessions yet.</p>;
  return (
    <div className="grid max-h-64 gap-2 overflow-y-auto">
      {sessions.data.map((s) => (
        <label
          key={s.id}
          className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/5"
        >
          <Checkbox
            checked={value.includes(s.id)}
            onCheckedChange={(on) => onChange(on ? [...value, s.id] : value.filter((x) => x !== s.id))}
          />
          <span className="min-w-0">
            <span className="block truncate font-mono text-sm">{s.id}</span>
            <span className="block truncate text-xs text-muted-foreground">{s.user ? `+${s.user.phoneNumber}` : "Not linked yet"}</span>
          </span>
        </label>
      ))}
    </div>
  );
};

const SessionAccessDialog = ({ user, onClose }: { user: { id: string; name: string; sessions: string[] }; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState(user.sessions);
  const save = useMutation({
    mutationFn: () => call(api.users[":id"].sessions.$put({ param: { id: user.id }, json: { sessions: picked } })),
    onSuccess: () => {
      toast.success("Session access updated");
      queryClient.invalidateQueries({ queryKey: ["users"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Session access</DialogTitle>
          <DialogDescription>
            Sessions {user.name} can see in the inbox, sessions list and events. Takes effect on their next page load.
          </DialogDescription>
        </DialogHeader>
        <SessionPicker value={picked} onChange={setPicked} />
        <ErrorMessage error={save.error} />
        <Button onClick={() => save.mutate()} disabled={save.isPending}>
          {save.isPending && <Spinner />} Save
        </Button>
      </DialogContent>
    </Dialog>
  );
};

const InviteLinkDialog = ({ link, onClose }: { link: { url: string; reset: boolean } | null; onClose: () => void }) => (
  <Dialog open={!!link} onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{link?.reset ? "Password reset link" : "Invite link"}</DialogTitle>
        <DialogDescription>
          {link?.reset
            ? "Send this link to them to set a new password; their current password keeps working until they do."
            : "Send this link to them; they pick their own password."}{" "}
          It works once, expires in 7 days, and is only shown now.
        </DialogDescription>
      </DialogHeader>
      <div className="flex gap-2">
        <Input readOnly value={link?.url ?? ""} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" aria-label="Link" />
        <Button
          onClick={() =>
            navigator.clipboard.writeText(link!.url).then(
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
  const [sessions, setSessions] = useState<string[]>([]);
  const create = useMutation({
    mutationFn: (v: Record<string, string>) => call(api.users.$post({ json: { name: v.name!, email: v.email!, role, sessions } })),
    onSuccess: ({ token }) => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      create.reset();
      setSessions([]);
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
                  <SelectItem value="member">Member · only the sessions below</SelectItem>
                  <SelectItem value="admin">Admin · everything, plus users & API keys</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {role === "member" && (
              <Field>
                <FieldLabel>Sessions</FieldLabel>
                <SessionPicker value={sessions} onChange={setSessions} />
                <FieldDescription>You can change this later from the user's actions.</FieldDescription>
              </Field>
            )}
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
