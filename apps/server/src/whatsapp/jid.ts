/** Phone number / group id → WhatsApp JID. Full JIDs (anything with "@") pass through. */
export const toJid = (to: string, isGroup = false) => {
  let id = to.replace(/[\s+]/g, "");
  if (id.includes("@")) return id;
  if (isGroup) {
    // legacy group ids look like 628123-1612345678; keep the dash only for that shape
    if (!/^\d+-\d+$/.test(id)) id = id.replace(/-/g, "");
    return `${id}@g.us`;
  }
  return `${id.replace(/-/g, "")}@s.whatsapp.net`;
};
