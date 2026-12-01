import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  CircleAlert,
  Clock,
  Download,
  FileText,
  ImageOff,
  Inbox,
  MessageSquareDashed,
  Music,
  Paperclip,
  Search,
  SendHorizontal,
  Users,
  X,
} from "lucide-react";
import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { api, call } from "@/api";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { initials } from "@/lib/helpers";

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
        {session && <ChatList session={session} active={jid} onOpen={(c) => select({ c })} />}
      </aside>

      <section className={cx("flex min-h-0 min-w-0 flex-1 flex-col", !jid && "hidden md:flex")}>
        {session && jid ? (
          <Conversation key={`${session}/${jid}`} session={session} jid={jid} connected={connected} onBack={() => select({ c: null })} />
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

const ChatAvatar = ({ chat, className }: { chat: Pick<Chat, "name" | "isGroup">; className?: string }) => (
  <Avatar className={cx("size-10", className)}>
    <AvatarFallback className="bg-primary/10 text-sm text-primary">
      {chat.isGroup ? <Users className="size-4.5" /> : initials(chat.name.replace(/^\+/, ""))}
    </AvatarFallback>
  </Avatar>
);

const ChatList = ({ session, active, onOpen }: { session: string; active: string | null; onOpen: (jid: string) => void }) => {
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const chats = useQuery({ queryKey: ["chats", session, q], queryFn: () => fetchChats(session, q) });

  return (
    <>
      <div className="border-b p-3">
        <div className="relative">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats"
            className="pl-8"
            aria-label="Search chats"
          />
        </div>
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
                  <ChatAvatar chat={c} />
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

const Conversation = ({
  session,
  jid,
  connected,
  onBack,
}: {
  session: string;
  jid: string;
  connected: boolean;
  onBack: () => void;
}) => {
  const queryClient = useQueryClient();
  const [limit, setLimit] = useState(PAGE);
  const [file, setFile] = useState<File | null>(null);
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
  }, [lastId, messages.data?.length, file]); // file: the attachment preview shrinks the list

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
        <ChatAvatar chat={{ name, isGroup }} />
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
                <div key={m.id}>
                  {newDay && (
                    <div className="my-3 flex justify-center">
                      <span className="rounded-md bg-background/80 px-2.5 py-1 text-xs text-muted-foreground shadow-xs">
                        {dayLabel(m.timestamp)}
                      </span>
                    </div>
                  )}
                  <Bubble m={m} showSender={isGroup && !m.fromMe && !grouped} spaced={!grouped} />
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
        onSent={() => (pinned.current = true)}
      />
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
  pollCreation: "📊 Poll",
};

const Bubble = ({ m, showSender, spaced }: { m: Message; showSender: boolean; spaced: boolean }) => {
  const sticker = m.media?.kind === "sticker";
  const reactions = Object.values(m.reactions);
  return (
    <div className={cx("flex", m.fromMe ? "justify-end" : "justify-start", spaced && "pt-2")}>
      <div className={cx("relative max-w-[85%] md:max-w-[70%]", reactions.length > 0 && "mb-3")}>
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
          {m.type === "revoked" ? (
            <p className="text-muted-foreground italic">This message was deleted</p>
          ) : (
            <div className="space-y-1.5">
              {m.media && <MediaView media={m.media} />}
              {m.text ? (
                <p className="wrap-break-word whitespace-pre-wrap">{m.text}</p>
              ) : (
                !m.media && <p className="text-muted-foreground italic">{FALLBACK[m.type] ?? `Unsupported message (${m.type})`}</p>
              )}
            </div>
          )}
          <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-muted-foreground">
            {m.edited && <span>edited</span>}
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
  onSent,
}: {
  session: string;
  jid: string;
  connected: boolean;
  file: File | null;
  setFile: (file: File | null) => void;
  onSent: () => void;
}) => {
  const [text, setText] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const preview = useObjectUrl(file);
  const kind = file ? attachmentKind(file.type) : null;

  const attach = (f: File | null | undefined) => {
    if (!f) return;
    if (f.size > MAX_UPLOAD) return void toast.error(`${f.name} is larger than 64 MB`);
    setFile(f);
  };

  const send = useMutation({
    mutationFn: ({ body, file }: { body: string; file: File | null }) =>
      file
        ? call(
            api.inbox[":session"].chats[":jid"].media.$post({
              param: { session, jid },
              form: { file, ...(body && { caption: body }) },
            }),
          )
        : call(api.inbox[":session"].chats[":jid"].messages.$post({ param: { session, jid }, json: { text: body } })),
    onMutate: () => {
      onSent();
      setText("");
      setFile(null);
    },
    onError: (e, v) => {
      setText(v.body);
      setFile(v.file);
      toast.error(e.message);
    },
  });
  const submit = () => {
    if ((text.trim() || file) && !send.isPending) send.mutate({ body: text.trim(), file });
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
      {file && (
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
          onClick={() => picker.current?.click()}
          aria-label="Attach a file"
          title="Attach a photo, video, audio or document"
        >
          <Paperclip />
        </Button>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.files[0];
            if (pasted) {
              e.preventDefault();
              attach(pasted);
            }
          }}
          rows={1}
          placeholder={file ? "Add a caption (optional)" : "Type a message"}
          aria-label={file ? "Caption" : "Message"}
          className="max-h-40 min-h-10 resize-none"
        />
        <Button type="submit" size="icon-lg" disabled={(!text.trim() && !file) || send.isPending} aria-label="Send">
          {send.isPending ? <Spinner /> : <SendHorizontal />}
        </Button>
      </form>
    </div>
  );
};
