import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { api, call } from "@/api";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ErrorMessage, formValues } from "@/lib/helpers";

const AuthShell = ({ title, description, children }: { title: string; description: string; children: ReactNode }) => (
  <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-6 md:p-10">
    <div className="flex w-full max-w-sm flex-col gap-6">
      <div className="self-center">
        <Logo />
      </div>
      <Card>
        <CardHeader className="text-center">
          <CardTitle className="text-xl">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
      <p className="text-center text-xs text-balance text-muted-foreground">
        Self-hosted WhatsApp gateway · Data stays on your server
      </p>
    </div>
  </div>
);

const useAuthMutation = (fn: (v: Record<string, string>) => Promise<unknown>) => {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["status"] }) });
};

export const SetupPage = () => {
  const setup = useAuthMutation((v) =>
    call(api.setup.$post({ json: { name: v.name!, email: v.email!, password: v.password! } })),
  );
  return (
    <AuthShell title="Welcome 👋" description="Create the owner account to finish setting up your gateway.">
      <form onSubmit={(e) => setup.mutate(formValues(e))}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input id="name" name="name" required autoFocus autoComplete="name" placeholder="Jane Doe" />
          </Field>
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input id="email" name="email" type="email" required autoComplete="email" placeholder="you@company.com" />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
            <FieldDescription>At least 8 characters.</FieldDescription>
          </Field>
          <ErrorMessage error={setup.error} />
          <Button type="submit" size="lg" className="w-full" disabled={setup.isPending}>
            {setup.isPending && <Spinner />} Create owner account
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  );
};

export const LoginPage = () => {
  const login = useAuthMutation((v) => call(api.login.$post({ json: { email: v.email!, password: v.password! } })));
  return (
    <AuthShell title="Welcome back" description="Sign in to manage your WhatsApp sessions.">
      <form onSubmit={(e) => login.mutate(formValues(e))}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input id="email" name="email" type="email" required autoFocus autoComplete="email" placeholder="you@company.com" />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Input id="password" name="password" type="password" required autoComplete="current-password" />
            <FieldDescription>Forgot it? Ask an admin for a reset link.</FieldDescription>
          </Field>
          <ErrorMessage error={login.error} />
          <Button type="submit" size="lg" className="w-full" disabled={login.isPending}>
            {login.isPending && <Spinner />} Sign in
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  );
};

export const InvitePage = ({ token }: { token: string }) => {
  const navigate = useNavigate();
  const invite = useQuery({ queryKey: ["invite", token], queryFn: () => call(api.invite[":token"].$get({ param: { token } })) });
  const queryClient = useQueryClient();
  const accept = useMutation({
    mutationFn: (v: Record<string, string>) => call(api.invite[":token"].$post({ param: { token }, json: { password: v.password! } })),
    // status first, else the app flashes the login screen for the old signed-out state
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["status"] });
      navigate("/inbox", { replace: true });
    },
  });
  if (invite.error)
    return (
      <AuthShell title="Link not valid" description="Ask an admin for a new link.">
        <ErrorMessage error={invite.error} />
        <Button asChild variant="outline" className="mt-4 w-full">
          <Link to="/">Go to sign in</Link>
        </Button>
      </AuthShell>
    );
  if (!invite.data)
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Spinner className="size-6 text-muted-foreground" />
      </div>
    );
  return (
    <AuthShell
      title={invite.data.reset ? "Reset password" : `Welcome, ${invite.data.name}`}
      description={
        invite.data.reset
          ? "Pick a new password. You'll be signed out on your other devices."
          : "Pick a password to finish setting up your account."
      }
    >
      <form onSubmit={(e) => accept.mutate(formValues(e))}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input id="email" name="email" type="email" value={invite.data.email} readOnly autoComplete="username" />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Input id="password" name="password" type="password" required minLength={8} autoFocus autoComplete="new-password" />
            <FieldDescription>At least 8 characters.</FieldDescription>
          </Field>
          <ErrorMessage error={accept.error} />
          <Button type="submit" size="lg" className="w-full" disabled={accept.isPending}>
            {accept.isPending && <Spinner />} {invite.data.reset ? "Set new password" : "Create account"}
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  );
};
