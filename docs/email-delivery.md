# Confirmation and password-reset email delivery

## Verified diagnosis — 4 December 2026

The configured custom SMTP relay is Brevo (`smtp-relay.brevo.com`, port 587), with a Gmail sender address. Supabase Confirm Email remains enabled. The affected test account was already confirmed, so another signup-confirmation request was not the correct recovery action.

A controlled `/recover` request returned HTTP 200 at 19:54 Philippine time. The Auth log recorded the request and the account's `recovery_sent_at` was updated. The mailbox owner then confirmed finding the password-reset message in Spam/Junk. These establish that the reset message reached that mailbox; an HTTP 200 response alone would not establish receipt.

Inbox placement remains a sender-deliverability limitation. Brevo documents that free sender domains can be filtered as spam and cannot be authenticated through the customer's DNS. The project owner currently has no custom domain. Do not invent a sender domain, DKIM records or an Inbox-delivery guarantee. See [Brevo sender requirements](https://help.brevo.com/hc/en-us/articles/14925263522578-Comply-with-Gmail-Yahoo-and-Microsoft-s-requirements-for-email-senders) and [domain authentication](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM-DMARC).

## Application fixes

- Resend Confirmation explains that it is for unconfirmed accounts. Already-confirmed users are directed to Forgot password; the UI does not expose whether an arbitrary address has an account.
- Forgot password validates/trims the email and uses the configured `/update-password` redirect. A 60-second request cooldown survives refresh and prevents repeated clicks from implying a fresh message was sent every time. Server rate limits remain enabled.
- A successful response says only that the reset request was accepted, with Inbox/Spam guidance. Provider/rate-limit errors do not show a success message.
- The password-update page waits for a server-verified session. Missing, invalid or expired links show a fresh-link action instead of an unusable password form. A successful update hides the form and directs the user to sign in.
- Password length/character rules and mandatory email confirmation remain enforced. No accounts, roles, SMTP credentials or provider limits are reset by these frontend changes.

## Current user steps

1. Search Inbox and Spam/Junk for the newest reset email and select **Not spam** for the legitimate BUSTRA message.
2. Open its reset link once and set your own strong password. Never share that link or password with support.
3. If the link has expired or was already used, request another reset link after the cooldown and use the newest message.

Marking a message Not spam is a mailbox-specific action, not a guarantee for other users. When a controlled custom domain becomes available, verify it in Brevo, add the provider-supplied DNS authentication records, verify the chosen sender and then update Supabase's From address. This requires the actual domain/DNS owner; no domain purchase or paid upgrade was performed.

## Verification

The production build, TypeScript and **27 browser checks** passed across desktop, tablet and mobile. Automated recovery tests cover request formatting/redirects, cooldown after refresh, missing/expired sessions, strong matching passwords, successful update completion and SMTP failure handling. Software fixtures never send real email or change production passwords. Hosted request evidence and mailbox receipt were checked separately. The owner had not yet attempted the actual password change when this diagnosis was recorded. Private logs and recipient details are excluded from the repository.
