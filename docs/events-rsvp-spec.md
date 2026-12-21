# Event RSVP — specification

Status: **design, not built.** Nothing implemented, no Azure resource created.

A headcount for events such as Pradosha Kala pooja. Attendees sign in, say
whether they are coming and how many with them. Organisers see who.

Deliberately not an events platform — the point is to keep it on our own site
rather than hand a congregation's contact details to a third-party ticketing
service.

---

## 1. Where it lives

| Piece | Host | Cost |
|---|---|---|
| Event page | `saivam.cloud/events` — this Jekyll repo, GitHub Pages | $0 |
| Sign-in | Microsoft Entra (see §3) | $0 |
| API (public) | Azure Function App, Consumption | ~$0 |
| API (admin) | Azure Function App at `admin.saivam.cloud`, behind Cloudflare Access — see §5a | ~$0 |
| Storage | Azure Blob Storage | cents |

The page stays on the existing site and the existing `CNAME`. No second Pages
site and no new subdomain: GitHub Pages allows one custom domain per repository
and `saivam.cloud` already uses it.

**The API cannot live on GitHub Pages** — there is no server there. It also
cannot be an Azure Static Web Apps *managed* function: SWA answers every
`OPTIONS` at the platform level without CORS headers, and a browser call from
`saivam.cloud` to Azure is cross-origin, so the preflight would fail. A
standalone Function App handles `OPTIONS` itself. (Verified against a live SWA
during the singamtech work; see that repo's `specs/v9.7.0/`.)

## 2. Storage layout

```
events/<eventId>/rsvps/<oid>.json     one per person — SOURCE OF TRUTH
events/<eventId>/summary.json         denormalised count — CACHE ONLY
```

**One blob per person, not one per event.** A push notification deliberately
causes everyone to respond within seconds; a single shared blob would collide on
every write and exhaust its ETag retries. With one blob per person, each user
writes only their own and writes never contend, no matter how many arrive at
once.

**`summary.json` is a cache, never the truth.** It is updated after each RSVP
with an ETag and **is allowed to fail** — the RSVP itself already succeeded in
the user's own blob, so a lost race only means the displayed total lags until
the next write. Because the per-user blobs remain authoritative, drift is always
repairable: list the prefix, sum, rewrite. Ship that recompute path from day one.

Reads of `summary.json` should be edge-cached for 30–60s so a congregation
refreshing the page costs a couple of reads a minute rather than hundreds.

**When this stops being enough:** cross-event reporting, or attendance in the
thousands. Not before. See the migration triggers in the singamtech repo at
`specs/v9.7.0/shared-api-multidomain-plan.md`.

## 3. Identity

Sign-in exists to establish **identity as a key**, not to keep anyone out. It
means each person has exactly one RSVP they can return and amend, rather than
three near-duplicate entries — and it removes the honeypot, rate-limit and quota
machinery an anonymous form would need, because anonymous submission is simply
impossible.

Two options:

- **Plain Entra app registration** (multi-tenant + personal Microsoft accounts).
  Free, no MAU accounting. But Microsoft-account-only will exclude attendees who
  have only a Gmail address, and "create a Microsoft account to tell us you're
  coming" is enough friction that they will not bother.
- **Entra External ID** — free to 50,000 monthly active users, then $0.03/MAU.
  Adds Google and email one-time-passcode alongside Microsoft accounts.
  **Recommended**: email OTP means anyone with any address can sign in, and the
  address is still verified, which is the only validation required.

Avoid the SMS add-on. An unauthenticated endpoint that sends SMS is the standard
target for SMS-pumping fraud, and it is billed per message.

Browser flow is MSAL.js, authorization code with PKCE. The Function validates
the JWT signature against Microsoft's JWKS and checks `iss`, `aud`, `exp`, `nbf`.

## 4. Authorization — the control that matters

Two roles: **attendee** and **organiser**.

> **Every identity decision comes from the validated token, never from the
> request body, a query parameter or a header.**

- **The RSVP is keyed by the token's `oid` claim.** Never by a user id the
  client supplies. Without this, any signed-in user can overwrite anyone else's
  RSVP. `oid` is used rather than email because email can change; email is
  stored as data, not used as the key.
- **Organisers are an allow-list of `oid` values** in Function app settings
  (`ORGANISER_OIDS`). Simple, auditable, no role-assignment plumbing, and
  changing it is a config edit rather than a deployment. Entra app roles are the
  heavier alternative if the list ever grows.

### This breaks the write-only property, deliberately

The singamtech contact API has no read path at all, so compromising it cannot
leak submissions. **The attendee list is a genuine read of other people's
personal data**, so that property does not survive here — by requirement, not by
accident.

Consequences, which are not optional:

- The attendee list is a **separate endpoint** from the RSVP write, so its
  authorization check is explicit and independently testable.
- It returns the **minimum**: display name, coming/not, count. Not email
  addresses, unless organisers demonstrably need to contact people.
- **Log every access** — which organiser read the list, and when. It is personal
  data about a congregation.

## 5. Endpoints — split across two Function Apps

Network restriction is applied **per app**, not per route. The write path must
be reachable by every attendee on the public internet; the organiser read path
must be reachable only from an allowed IP or VNet. Those cannot both be true of
one app, so there are two.

### Public app — reachable by anyone, no restrictions

| Method | Route | Who | Purpose |
|---|---|---|---|
| `PUT` | `/api/events/{eventId}/rsvp` | any signed-in user | Create or update *my own* RSVP |
| `GET` | `/api/events/{eventId}/me` | any signed-in user | My RSVP, plus the total when the flag allows |

### Admin app — inbound restricted to the organiser IP / VNet

| Method | Route | Who | Purpose |
|---|---|---|---|
| `GET` | `/api/events/{eventId}/attendees` | **organisers only** | Who is coming |
| `POST` | `/api/events/{eventId}/recompute` | **organisers only** | Rebuild `summary.json` from source |

### Why this is better than one app with a rule

**It restores the write-only property on the internet-facing surface.** §4 noted
that the attendee list breaks the guarantee the singamtech contact API has —
that compromising the endpoint cannot leak data. Splitting puts it back: the
public app has *no code path that reads anyone else's record*, so even a total
compromise of it exfiltrates nothing. The app that can read personal data is not
on the internet at all.

`GET /me` returns only the caller's own record, keyed by their token `oid`, so
it does not weaken this.

Both apps share the same storage account and the same blobs. Both are
Consumption and cost ~$0.

## 5a. Reaching the admin app — `admin.saivam.cloud`

### The conflict to know about first

**Cloudflare's proxy replaces the client IP with its own.** If
`admin.saivam.cloud` is proxied, Azure sees a Cloudflare address on every
request, so an IP allow-list must either block everything or allow all
Cloudflare ranges — at which point anyone routing through Cloudflare reaches the
app and the restriction means nothing.

So "behind Cloudflare" and "restricted by client IP" are mutually exclusive
unless something else does the authenticating.

### Recommended — Cloudflare Access (Zero Trust)

Proxy `admin.saivam.cloud`, and let Cloudflare authenticate the organiser at the
edge before the request reaches Azure. Allow only Cloudflare ranges at Azure, and
have the Function verify the signed `Cf-Access-Jwt-Assertion` header Cloudflare
adds.

Why this over an IP allow-list:

- **It removes the IP-churn failure.** Home and office broadband addresses
  change; when they do, an allow-list breaks the admin view with a bare
  connection error and someone has to notice and fix it. Access is
  identity-based, so organisers work from anywhere, including a phone on
  cellular.
- **Free for up to 50 users.** There are a handful of organisers.
- **No certificate to own.** Cloudflare terminates TLS for the custom domain;
  the origin leg targets `*.azurewebsites.net` with Microsoft's own always-valid
  certificate, satisfying Full (Strict). This sidesteps the preview/defect risk
  described below entirely.
- **The check is cryptographic, not network-based.** Cloudflare signs the
  assertion and the Function verifies it, so reaching the Azure hostname
  directly is useless without one.

That gives four independent layers on the admin path — Access at the edge, Azure
restricted to Cloudflare ranges, the signed Access JWT verified in the Function,
and the `ORGANISER_OIDS` check on the Entra token. Each fails differently and
none is load-bearing alone.

The real cost: Cloudflare becomes a hard dependency for organiser access. If
Access is down, the attendee list is unreachable until it returns — though the
blobs are still readable in the Azure portal.

### Fallback — direct DNS, no proxy

CNAME `admin.saivam.cloud` straight to the Function App (DNS-only / grey cloud).
Azure then sees the real client IP and an allow-list works as intended. Costs:
you own a certificate, and you accept the IP-churn problem above.

### Certificates on Flex Consumption — supported, but read this

Flex Consumption **does** support custom domains and App Service managed
certificates, via site-scoped certificates (a newer model than the shared
webspace certificates of classic App Service). The "Basic tier and above"
prerequisite on the App Service certificate documentation does **not** govern
Flex.

Two caveats:

- **The TLS/SSL certificate support is in public preview**, not GA.
- **There is a known defect**: since 15 August 2025, managed certificates on
  Consumption and Flex Consumption have been reported staying pending and
  expiring without binding. Microsoft's documented workaround is to upload and
  bind your own certificate. A certificate that silently fails to renew takes
  the endpoint down with a browser TLS error, which reads as a compromise rather
  than an outage.

**Decision: accepted risk.** At this scale the preview status and the renewal
defect are a fair trade for a low-cost option. Recorded so it is not re-argued.

**Remedy if a certificate sticks in pending or expires** — delete the custom
domain binding and the certificate on the *events* Function App, then recreate
both. This is known to work.

> Scope: this applies to the events project's own Function App only. It is not
> a procedure to run against `singamtechwwwsite`, whose `www.singamtech.com` and
> `singamtech.com` bindings serve production.

Two things that follow from accepting it:

- **The gap is detection, not repair.** Managed certificates renew roughly 30
  days before expiry, so a stalled renewal is silent — the first signal is an
  organiser hitting a browser TLS warning, which looks like a compromise rather
  than an expired certificate. Set a certificate-expiry alert, or failing that a
  recurring reminder to check it. Cheap, and it turns a mystery outage into a
  two-minute fix.
- **Trigger to move to properly managed certificates:** rising user volume or
  any service-level requirement on the admin path — for example organisers
  needing dependable access during an event rather than at their convenience. At
  that point a dedicated plan (reliable managed certificate, reliable access
  restrictions, no cold start) becomes worth its cost.

The Cloudflare Access route remains preferable where available, because no
certificate lives on the Function App at all — but it is no longer a blocker
either way.

### Inbound IP restriction on Flex — still the real constraint

Separately from certificates: inbound IP restrictions are **not reliable on Flex
Consumption**. It runs on Container Apps ingress rather than App Service access
restrictions, and the documented way to close inbound access there is a
**private endpoint**, requiring a VNet. Certificate support does not change this.

If the fallback (direct DNS + IP allow-list) is chosen, the admin app therefore
needs one of:

1. **Classic Consumption** with access restrictions, if available in-region.
2. **Flex + private endpoint**, with organisers reaching it over VPN or Bastion —
   strongest isolation, most operational overhead.
3. **Dedicated App Service plan (B1, ~$149/yr)** — reliable access restrictions
   and a reliable managed certificate. Only if 1 and 2 are unworkable.

The **public app has none of these constraints** and can be Flex Consumption
regardless.

### IP restriction is not authentication

Keep the `ORGANISER_OIDS` token check on the admin endpoints **as well as** the
network restriction. They fail differently: the network rule stops anyone
outside the office reaching the app at all, the token check stops a signed-in
non-organiser who *is* on the allowed network. Neither substitutes for the other.

Operational cost worth pricing in: a home or office broadband IP usually
changes. When it does, the organiser view breaks with a connection error rather
than a clear message, and someone has to update the rule. A VNet plus VPN avoids
that at the cost of setup.

## 6. Showing the total — server-side flag

Attendees may see the total, controlled by a flag.

**The flag must be enforced in the API, not in the page.** A Jekyll page that
fetches the total and conditionally renders it has already sent the number to
the browser, where anyone can read it in DevTools.

```json
{ "you": { "coming": true, "count": 4 }, "total": 37 }   // flag on
{ "you": { "coming": true, "count": 4 } }                 // flag off
```

As a Function app setting, toggling takes effect on the next request — no Jekyll
rebuild, no Pages redeploy. Useful if the total should stay hidden until nearer
the event.

The **attendee list is never behind this flag.** Some people will not want their
attendance visible to the congregation. Organiser-only, always.

## 7. Notifications and the native app

The requirement is a push telling people about an event, with a "coming" button.

**Node.js does not convert into an iPhone app.** Node is the server and stays
where it is; what becomes an app is the front end.

- **PWA with Web Push — start here.** iOS 16.4+ supports web push for PWAs added
  to the home screen. Free, no Apple Developer account, no App Store review. The
  real catch: on iOS, push only works after the user taps *Share → Add to Home
  Screen*, which is poorly discovered and will need explaining to a congregation.
- **Capacitor wrapper + APNs — later, if adoption justifies it.** $99/year plus
  review, and Apple rejects thin web wrappers under Guideline 4.2 ("minimum
  functionality"). An RSVP screen in a shell is close to the archetype they
  refuse; push alone may not carry it.

Azure Notification Hubs handles both APNs and Web Push, free to 1M pushes/month,
so the server side is unchanged between the two routes. Prove people actually
use push RSVPs before paying for a distribution channel.

## 8. Privacy

Attendees must be told, on the page, before they sign in:

- What is stored: name, verified email, whether coming, how many.
- That **organisers can see who is attending**.
- That the total may be shown to everyone when enabled.
- How to have their RSVP removed.

## 9. Open questions

1. Entra External ID, or Microsoft-account-only? (§3 recommends External ID.)
2. Who are the organisers — the initial `ORGANISER_OIDS` list?
3. Does the attendee list need email addresses, or are names enough?
4. Superseded by §5 — there are now **two** Function Apps for this site, split
   by access level rather than by site. Whether the *public* one is shared with
   singamtech's contact API is still open: shared is cheaper and already
   planned, separate keeps a congregation's data in its own blast radius. The
   admin app is separate regardless, because only it carries a network
   restriction.
5. Is there a cap on "how many are coming"? An authenticated user can still type
   500. Auth tells you who did it, which is usually enough — but a sane maximum
   costs nothing.

## 10. Cost

Owner's pricing-calculator estimate, Flex Consumption + storage: **$2.06/month
(~$25/year)**, against a $100/year budget across all sites.

That is conservative — the $1.96 of it prices storage at 50 GB capacity with
1,000 GB retrieval and 1,000 GB write. A headcount uses a rounding error of
that. The Functions line at $0.10 is effectively the free grant (1M executions,
400,000 GB-s per month).

Cloudflare Access is free to 50 users. Entra External ID is free to 50,000 MAU.

Co-locate the Function App with its storage account to avoid cross-region
transfer. Pricing is the same across the candidate regions, so this is about
latency, not cost.
