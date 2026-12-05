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

  async credential(realm) {
    const row = await this.ctx.storage.get("session");
    if (!row || row.realm !== realm || Date.now() >= row.end) return null;
    return row.token || null;
  }

  async approveDesktop(source, owner) {
    return this.ctx.storage.transaction(async txn => {
      const current = await txn.get("desktopGrant");
      const now = Date.now();
      if (current && now < current.end && current.source !== source) return false;
      const end = now + 30 * 60 * 1000;
      await txn.setAlarm(end);
      await txn.put("desktopGrant", { source, owner, end });
      return true;
    });
  }

  async desktopGrant() {
    const row = await this.ctx.storage.get("desktopGrant");
    return row && Date.now() < row.end ? { source: row.source, owner: row.owner } : null;
  }

  async desktopSourceActive() {
    const row = await this.ctx.storage.get("session");
    return !!row && Date.now() < row.end;
  }

  // Distinct rate-limit objects use a different key namespace from sessions.
  async take(windowSeconds, limit, minGap = 0) {
    return this.ctx.storage.transaction(async txn => {
      const now = Date.now();
      let recent = await txn.get("recent") || [];
      recent = recent.filter(time => now - time < windowSeconds * 1000);
      if (recent.length >= limit || (recent.length && now - recent.at(-1) < minGap * 1000)) return false;
      await txn.setAlarm(now + windowSeconds * 1000);
      await txn.put("recent", [...recent, now]);
      return true;
    });
  }

  async delete() {
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    await this.delete();
  }
}
