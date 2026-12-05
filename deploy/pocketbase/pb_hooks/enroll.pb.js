// Access service-token policy protects the entire public tunnel hostname.
// This key is an additional check for this private route, not an admin credential.
routerAdd("POST", "/api/albion/enroll", (e) => {
  const expected = $os.getenv("PB_ENROLL_KEY");
  const provided = e.request.header.get("X-Albion-Enroll");
  if (expected.length !== 64 || !$security.equal(provided, expected)) {
    return e.json(403, { message: "Forbidden" });
  }
  const input = new DynamicModel({ email: "", operation: "" });
  e.bindBody(input);
  if (input.operation === "registrationStats") {
    // The VPS owner identity is independent from the current invitation list.
    // Require a live, verified user token as well as both machine-side checks.
    const owner = $os.getenv("PB_STATS_OWNER_EMAIL").trim().toLowerCase();
    if (!owner || !e.auth || e.auth.collection().name !== "users" ||
        e.auth.getBool("verified") !== true || e.auth.email().toLowerCase() !== owner) {
      return e.json(403, { message: "Forbidden" });
    }
    const result = new DynamicModel({ total: 0, verified: 0, last7Days: 0 });
    e.app.db().newQuery(
      "SELECT count(*) AS total, count(CASE WHEN verified = 1 THEN 1 END) AS verified, " +
      "count(CASE WHEN julianday(created) BETWEEN julianday('now','-7 days') AND julianday('now') THEN 1 END) AS last7Days FROM users"
    ).one(result);
    e.response.header().set("Cache-Control", "no-store");
    return e.json(200, { total: result.total, verified: result.verified, last7Days: result.last7Days });
  }
  if (input.operation) return e.json(400, { message: "Invalid operation" });
  const email = input.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return e.json(400, { message: "Invalid email" });
  }
  e.app.runInTransaction((tx) => {
    const found = tx.findRecordsByFilter("users", "email = {:email}", "", 1, 0, { email });
    if (found.length) return;
    const record = new Record(tx.findCollectionByNameOrId("users"));
    record.setEmail(email);
    record.setPassword($security.randomString(48));
    tx.save(record);
  });
  return e.noContent(204);
});
