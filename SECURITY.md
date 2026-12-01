# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes. The integration stores
nothing secret itself: each user's Cal.com API key is kept by Gladys (account field of type
`secret`) and sent only, in the `Authorization` header, to the API address of that account
(`https://api.cal.com` by default). It never logs the key. In `/data/state.json` it keeps, per
user, the identifiers and statuses of the bookings of the window, the reminders already sent and a
digest of the account; no title, guest, e-mail address or key. Outbound HTTPS only, no listening
port. The API address is chosen by each user who enables the integration: an `http://` address
(self-hosted server on the LAN) sends the key unencrypted, and any address reachable from the
container can be queried; Gladys administrators who do not trust their household members should
not install it.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)), and Cal.com (see
its [security page](https://cal.com/security)).
