import {
  BufferJSON,
  initAuthCreds,
  proto,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
} from "baileys";
import { db } from "../db/index.ts";

const parse = (value: string) => JSON.parse(value, BufferJSON.reviver);
const stringify = (value: unknown) => JSON.stringify(value, BufferJSON.replacer);

/** Baileys auth state backed by the wa_auth table (keys: "creds" and "<type>-<id>", as in v4). */
export const useDbAuthState = async (sessionId: string) => {
  const forSession = db.selectFrom("wa_auth").where("session_id", "=", sessionId);

  const credsRow = await forSession.select("value").where("id", "=", "creds").executeTakeFirst();
  const creds: AuthenticationCreds = credsRow ? parse(credsRow.value) : initAuthCreds();

  const write = (id: string, category: string, value: string) =>
    db
      .insertInto("wa_auth")
      .values({ session_id: sessionId, id, category, value })
      .onConflict((oc) => oc.columns(["session_id", "id"]).doUpdateSet({ category, value }))
      .execute();

  const state: AuthenticationState = {
    creds,
    keys: {
      async get(type, ids) {
        const out: { [id: string]: SignalDataTypeMap[typeof type] } = {};
        if (!ids.length) return out;
        const rows = await forSession
          .select(["id", "value"])
          .where("id", "in", ids.map((id) => `${type}-${id}`))
          .execute();
        const byId = new Map(rows.map((r) => [r.id, r.value]));
        for (const id of ids) {
          const raw = byId.get(`${type}-${id}`);
          if (!raw) continue;
          let value = parse(raw);
          if (type === "app-state-sync-key") value = proto.Message.AppStateSyncKeyData.fromObject(value);
          out[id] = value;
        }
        return out;
      },
      async set(data) {
        await db.transaction().execute(async (trx) => {
          for (const [category, entries] of Object.entries(data)) {
            for (const [id, value] of Object.entries(entries ?? {})) {
              const key = `${category}-${id}`;
              if (value) {
                await trx
                  .insertInto("wa_auth")
                  .values({ session_id: sessionId, id: key, category, value: stringify(value) })
                  .onConflict((oc) =>
                    oc.columns(["session_id", "id"]).doUpdateSet({ value: stringify(value) }),
                  )
                  .execute();
              } else {
                await trx
                  .deleteFrom("wa_auth")
                  .where("session_id", "=", sessionId)
                  .where("id", "=", key)
                  .execute();
              }
            }
          }
        });
      },
    },
  };

  return { state, saveCreds: () => write("creds", "credentials", stringify(creds)) };
};
