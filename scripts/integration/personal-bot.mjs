import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export function personalBot() {
  // Independent, disposable personal caller. No live account or shared secret
  // can issue these tickets. Each one is consumed once, even on a mismatch.
  const tickets = new Map();
  function issue(args, overrides = {}, operation = "lookupCampaign") {
    const proof = crypto.randomUUID();
    const requestHash =
      createHash("sha256")
        .update(JSON.stringify([operation, args]))
        .digest("base64url") + "=";
    tickets.set(proof, {
      dmId: "dm",
      grantRevision: args.grantRevision,
      requestHash,
      expires: Date.now() + 30000,
      personal: true,
      ...overrides,
    });
    return proof;
  }
  const verifyBotCaller = {
    async verifyBotCaller(request) {
      assert.equal(request.method, "POST");
      assert.equal(request.url, "https://campaign-caller.invalid/consume");
      const proof = request.headers.get("Authorization").slice(7);
      const ticket = tickets.get(proof);
      tickets.delete(proof);
      const body = await request.json();
      assert.deepEqual(Object.keys(body).sort(), [
        "dmId",
        "grantRevision",
        "requestHash",
      ]);
      const valid =
        ticket?.personal &&
        ticket.expires > Date.now() &&
        Object.keys(body).every((k) => body[k] === ticket[k]);
      return new Response(null, { status: valid ? 204 : 403 });
    },
  };
  return { issue, verifyBotCaller: verifyBotCaller.verifyBotCaller };
}
