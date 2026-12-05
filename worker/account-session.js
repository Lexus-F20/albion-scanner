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

  // Private installers use content-addressed, separate object IDs. They
  // never create session rows or alarms and are immutable after sealing.
  async installerReady() {
    return (await this.ctx.storage.get("installer-sealed")) === true;
  }

  async installerWrite(index, count, bytes) {
    if (!Number.isInteger(index) || !Number.isInteger(count) || count < 1 || count > 24 ||
        index < 0 || index >= count || !(bytes instanceof Uint8Array) ||
        bytes.byteLength < 1 || bytes.byteLength > 1024 * 1024) throw new Error("Invalid installer block");
    await this.ctx.storage.transaction(async txn => {
      if (!(await txn.get("installer-sealed"))) await txn.put("installer-block:" + index, bytes);
    });
  }

  async installerSeal(count) {
    if (!Number.isInteger(count) || count < 1 || count > 24) return false;
    return this.ctx.storage.transaction(async txn => {
      if (await txn.get("installer-sealed")) return true;
      const keys = Array.from({ length: count }, (_, i) => "installer-block:" + i);
      const values = await txn.get(keys);
      if (values.size !== count) return false;
      await txn.put("installer-sealed", true);
      return true;
    });
  }

  async installerRead(index) {
    if (!Number.isInteger(index) || index < 0 || index >= 24 || !(await this.installerReady())) return null;
    return this.ctx.storage.get("installer-block:" + index);
  }

  async delete() {
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    await this.delete();
  }
}
