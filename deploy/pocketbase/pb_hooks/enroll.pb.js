// Access service-token policy protects the entire public tunnel hostname.
// This key is an additional check specific to enrollment, not an admin credential.
routerAdd("POST", "/api/albion/enroll", (e) => {
  const expected = $os.getenv("PB_ENROLL_KEY");
  const provided = e.request.header.get("X-Albion-Enroll");
  if (expected.length !== 64 || !$security.equal(provided, expected)) {
    return e.json(403, { message: "Forbidden" });
  }
  const input = new DynamicModel({ email: "" });
  e.bindBody(input);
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
