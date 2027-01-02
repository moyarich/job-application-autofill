# Workday accounts and Vaultwarden

Vaultwarden is optional and runs as one Docker service supporting multiple private user accounts.

## Create a local vault account

After [configuring TLS](local-setup.md#optional-vaultwarden-https), run:

```sh
npm run vaultwarden:register
```

Open the registration link printed in the terminal. Use an email address and a
unique master password. Press Enter when done. The script recreates only
Vaultwarden and restores the configured signup policy on Enter, Ctrl+C or
after five minutes. Keep `VAULTWARDEN_SIGNUPS_ALLOWED=false` in `.env`.
If the process is forcibly killed, run `npm run vaultwarden:start` to restore
the configured policy. Existing users can sign in at https://localhost:5176.

## Connect a personal vault

1. Sign in to Job Application Autofill using your application account.
2. In your Vaultwarden account, obtain **Settings → Security → Keys → Personal API Key** (client ID and client secret). Keep the master password private.
3. Open **Connections → Vaultwarden** in Job Application Autofill. The local server URL is `https://vaultwarden:80` (inside the Docker network); external vaults must use HTTPS.
4. Supply your client ID, client secret and Vaultwarden master password. Choose whether to **Remember for automatic unlock**.
5. Select **Connect and verify**. The API checks your vault before saving connection settings. No key or password is returned to the browser.

Each application user has their own Vaultwarden connection. One Vaultwarden Docker service hosts all accounts, while the API creates separate isolated Bitwarden CLI directories and sessions in shared memory. The application matches saved Workday logins by its account/profile ID, provider, tenant and hostname.

## Unlock modes

**Recommended for the strongest protection:** Use *Temporary unlock*. JAA keeps the active vault session in memory and clears it when you sign out or restart the API, so the vault master password is not saved by JAA. You will need to reconnect after either event.

**Automatic unlock:** Enable *Remember for automatic unlock*. Your client ID, client secret and master password are encrypted with AES-256-GCM and a user-bound authentication value in the SQLite `vault_connections` table. The host encryption key lives at `.secrets/encryption_key`, is ignored by Git, and is mounted as a Docker secret. Rebuilds retain the key. Back up the key separately; losing it makes encrypted vault connections unreadable.

**Temporary unlock:** Leave *Remember for automatic unlock* unchecked. The credentials remain in API memory only until sign-out or API restart; the database stores only your server URL and unlock preference. Reconnect with your secrets after signing out or restarting. Bitwarden sessions and caches are removed on sign-out, including with automatic unlock. Automatic mode can establish a new session when needed.

**Disconnect:** Removes only your local application's vault connection and stored encrypted credentials. It does not delete Vaultwarden accounts or employer logins.

Only enable automatic unlock on a trusted local computer. Someone with control of the API process and the installation encryption key may access connected vaults. Keep the dashboard and vault server bound to localhost.

## Workday application flow

For a Workday job, **Auto** uses only the signed-in user's vault. If a stored login exists, it signs in; otherwise it can prepare registration with a generated password. If sync fails, it pauses rather than creating a duplicate employer account. Employer verification remains interactive and must succeed before newly generated credentials are saved.

If Vaultwarden is not connected, Workday remains available for manual account creation and sign-in. Global environment employer passwords are not used for authenticated user sessions. Existing Workday logins can be entered directly in the user's Vaultwarden web vault with the exact employer hostname; the application searches items scoped by profile, provider, tenant and host.

Configure Workday fields in **Application preferences**. Set the employer hostname exactly. Cookie acceptance, optional communications, and automatic submission by requisition ID remain separate explicit preferences. Verify completed applications in Candidate Home before attempting another submission.
