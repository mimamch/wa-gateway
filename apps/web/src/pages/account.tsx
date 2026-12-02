import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { api, call } from "@/api";
import type { Me } from "@/components/app-shell";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ErrorMessage, formValues, initials, PageHeader } from "@/lib/helpers";

export const AccountPage = ({ user }: { user: Me }) => {
  const queryClient = useQueryClient();
  const rename = useMutation({
    mutationFn: (v: Record<string, string>) => call(api.me.$patch({ json: { name: v.name! } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["status"] }); // the sidebar and this page read the name from there
      toast.success("Name updated");
    },
  });
  const change = useMutation({
    mutationFn: (v: Record<string, string>) =>
      call(api.me.password.$post({ json: { currentPassword: v.currentPassword!, newPassword: v.newPassword! } })),
    onSuccess: () => toast.success("Password updated"),
  });

  return (
    <>
      <PageHeader title="Account" description="Your profile and sign-in details." />
      <div className="grid max-w-2xl gap-6">
        <Card>
          <CardContent className="flex items-center gap-4">
            <Avatar className="size-14">
              <AvatarImage src={user.avatar} alt="" />
              <AvatarFallback className="bg-primary/10 text-lg text-primary">{initials(user.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{user.name}</p>
              <p className="truncate text-sm text-muted-foreground">{user.email}</p>
              <a
                href="https://gravatar.com/profile/avatars"
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
              >
                Change picture on Gravatar <ExternalLink className="size-3" />
              </a>
            </div>
            <Badge variant="secondary" className="capitalize">
              {user.role}
            </Badge>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Name</CardTitle>
            <CardDescription>How your team sees you in the dashboard.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => rename.mutate(formValues(e))}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="name">Name</FieldLabel>
                  {/* key: picks up the saved name as the new default */}
                  <Input key={user.name} id="name" name="name" defaultValue={user.name} required maxLength={100} autoComplete="name" />
                </Field>
                <ErrorMessage error={rename.error} />
                <Button type="submit" className="w-fit" disabled={rename.isPending}>
                  {rename.isPending && <Spinner />} Save name
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Change password</CardTitle>
            <CardDescription>You'll stay signed in on this device.</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                const form = e.currentTarget;
                change.mutate(formValues(e), { onSuccess: () => form.reset() });
              }}
            >
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="current">Current password</FieldLabel>
                  <Input id="current" name="currentPassword" type="password" required autoComplete="current-password" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="new">New password</FieldLabel>
                  <Input id="new" name="newPassword" type="password" required minLength={8} autoComplete="new-password" />
                  <FieldDescription>At least 8 characters.</FieldDescription>
                </Field>
                <ErrorMessage error={change.error} />
                <Button type="submit" className="w-fit" disabled={change.isPending}>
                  {change.isPending && <Spinner />} Update password
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </div>
    </>
  );
};
