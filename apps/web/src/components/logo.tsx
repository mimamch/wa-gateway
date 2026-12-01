import { MessageCircle } from "lucide-react";

export const LogoMark = () => (
  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
    <MessageCircle className="size-4.5" strokeWidth={2.5} />
  </span>
);

export const Logo = () => (
  <div className="flex items-center gap-2.5">
    <LogoMark />
    <span className="font-heading text-base font-semibold tracking-tight">WA Gateway</span>
  </div>
);
