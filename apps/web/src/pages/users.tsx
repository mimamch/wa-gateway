import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, call } from "@/api";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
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

export const UsersPage = ({ me }: { me: { id: string } }) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const users = useQuery({ queryKey: ["users"], queryFn: () => call(api.users.$get()) });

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
            <Plus /> Add user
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
                    <Badge variant={roleBadge[u.role]} className="capitalize">
                      {u.role}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{formatDate(u.created_at)}</TableCell>
                  <TableCell className="pr-6 text-right">
                    {u.role !== "owner" && u.id !== me.id && (
                      <Confirm
                        title={`Remove ${u.name}?`}
                        description="They will be signed out and lose access to this gateway."
                        action="Remove user"
                        onConfirm={() => remove.mutate(u.id)}
                      >
                        <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">
                          Remove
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

      <AddUserDialog open={open} onOpenChange={setOpen} />
    </>
  );
};

const AddUserDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<"admin" | "member">("member");
  const create = useMutation({
    mutationFn: (v: Record<string, string>) =>
      call(api.users.$post({ json: { name: v.name!, email: v.email!, password: v.password!, role } })),
    onSuccess: (_, v) => {
      toast.success(`${v.name} added`);
      queryClient.invalidateQueries({ queryKey: ["users"] });
      create.reset();
      onOpenChange(false);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add user</DialogTitle>
          <DialogDescription>Share the email and temporary password with them.</DialogDescription>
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
              <FieldLabel htmlFor="user-password">Temporary password</FieldLabel>
              <Input id="user-password" name="password" required minLength={8} autoComplete="off" />
              <FieldDescription>They can change it under Account.</FieldDescription>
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
              {create.isPending && <Spinner />} Add user
            </Button>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
};
