# Confirmation and password-reset email delivery

## Verified diagnosis — 4 December 2026

The configured custom SMTP relay is Brevo (`smtp-relay.brevo.com`, port 587), with a Gmail sender address. Supabase Confirm Email remains enabled. The affected test account was already confirmed, so another signup-confirmation request was not the correct recovery action.

A controlled `/recover` request returned HTTP 200 at 19:54 Philippine time. The Auth log recorded the request and the account's `recovery_sent_at` was updated. The mailbox owner then confirmed finding the password-reset message in Spam/Junk. These establish that the reset message reached that mailbox; an HTTP 200 response alone would not establish receipt.

After updating the sender display name, subjects and minimal transactional templates, a second controlled recovery request was accepted at **20:19 Philippine time**. The recipient confirmed that the new **“Reset your BUSTRA password”** email from **“BUSTRA Accounts”** appeared in **Primary / Inbox**. This verifies one actual delivery; it does not establish a guaranteed category for every address or future message.

Inbox placement remains a sender-deliverability limitation. Brevo documents that free sender domains can be filtered as spam and cannot be authenticated through the customer's DNS. The project owner currently has no custom domain. Do not invent a sender domain, DKIM records or an Inbox-delivery guarantee. See [Brevo sender requirements](https://help.brevo.com/hc/en-us/articles/14925263522578-Comply-with-Gmail-Yahoo-and-Microsoft-s-requirements-for-email-senders) and [domain authentication](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM-DMARC).

## Application fixes

- The Login page contains only the login form and normal account/recovery links. The separate confirmation-email form was removed.
- Submitting login details for an unconfirmed account opens `/verify-email`. That separate step uses the submitted email without asking for it again, requests verification once when the cooldown permits, and retains the 60-second limit after refresh. Passwords are never copied into navigation state or email requests. Invalid credentials remain on Login and do not request mail.
- New registration and login verification links use `/auth/confirm?flow=login`, so a just-registered user can use the initial email during the resend cooldown. After verifying the real Auth user, the callback reads the role from the protected profile and enters that account's appropriate destination. It does not ask for a second login. Legacy `/auth/confirm` links now retain the verified session too; the former branch signed it out and sent the user back to Login. Both callbacks enter `/account`, `/employee` or `/admin` according to the current database role. If verification happens in another tab of the same browser, the original verification step follows the shared Auth session automatically. A different browser or device has its own session; automatic entry happens where the confirmation link is opened.
- Email verification remains a one-time ownership check, not an email challenge on every future login. Already-verified accounts sign in normally. Confirm Email, verified-account RLS and staff permissions remain enforced; unverified accounts do not receive protected access.
- Forgot password validates/trims the email and uses the configured `/update-password` redirect. A 60-second request cooldown survives refresh and prevents repeated clicks from implying a fresh message was sent every time. Server rate limits remain enabled.
- A successful response says only that the reset request was accepted, with Inbox/Spam guidance. Provider/rate-limit errors do not show a success message.
- The password-update page waits for a server-verified session. Missing, invalid or expired links show a fresh-link action instead of an unusable password form. A successful update hides the form and directs the user to sign in.
- Password length/character rules and mandatory email confirmation remain enforced. No accounts, roles, SMTP credentials or provider limits are reset by these frontend changes.

The hosted sender name is **BUSTRA Accounts**. Confirmation uses the subject **Verify your BUSTRA email** and `supabase/templates/confirmation.html`; recovery uses **Reset your BUSTRA password** and `supabase/templates/recovery.html`. Both templates use Supabase's actual `{{ .ConfirmationURL }}`. The hosted contents were compared with the reviewed files. Existing SMTP credentials and From address were preserved. Production/local allowlists include the explicit login-flow callback URL. Apply these settings selectively; do not replace hosted SMTP credentials with local defaults.

## Current user steps

### Existing account and repeated registration

An existing, confirmed account can receive an obfuscated successful signup response for privacy. Re-registering that email does not replace its existing password. A successful signup HTTP response therefore does not prove that a new account or password was created. The registration notice now explains this uniformly, without exposing whether an arbitrary address exists. The login and recovery pages carry forward only the submitted email; passwords are never copied to navigation state. Invalid credentials offer a direct recovery link instead of implying that verification is the problem.

In the reported case, the account was already verified from the earlier controlled email test. Recent Auth events showed `invalid_credentials`. After using password recovery to set their own password, the owner confirmed they could sign in. No administrator password overwrite, account recreation or email-verification bypass was used. A duplicate recovery request received a short server cooldown; it was not retried while the owner used the active link.

### Verification and recovery

1. Enter your email and password on Login. If the email is unverified, follow the separate verification step and open the newest **Verify your BUSTRA email** message. Successful confirmation opens your own account or staff dashboard automatically; no second password entry is required. In the same browser, the waiting verification tab also proceeds automatically.
2. If you forgot your password, use Forgot password and open the newest **Reset your BUSTRA password** email to set your own strong password. Never share that link or password with support.
3. If a link has expired or was already used, request a fresh message after the cooldown.
4. If Gmail places a legitimate message in Spam, choose **Not spam**. You can move it to Primary or create a sender filter to choose that category for your own mailbox. Gmail controls categories; see [Gmail category preferences](https://support.google.com/mail/answer/3094499?hl=en).

Marking a message Not spam is a mailbox-specific action, not a guarantee for other users. When a controlled custom domain becomes available, verify it in Brevo, add the provider-supplied DNS authentication records, verify the chosen sender and then update Supabase's From address. This requires the actual domain/DNS owner; no domain purchase or paid upgrade was performed.

## Verification

The automatic-entry follow-up passed the production build (including TypeScript) and **45 focused browser checks** across desktop, tablet and mobile. These cover fresh confirmation URL sessions for all three roles with and without `flow=login`, persistence after reload, completion of a waiting tab when confirmation opens in another tab, and rejection of expired/unverified or server-rejected sessions. Auth responses in these checks are isolated software fixtures; they do not represent a newly confirmed production mailbox.

The updated implementation passed TypeScript, the production build and a full run of **129 responsive browser checks**. After adding the initial-registration-email follow-through, **15 focused registration/callback checks** also passed across desktop, tablet and mobile, including that new case. The repeated-registration guidance and email-prefill follow-up passed TypeScript, a fresh production build and **24 focused browser checks** across the same three viewport sizes. Coverage includes removal of the Login confirmation form, the post-credential verification request, wrong-password rejection, cooldown/error handling, password privacy in navigation state and verified callback destinations for all three roles. Software fixtures never send real email or change production passwords. Hosted template equality, request evidence and mailbox receipt were checked separately. Private logs and recipient details are excluded from the repository.
