/** Phone number / group id → WhatsApp JID. Full JIDs (anything with "@") pass through. */
export const toJid = (to: string, isGroup = false) => {
  let id = to.replace(/[\s+]/g, "");
  if (id.includes("@")) return id.replace(/@c\.us$/, "@s.whatsapp.net"); // c.us: the old suffix some libraries still use
  if (isGroup) {
    // legacy group ids look like 628123-1612345678; keep the dash only for that shape
    if (!/^\d+-\d+$/.test(id)) id = id.replace(/-/g, "");
    return `${id}@g.us`;
  }
  return `${id.replace(/-/g, "")}@s.whatsapp.net`;
};

/**
 * What `to` may be: a phone number with country code (spaces, +, dashes and brackets allowed),
 * a group id, or a JID. Anything else (names, usernames, typos) would make WhatsApp ignore the
 * request until Baileys' 60 s query timeout, so it's rejected up front.
 */
export const isValidRecipient = (to: string) => {
  const v = to.trim();
  if (v.includes("@")) return /^\d[\d-]*(:\d+)?@(s\.whatsapp\.net|c\.us|g\.us|lid)$/.test(v);
  return /^\+?[\d\s().-]+$/.test(v) && /^\d{5,25}$/.test(v.replace(/\D/g, ""));
};
