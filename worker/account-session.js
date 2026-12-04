import { DurableObject } from "cloudflare:workers";

// One short-lived object per opaque session, addressed by the hash of the cookie.
export class AccountSession extends DurableObject {
  async create(row) {
    await this.ctx.storage.transaction(async txn => {
      await txn.setAlarm(row.end);
      await txn.put("session", row);
    });
  }

  async read(realm) {
    const row = await this.ctx.storage.get("session");
    if (!row || row.realm !== realm || Date.now() >= row.end) return null;
    return { email: row.email };
  }

  async delete() {
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    await this.delete();
  }
}
