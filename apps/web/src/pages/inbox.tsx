import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChartColumnBig,
  Check,
  CheckCheck,
  ChevronDown,
  CircleAlert,
  Clock,
  Copy,
  CornerUpLeft,
  Download,
  FileText,
  ImageOff,
  Inbox,
  MapPin,
  MessageSquareDashed,
  Music,
  Paperclip,
  Pencil,
  Search,
  SendHorizontal,
  SquarePen,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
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
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ErrorMessage, formValues, initials } from "@/lib/helpers";

type Chat = Awaited<ReturnType<typeof fetchChats>>[number];
type Message = Awaited<ReturnType<typeof fetchMessages>>[number];

const fetchChats = (session: string, q: string) =>
  call(api.inbox[":session"].chats.$get({ param: { session }, query: { q: q || undefined } }));
const fetchMessages = (session: string, jid: string, limit: number) =>
  call(
    api.inbox[":session"].chats[":jid"].messages.$get({ param: { session, jid }, query: { limit: String(limit) } }),
  );

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/* ---------------------------------- time ---------------------------------- */

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const clock = (ts: number) => new Date(ts * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const listTime = (ts: number) => {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  const days = Math.round((dayStart(new Date()) - dayStart(d)) / 864e5);
  if (days === 0) return clock(ts);
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const dayLabel = (ts: number) => {
  const d = new Date(ts * 1000);
  const days = Math.round((dayStart(new Date()) - dayStart(d)) / 864e5);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
};

/* ------------------------------- live updates ------------------------------- */

/** One SSE stream for the page; changed chats/messages are simply re-fetched. */
const useInboxEvents = () => {
  const queryClient = useQueryClient();
  useEffect(() => {
    const events = new EventSource("/rest/inbox/events");
    events.addEventListener("change", (e) => {
      const { session, chat } = JSON.parse((e as MessageEvent).data) as { session: string; chat: string | null };
      queryClient.invalidateQueries({ queryKey: ["chats", session] });
      queryClient.invalidateQueries({ queryKey: chat ? ["messages", session, chat] : ["messages", session] });
    });
    events.addEventListener("status", () => queryClient.invalidateQueries({ queryKey: ["sessions"] }));
    return () => events.close();
  }, [queryClient]);
};

/* ---------------------------------- page ---------------------------------- */

export const InboxPage = () => {
  useInboxEvents();
  const [params, setParams] = useSearchParams();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => call(api.sessions.$get()) });
  const list = sessions.data ?? [];
  const session =
    params.get("s") ?? list.find((s) => s.status === "connected")?.id ?? list[0]?.id ?? null;
  const jid = params.get("c");
  const connected = list.find((s) => s.id === session)?.status === "connected";

  const select = (next: { s?: string; c?: string | null }) => {
    const p = new URLSearchParams(params);
    if (next.s !== undefined) {
      p.set("s", next.s);
      p.delete("c");
    }
    if (next.c !== undefined) (next.c ? p.set("c", next.c) : p.delete("c"));
    setParams(p);
  };

  if (sessions.data && list.length === 0) {
    return (
      <Empty className="m-6 border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox />
          </EmptyMedia>
          <EmptyTitle>No sessions to read from</EmptyTitle>
          <EmptyDescription>Link a WhatsApp number first; its chats will show up here.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link to="/sessions">Go to Sessions</Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <aside className={cx("flex min-h-0 w-full min-w-0 flex-col border-r md:w-80 md:shrink-0 lg:w-96", jid && "hidden md:flex")}>
        <div className="space-y-2 border-b p-3">
          <Select value={session ?? undefined} onValueChange={(s) => select({ s })}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Choose a session" />
            </SelectTrigger>
            <SelectContent>
              {list.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  <span
                    className={cx("size-2 rounded-full", s.status === "connected" ? "bg-emerald-500" : "bg-muted-foreground/40")}
                  />
                  {s.id}
                  {s.user?.phoneNumber && <span className="text-muted-foreground">+{s.user.phoneNumber}</span>}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {session && <ChatList session={session} connected={connected} active={jid} onOpen={(c) => select({ c })} />}
      </aside>

      <section className={cx("flex min-h-0 min-w-0 flex-1 flex-col", !jid && "hidden md:flex")}>
        {session && jid ? (
          <Conversation
            key={`${session}/${jid}`}
            session={session}
            jid={jid}
            connected={connected}
            onBack={() => select({ c: null })}
            onOpenChat={(c) => select({ c })}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-muted/30 text-center text-sm text-muted-foreground">
            <MessageSquareDashed className="size-10 opacity-40" />
            <p>Select a chat to read and reply.</p>
          </div>
        )}
      </section>
    </div>
  );
};

/* -------------------------------- chat list -------------------------------- */

/** Profile picture (lazy, so only visible rows ask WhatsApp for one) over the initials. */
const ChatAvatar = ({ session, jid, name, isGroup }: { session: string; jid: string; name: string; isGroup: boolean }) => {
  const [failed, setFailed] = useState(false);
  return (
    <Avatar className="relative size-10">
      <AvatarFallback className="bg-primary/10 text-sm text-primary">
        {isGroup ? <Users className="size-4.5" /> : initials(name.replace(/^\+/, ""))}
      </AvatarFallback>
      {!failed && (
        <img
          src={`/rest/inbox/${encodeURIComponent(session)}/avatar/${encodeURIComponent(jid)}`}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </Avatar>
  );
};

const NewChatDialog = ({
  session,
  open,
  onOpenChange,
  onOpen,
}: {
  session: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpen: (jid: string) => void;
}) => {
  const lookup = useMutation({
    mutationFn: (phone: string) => call(api.inbox[":session"].lookup.$get({ param: { session }, query: { phone } })),
    onSuccess: ({ jid }) => {
      onOpenChange(false);
      lookup.reset();
      onOpen(jid);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) lookup.reset();
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>New chat</DialogTitle>
          <DialogDescription>Message any WhatsApp number, with its country code.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => lookup.mutate(formValues(e).phone!)}>
          <Input name="phone" required inputMode="tel" placeholder="628123456789" aria-label="Phone number" autoFocus />
          <ErrorMessage error={lookup.error} />
          <Button type="submit" className="w-full" disabled={lookup.isPending}>
            {lookup.isPending && <Spinner />} Start chat
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const ChatList = ({
  session,
  connected,
  active,
  onOpen,
}: {
  session: string;
  connected: boolean;
  active: string | null;
  onOpen: (jid: string) => void;
}) => {
  const [search, setSearch] = useState("");
  const [starting, setStarting] = useState(false);
  const q = useDeferredValue(search.trim());
  const chats = useQuery({ queryKey: ["chats", session, q], queryFn: () => fetchChats(session, q) });

  return (
    <>
      <div className="flex gap-2 border-b p-3">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats"
            className="pl-8"
            aria-label="Search chats"
          />
        </div>
        <Button
          variant="outline"
          size="icon"
          disabled={!connected}
          onClick={() => setStarting(true)}
          aria-label="New chat"
          title={connected ? "New chat" : "Connect this session to start chats"}
        >
          <SquarePen />
        </Button>
        <NewChatDialog session={session} open={starting} onOpenChange={setStarting} onOpen={onOpen} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!chats.data ? (
          <div className="space-y-3 p-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex gap-3">
                <Skeleton className="size-10 rounded-full" />
                <div className="flex-1 space-y-2 py-1">
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-3 w-3/4" />
                </div>
              </div>
            ))}
          </div>
        ) : chats.data.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {q ? "No chats match your search." : "No chats yet. New messages will appear here."}
          </p>
        ) : (
          <ul>
            {chats.data.map((c) => (
              <li key={c.jid}>
                <button
                  onClick={() => onOpen(c.jid)}
                  className={cx(
                    "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/60",
                    active === c.jid && "bg-muted",
                  )}
                >
                  <ChatAvatar session={session} jid={c.jid} name={c.name} isGroup={c.isGroup} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
                      <span className={cx("shrink-0 text-xs", c.unread ? "font-medium text-primary" : "text-muted-foreground")}>
                        {listTime(c.lastMessageAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                        {c.lastMessageFromMe && <span className="text-foreground/70">You: </span>}
                        {c.lastMessage ?? ""}
                      </span>
                      {c.unread > 0 && (
                        <Badge className="h-5 min-w-5 rounded-full px-1.5 tabular-nums">{c.unread > 99 ? "99+" : c.unread}</Badge>
                      )}
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
};

/* ------------------------------- conversation ------------------------------- */

const PAGE = 50;

type Draft = { mode: "reply" | "edit"; m: Message };

const Conversation = ({
  session,
  jid,
  connected,
  onBack,
  onOpenChat,
}: {
  session: string;
  jid: string;
  connected: boolean;
  onBack: () => void;
  onOpenChat: (jid: string) => void;
}) => {
  const queryClient = useQueryClient();
  const [limit, setLimit] = useState(PAGE);
  const [file, setFile] = useState<File | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<Message | null>(null);
  const [dragging, setDragging] = useState(false);
  // same query as the unfiltered chat list (deduplicated), so header + unread stay live
  const chats = useQuery({ queryKey: ["chats", session, ""], queryFn: () => fetchChats(session, "") });
  const chat = chats.data?.find((c) => c.jid === jid);
  const fallbackName = jid.endsWith("@s.whatsapp.net") ? `+${jid.split("@")[0]}` : jid.split("@")[0]!;
  const name = chat?.name ?? fallbackName;
  const isGroup = jid.endsWith("@g.us");

  const messages = useQuery({
    queryKey: ["messages", session, jid, limit],
    queryFn: () => fetchMessages(session, jid, limit),
    placeholderData: (prev) => prev,
  });

  // mark as read when opened and whenever new unread messages arrive while it's open
  const markRead = useMutation({
    mutationFn: () => call(api.inbox[":session"].chats[":jid"].read.$post({ param: { session, jid } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["chats", session] }),
  });
  // reactions/deletes come back over SSE like any other change; errors are the only thing to show here
  const message = api.inbox[":session"].chats[":jid"].messages[":id"];
  const react = useMutation({
    mutationFn: ({ m, emoji }: { m: Message; emoji: string }) =>
      call(message.react.$post({ param: { session, jid, id: m.id }, json: { emoji } })),
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (m: Message) => call(message.delete.$post({ param: { session, jid, id: m.id } })),
    onError: (e) => toast.error(e.message),
  });
  const actions: Actions = {
    connected,
    onReply: (m) => setDraft({ mode: "reply", m }),
    onEdit: (m) => setDraft({ mode: "edit", m }),
    onDelete: setDeleting,
    onReact: (m, emoji) => react.mutate({ m, emoji }),
    onOpenChat,
    onJump: (id) => {
      const el = document.getElementById(`msg-${id}`);
      if (!el) return void toast("That message is older than what's loaded. Load older messages to see it.");
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.animate([{ backgroundColor: "color-mix(in oklch, var(--primary) 25%, transparent)" }, { backgroundColor: "transparent" }], {
        duration: 1600,
      });
    },
  };

  const unread = chat?.unread ?? 0;
  useEffect(() => {
    if (unread > 0) markRead.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread, session, jid]);

  // keep pinned to the bottom unless the user scrolled up to read older messages
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lastId = messages.data?.at(-1)?.id;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [lastId, messages.data?.length, file, draft]); // file/draft: the bars above the composer shrink the list

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (!connected || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={(e) => {
        if (!connected) return;
        e.preventDefault();
        setDragging(false);
        const dropped = e.dataTransfer.files[0];
        if (dropped) setFile(dropped);
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-background/80 text-sm font-medium text-primary">
          Drop to attach
        </div>
      )}
      <header className="flex h-16 shrink-0 items-center gap-3 border-b px-3">
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onBack} aria-label="Back to chats">
          <ArrowLeft />
        </Button>
        <ChatAvatar session={session} jid={jid} name={name} isGroup={isGroup} />
        <div className="min-w-0">
          <p className="truncate font-medium">{name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {isGroup ? "Group" : chat?.phone && chat.phone !== name ? chat.phone : jid.endsWith("@lid") ? "Phone number hidden" : "WhatsApp"}
          </p>
        </div>
      </header>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto bg-muted/40 px-3 py-4 md:px-8"
      >
        {!messages.data ? (
          <Spinner className="mx-auto mt-10 size-6 text-muted-foreground" />
        ) : (
          <div className="mx-auto max-w-3xl space-y-1">
            {messages.data.length >= limit && (
              <div className="pb-3 text-center">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={messages.isFetching}
                  onClick={() => {
                    pinned.current = false;
                    setLimit(limit + PAGE);
                  }}
                >
                  {messages.isFetching && <Spinner />} Load older messages
                </Button>
              </div>
            )}
            {messages.data.length === 0 && (
              <p className="py-10 text-center text-sm text-muted-foreground">No messages stored for this chat yet.</p>
            )}
            {messages.data.map((m, i) => {
              const prev = messages.data[i - 1];
              const newDay = !prev || dayStart(new Date(prev.timestamp * 1000)) !== dayStart(new Date(m.timestamp * 1000));
              const grouped = !newDay && prev?.fromMe === m.fromMe && prev?.sender?.jid === m.sender?.jid;
              return (
                <div key={m.id} id={`msg-${m.id}`} className="rounded-lg">
                  {newDay && (
                    <div className="my-3 flex justify-center">
                      <span className="rounded-md bg-background/80 px-2.5 py-1 text-xs text-muted-foreground shadow-xs">
                        {dayLabel(m.timestamp)}
                      </span>
                    </div>
                  )}
                  <Bubble m={m} showSender={isGroup && !m.fromMe && !grouped} spaced={!grouped} a={actions} />
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Composer
        session={session}
        jid={jid}
        connected={connected}
        file={file}
        setFile={setFile}
        draft={draft}
        setDraft={setDraft}
        onSent={() => (pinned.current = true)}
      />

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete for everyone?</AlertDialogTitle>
            <AlertDialogDescription>
              The message is removed from this chat for everyone. They may already have read it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleting && remove.mutate(deleting)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

/* ---------------------------------- bubble ---------------------------------- */

const Ticks = ({ status }: { status: string | null }) => {
  if (status === "read" || status === "played") return <CheckCheck className="size-3.5 text-sky-500" aria-label="Read" />;
  if (status === "delivered") return <CheckCheck className="size-3.5" aria-label="Delivered" />;
  if (status === "server") return <Check className="size-3.5" aria-label="Sent" />;
  if (status === "error") return <CircleAlert className="size-3.5 text-destructive" aria-label="Failed" />;
  return <Clock className="size-3" aria-label="Sending" />;
};

const MediaUnavailable = ({ children }: { children: ReactNode }) => (
  <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
    <ImageOff className="size-4" /> {children}
  </div>
);

const MediaView = ({ media }: { media: NonNullable<Message["media"]> }) => {
  const [failed, setFailed] = useState(false);
  if (failed) return <MediaUnavailable>Media no longer available</MediaUnavailable>;
  switch (media.kind) {
    case "image":
      return (
        <a href={media.url} target="_blank" rel="noreferrer">
          <img src={media.url} alt="" loading="lazy" onError={() => setFailed(true)} className="max-h-80 rounded-lg object-cover" />
        </a>
      );
    case "sticker":
      return <img src={media.url} alt="Sticker" loading="lazy" onError={() => setFailed(true)} className="size-32" />;
    case "video":
      return <video src={media.url} controls preload="metadata" onError={() => setFailed(true)} className="max-h-80 rounded-lg" />;
    case "audio":
      return <audio src={media.url} controls preload="none" onError={() => setFailed(true)} className="w-64 max-w-full" />;
    default:
      return (
        <a
          href={media.url}
          className="flex items-center gap-3 rounded-lg border bg-background/60 p-2.5 transition-colors hover:bg-background"
        >
          <FileText className="size-8 shrink-0 text-muted-foreground" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{media.name ?? "Document"}</span>
            <span className="block truncate text-xs text-muted-foreground">{media.mime}</span>
          </span>
          <Download className="ml-auto size-4 shrink-0 text-muted-foreground" />
        </a>
      );
  }
};

const FALLBACK: Record<string, string> = {
  location: "📍 Location",
  liveLocation: "📍 Live location",
  contact: "👤 Contact card",
  contactsArray: "👤 Contact cards",
  pollCreation: "📊 Poll",
};
const MEDIA_LABEL: Record<string, string> = {
  image: "📷 Photo",
  video: "🎥 Video",
  audio: "🎤 Audio",
  document: "📄 Document",
  sticker: "Sticker",
};
/** One line describing a message, for the reply / edit bar. */
const previewText = (m: Message) =>
  m.text || (m.media && MEDIA_LABEL[m.media.kind]) || FALLBACK[m.type] || "Message";

type Actions = {
  connected: boolean;
  onReply: (m: Message) => void;
  onEdit: (m: Message) => void;
  onDelete: (m: Message) => void;
  onReact: (m: Message, emoji: string) => void;
  onJump: (id: string) => void;
  onOpenChat: (jid: string) => void;
};

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
// WhatsApp's windows (the server enforces the same)
const age = (m: Message) => Date.now() / 1000 - m.timestamp;
const canEdit = (m: Message) => m.fromMe && m.type === "text" && age(m) < 15 * 60;
const canDelete = (m: Message) => m.fromMe && age(m) < 2 * 86400;

const MessageMenu = ({ m, a }: { m: Message; a: Actions }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button
        aria-label="Message actions"
        className="absolute top-1 right-1 z-10 flex size-6 items-center justify-center rounded-full bg-background/90 text-muted-foreground opacity-0 shadow-xs transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
      >
        <ChevronDown className="size-4" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align={m.fromMe ? "end" : "start"} className="w-56">
      {a.connected && (
        <>
          <div className="flex justify-between gap-0.5 p-1">
            {QUICK_REACTIONS.map((emoji) => (
              <DropdownMenuItem
                key={emoji}
                aria-label={`React ${emoji}`}
                className={cx("size-8 justify-center p-0 text-lg", m.reactions.me === emoji && "bg-accent")}
                // same emoji again takes the reaction back, like on the phone
                onSelect={() => a.onReact(m, m.reactions.me === emoji ? "" : emoji)}
              >
                {emoji}
              </DropdownMenuItem>
            ))}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => a.onReply(m)}>
            <CornerUpLeft /> Reply
          </DropdownMenuItem>
        </>
      )}
      {m.text && (
        <DropdownMenuItem
          onSelect={() =>
            navigator.clipboard.writeText(m.text!).then(
              () => toast.success("Copied"),
              () => toast.error("Couldn't copy"),
            )
          }
        >
          <Copy /> Copy text
        </DropdownMenuItem>
      )}
      {a.connected && canEdit(m) && (
        <DropdownMenuItem onSelect={() => a.onEdit(m)}>
          <Pencil /> Edit
        </DropdownMenuItem>
      )}
      {a.connected && canDelete(m) && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => a.onDelete(m)}>
            <Trash2 /> Delete for everyone
          </DropdownMenuItem>
        </>
      )}
    </DropdownMenuContent>
  </DropdownMenu>
);

const Quote = ({ q, onJump }: { q: NonNullable<Message["quoted"]>; onJump: (id: string) => void }) => (
  <button
    type="button"
    onClick={() => onJump(q.id)}
    className="block w-full min-w-0 rounded-md border-l-4 border-primary bg-foreground/5 px-2 py-1 text-left transition-colors hover:bg-foreground/10"
  >
    <span className="block truncate text-xs font-medium text-primary">{q.fromMe ? "You" : (q.sender ?? "")}</span>
    <span className="line-clamp-2 text-xs text-muted-foreground">{q.preview}</span>
  </button>
);

const LocationView = ({ loc }: { loc: NonNullable<Message["location"]> }) => (
  <a
    href={`https://www.google.com/maps/search/?api=1&query=${loc.latitude},${loc.longitude}`}
    target="_blank"
    rel="noreferrer"
    className="flex items-center gap-3 rounded-lg border bg-background/60 p-2.5 transition-colors hover:bg-background"
  >
    <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
      <MapPin className="size-5" />
    </span>
    <span className="min-w-0">
      <span className="block truncate text-sm font-medium">{loc.name ?? "Location"}</span>
      <span className="block truncate text-xs text-muted-foreground">
        {loc.address ?? `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}`}
      </span>
    </span>
  </a>
);

const ContactCard = ({ c, onOpenChat }: { c: NonNullable<Message["contacts"]>[number]; onOpenChat: (jid: string) => void }) => {
  const digits = c.phones[0]?.replace(/\D/g, "");
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-background/60 p-2.5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <UserRound className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{c.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{c.phones.join(", ") || "No phone number"}</span>
      </span>
      {digits && (
        <Button size="sm" variant="outline" onClick={() => onOpenChat(`${digits}@s.whatsapp.net`)}>
          Message
        </Button>
      )}
    </div>
  );
};

const PollView = ({ poll }: { poll: NonNullable<Message["poll"]> }) => {
  const total = poll.options.reduce((n, o) => n + o.votes, 0);
  return (
    <div className="min-w-56 space-y-2.5">
      <div>
        <p className="flex items-center gap-1.5 font-medium">
          <ChartColumnBig className="size-4 shrink-0 text-muted-foreground" />
          {poll.name}
        </p>
        <p className="text-xs text-muted-foreground">{poll.multiple ? "Select one or more" : "Select one"}</p>
      </div>
      {poll.options.map((o, i) => (
        <div key={i} className="space-y-1">
          <div className="flex justify-between gap-3 text-sm">
            <span>{o.name}</span>
            <span className="text-muted-foreground tabular-nums">{o.votes}</span>
          </div>
          <div className="h-1.5 rounded-full bg-foreground/10">
            <div className="h-full rounded-full bg-primary" style={{ width: total ? `${(o.votes / total) * 100}%` : 0 }} />
          </div>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        {total} {total === 1 ? "vote" : "votes"}
      </p>
    </div>
  );
};

const Bubble = ({ m, showSender, spaced, a }: { m: Message; showSender: boolean; spaced: boolean; a: Actions }) => {
  const sticker = m.media?.kind === "sticker";
  const reactions = Object.values(m.reactions);
  const revoked = m.type === "revoked";
  const rich = Boolean(m.location || m.contacts || m.poll);
  // contact cards and polls carry their name as text too; the card already shows it
  const text = m.contacts || m.poll ? null : m.text;
  return (
    <div className={cx("flex", m.fromMe ? "justify-end" : "justify-start", spaced && "pt-2")}>
      <div className={cx("group relative max-w-[85%] md:max-w-[70%]", reactions.length > 0 && "mb-3")}>
        {!revoked && (a.connected || m.text) && <MessageMenu m={m} a={a} />}
        <div
          className={cx(
            "rounded-2xl px-3 py-2 text-sm shadow-xs",
            sticker
              ? "bg-transparent p-0 shadow-none"
              : m.fromMe
                ? "rounded-tr-md bg-primary/15 dark:bg-primary/25"
                : "rounded-tl-md border bg-background",
          )}
        >
          {showSender && m.sender && <p className="mb-0.5 text-xs font-medium text-primary">{m.sender.name}</p>}
          {revoked ? (
            <p className="text-muted-foreground italic">This message was deleted</p>
          ) : (
            <div className="space-y-1.5">
              {m.quoted && <Quote q={m.quoted} onJump={a.onJump} />}
              {m.media && <MediaView media={m.media} />}
              {m.location && <LocationView loc={m.location} />}
              {m.contacts?.map((c, i) => <ContactCard key={i} c={c} onOpenChat={a.onOpenChat} />)}
              {m.poll && <PollView poll={m.poll} />}
              {text ? (
                <p className="wrap-break-word whitespace-pre-wrap">{text}</p>
              ) : (
                !m.media &&
                !rich && <p className="text-muted-foreground italic">{FALLBACK[m.type] ?? `Unsupported message (${m.type})`}</p>
              )}
            </div>
          )}
          <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-muted-foreground">
            {m.edited && !revoked && <span>edited</span>}
            <span>{clock(m.timestamp)}</span>
            {m.fromMe && <Ticks status={m.status} />}
          </div>
        </div>
        {reactions.length > 0 && (
          <div
            className={cx(
              "absolute -bottom-3.5 flex items-center gap-0.5 rounded-full border bg-background px-1.5 py-0.5 text-xs shadow-xs",
              m.fromMe ? "right-2" : "left-2",
            )}
          >
            {[...new Set(reactions)].slice(0, 3).join("")}
            {reactions.length > 1 && <span className="text-muted-foreground">{reactions.length}</span>}
          </div>
        )}
      </div>
    </div>
  );
};

/* --------------------------------- composer --------------------------------- */

const MAX_UPLOAD = 64 * 1024 * 1024; // keep in sync with the server limit

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** What the server will send it as (mirrors outgoingKind in routes/inbox.ts). */
const attachmentKind = (type: string) =>
  /^image\/(jpeg|png|webp)$/i.test(type)
    ? "Photo"
    : /^video\/(mp4|3gpp)$/i.test(type)
      ? "Video"
      : type.startsWith("audio/")
        ? "Audio"
        : "Document";

const useObjectUrl = (file: File | null) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setUrl(null);
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
};

const Composer = ({
  session,
  jid,
  connected,
  file,
  setFile,
  draft,
  setDraft,
  onSent,
}: {
  session: string;
  jid: string;
  connected: boolean;
  file: File | null;
  setFile: (file: File | null) => void;
  draft: Draft | null;
  setDraft: (draft: Draft | null) => void;
  onSent: () => void;
}) => {
  const [text, setText] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const editing = draft?.mode === "edit";

  // starting a reply/edit puts the cursor in the box; editing loads the old text
  useEffect(() => {
    if (draft?.mode === "edit") setText(draft.m.text ?? "");
    if (draft) input.current?.focus();
  }, [draft]);
  const cancelDraft = () => {
    if (editing) setText("");
    setDraft(null);
  };
  const preview = useObjectUrl(file);
  const kind = file ? attachmentKind(file.type) : null;

  const attach = (f: File | null | undefined) => {
    if (!f) return;
    if (f.size > MAX_UPLOAD) return void toast.error(`${f.name} is larger than 64 MB`);
    setFile(f);
  };

  const chat = api.inbox[":session"].chats[":jid"];
  const send = useMutation({
    mutationFn: async ({ body, file, draft }: { body: string; file: File | null; draft: Draft | null }): Promise<unknown> => {
      const quoted = draft?.mode === "reply" ? draft.m.id : undefined;
      if (draft?.mode === "edit") {
        return call(chat.messages[":id"].edit.$post({ param: { session, jid, id: draft.m.id }, json: { text: body } }));
      }
      return file
        ? call(chat.media.$post({ param: { session, jid }, form: { file, ...(body && { caption: body }), ...(quoted && { quoted }) } }))
        : call(chat.messages.$post({ param: { session, jid }, json: { text: body, quoted } }));
    },
    onMutate: () => {
      onSent();
      setText("");
      setFile(null);
      setDraft(null);
    },
    onError: (e, v) => {
      setText(v.body);
      setFile(v.file);
      setDraft(v.draft);
      toast.error(e.message);
    },
  });
  const submit = () => {
    const body = text.trim();
    if (send.isPending) return;
    if (editing && body === (draft.m.text ?? "").trim()) return cancelDraft(); // nothing changed
    if (body || (file && !editing)) send.mutate({ body, file: editing ? null : file, draft });
  };

  if (!connected) {
    return (
      <div className="border-t p-3 text-center text-sm text-muted-foreground">
        This session isn't connected. Messages can be read, but not sent.
      </div>
    );
  }
  return (
    <div className="border-t">
      {draft && (
        <div className="flex items-center gap-3 border-b bg-muted/40 px-3 py-2">
          {editing ? <Pencil className="size-4 shrink-0 text-muted-foreground" /> : <CornerUpLeft className="size-4 shrink-0 text-muted-foreground" />}
          <div className="min-w-0 flex-1 border-l-4 border-primary pl-2">
            <p className="text-xs font-medium text-primary">
              {editing ? "Edit message" : `Replying to ${draft.m.fromMe ? "yourself" : (draft.m.sender?.name ?? "message")}`}
            </p>
            <p className="truncate text-xs text-muted-foreground">{previewText(draft.m)}</p>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={cancelDraft} aria-label={editing ? "Cancel editing" : "Cancel reply"}>
            <X />
          </Button>
        </div>
      )}
      {file && !editing && (
        <div className="flex items-center gap-3 bg-muted/40 px-3 py-2">
          {preview && kind === "Photo" ? (
            <img src={preview} alt="" className="size-14 rounded-md object-cover" />
          ) : preview && kind === "Video" ? (
            <video src={preview} muted className="size-14 rounded-md object-cover" />
          ) : (
            <span className="flex size-14 items-center justify-center rounded-md border bg-background">
              {kind === "Audio" ? <Music className="size-6 text-muted-foreground" /> : <FileText className="size-6 text-muted-foreground" />}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{file.name}</p>
            <p className="text-xs text-muted-foreground">
              {kind} · {formatSize(file.size)}
              {kind === "Audio" && text.trim() && " · caption is sent as a separate message"}
            </p>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={() => setFile(null)} aria-label="Remove attachment">
            <X />
          </Button>
        </div>
      )}
      <form
        className="flex items-end gap-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          ref={picker}
          type="file"
          hidden
          onChange={(e) => {
            attach(e.target.files?.[0]);
            e.target.value = ""; // allow picking the same file again
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          disabled={editing}
          onClick={() => picker.current?.click()}
          aria-label="Attach a file"
          title="Attach a photo, video, audio or document"
        >
          <Paperclip />
        </Button>
        <Textarea
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
            if (e.key === "Escape" && draft) cancelDraft();
          }}
          onPaste={(e) => {
            const pasted = !editing && e.clipboardData.files[0];
            if (pasted) {
              e.preventDefault();
              attach(pasted);
            }
          }}
          rows={1}
          placeholder={editing ? "Edit message" : file ? "Add a caption (optional)" : "Type a message"}
          aria-label={editing ? "Edited message" : file ? "Caption" : "Message"}
          className="max-h-40 min-h-10 resize-none"
        />
        <Button
          type="submit"
          size="icon-lg"
          disabled={(!text.trim() && !(file && !editing)) || send.isPending}
          aria-label={editing ? "Save edit" : "Send"}
        >
          {send.isPending ? <Spinner /> : editing ? <Check /> : <SendHorizontal />}
        </Button>
      </form>
    </div>
  );
};
