# Permissions and access control · Step 03.4

[Step 03](../step-03.md) · [API contracts](contracts.md) · [Original inventory](api.md)

The [Worker policy table](../../worker/permissions.ts) assigns an access rule to each of the 108 actions in the [API registry](../../shared/apiContracts.ts). The dispatcher checks the session, role and selected character before handing control to a handler or returning a saved result. Domain rules still determine whether the specific change is valid. The [shared campaign permissions](../../shared/permissions.ts) also drive which controls appear in the app.

## Who can do what

| Caller                          | Access                                                                                                                                                    | Limits                                                                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Signed out                      | Health, public schedule, registration, login, password challenges and logout                                                                              | Each account flow checks its own credentials or challenge. Anonymous `auth.options` returns an empty list.                      |
| Guest with a valid key          | Sign up for a club game or withdraw the guest's own signup                                                                                                | The key grants no campaign or schedule management access.                                                                       |
| Signed-in member                | Own profile, shared documents, member schedule and own signups                                                                                            | Site and campaign administration have separate checks.                                                                          |
| Player                          | Create and manage own active characters. Read and edit their journals, hirelings and forces. Add funds to their wallets and use normal financial actions. | The server resolves the owner of each selected character. Other characters require their own authorization.                     |
| Player with territories enabled | Manage permitted territory operations, run scouting and see revealed map information                                                                      | DM actions such as map imports, direct hex edits, forced mission completion and territory deletion remain restricted.           |
| Treasury delegate               | Deposit, withdraw or both through an authorized character with territory access                                                                           | A grant applies to a specific treasury. It gives no control over the owning character, wallet, ledger history or other records. |
| Campaign DM                     | Review active characters and wallets, make documented adjustments, manage access, edit campaign settings and reveal maps                                  | The actor stays distinct from the character owner. Campaign status alone grants no site or club administration rights.          |
| Referee                         | Manage games, signups and attendance                                                                                                                      | Campaign and site privileges are independent.                                                                                   |
| Site administrator              | Manage users, keys, documents and games                                                                                                                   | Campaign actions still require the corresponding character or DM access.                                                        |

The legacy name lookup returns only a signed-in player's own ID and display name, or the active choices for a DM. The D1 login page uses email. An older picker that relies on anonymous names will have no choices. The compatibility action remains available.

## When permissions change

1. The Worker resolves an unexpired session and active account from D1. Sign-in builds the roster from the new session after checking credentials. Character ownership comes from the active character row, including when the stored JSON still names an earlier owner.
2. For direct changes, `SessionAccess.batch` checks access inside the transaction. [Gameplay and uploads](../../worker/game.ts) and [financial operations](../../worker/finance.ts) also have transactional checks for their own records, versions and permissions. A change that loses authorization before commit must fail without applying the guarded write.
3. Saved results pass through current access checks. Character creation retries must still match the owner. Replayed field edits check that the hex is still visible. [Response filters](../../worker/projections.ts) apply to campaign snapshots, status calls and gameplay results. Player views include the starting 4.4 hex, explicit DM reveals and completed scouting with results viewed. DM notes, reactions, hidden scouting details, loyalty and webhook URLs stay out of player views. Even the DM’s general roster excludes loyalty. Only the authoring DM and their verified personal assistant can read the [separate private record](../step-11.md). Only that DM can save it.
4. Before returning a protected reply, the Worker checks the session and relevant role, character owner, roster or treasury permissions again. A read that loses access returns 403. A command that may already have committed returns 503 with no protected result. Check the current state and preserve its original retry identifier. A conflict during the write can also return 409.

## Browser and files

[Session startup](../../src/App.tsx) verifies a saved D1 login before showing the previous campaign or resuming edits. A fresh page needs a connection to the local server. Retry becomes available if verification fails. A tab already open can retain its offline view and drafts. Background refresh and [changes in another tab](../../src/google-sheets-api.ts) invalidate stale work when access changes are detected. Revocation cannot erase data someone already viewed or copied, or instantly update a disconnected device.

[Territory drafts](../../src/app/territoryStorage.ts) are separated by account, character and role. Older drafts with recognizable DM data stay restricted. Changing roles clears derived views and preserves drafts and pending commands. A [working copy download](../../src/app/workingCopy.ts) is scoped to the active account and visible characters. Browser storage remains local to that browser profile and can be inspected by someone with device access. Use separate browser profiles on shared devices.

[Shared images](../../worker/media.ts) retain their existing share-by-link behavior. Anyone with an active link can view the image. The local route checks file category and active character, checks a map's active territory reference, excludes workbooks and requests no caching. Avoid putting private notes in shared images. Member documents use the authenticated document API.

## Maintenance and verification

- Add a policy with each new API action. Define target ownership and visibility, validate the specific permission at commit and check stored replies after revocation. Include tests for allowed and denied cases.
- Run `npm run d1:test` for [Worker and transactional tests](../../worker/tests/d1.test.ts) against disposable synthetic databases. Run `npm test` for [browser access tests](../../tests/accessControl.test.tsx), session changes, drafts, the wallet and application flows.
- This step uses the existing 0023 schema. [Step 03.5](recovery.md) added a read-only save check restricted to the initiating account and current access. [Automatic saves](automatic-saves.md) use the same permissions and preserve earlier unpublished DM edits for review.
