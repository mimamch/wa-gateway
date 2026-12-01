import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, call } from "@/api";
import type { Me } from "@/components/app-shell";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ErrorMessage, formValues, initials, PageHeader } from "@/lib/helpers";

export const AccountPage = ({ user }: { user: Me }) => {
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
              <AvatarFallback className="bg-primary/10 text-lg text-primary">{initials(user.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{user.name}</p>
              <p className="truncate text-sm text-muted-foreground">{user.email}</p>
            </div>
            <Badge variant="secondary" className="capitalize">
              {user.role}
            </Badge>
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
