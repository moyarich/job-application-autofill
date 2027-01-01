# Workday accounts

Start the local server with `npm run vaultwarden:start`. Use a dedicated [Vaultwarden account](http://localhost:8222) for job applications. New vault registrations are disabled by default. All local profiles share this connection. The app matches logins by profile, provider, tenant and host.

## Automatic unlock with Docker secrets

1. Obtain the dedicated account's personal API key in Vaultwarden. Create a private directory outside the checkout, accessible only to your user. Store the client ID, client secret and vault master password in three separate files named `bw_client_id`, `bw_client_secret` and `bw_password`. Each file contains just the value. Restrict permissions to the owner.
2. Add these settings to your local `.env`, replacing the example path. Leave `BW_SESSION` unset.

   ```dotenv
   MOYA_COMPOSE_OVERRIDE=docker-compose.vault.yml
   MOYA_VAULT_SECRETS_DIR=/absolute/path/to/private/directory
   ```

3. Run `npm run dev -- --build`. For direct Compose use, include `-f docker-compose.yml -f docker-compose.vault.yml`. The override enables the credential store and mounts secrets only in the API container. For a remote server, set `MOYA_VAULT_SERVER` to its trusted HTTPS URL.
4. Open **Connections → Vaultwarden → Check connection**. Automatic mode signs in on API startup and unlocks the vault. The CLI cache is isolated in container shared memory. If an established session fails, the API tries a fresh login once before reporting an error. A failed sync never triggers registration.

Anyone with access to the API container can potentially read the mounted secrets and access this dedicated vault. Only enable unattended unlock on a trusted machine. To disable it, remove the override and recreate the API container. Keep the secret files outside the repository and Docker build context.

## Manual unlock

Without the override, set `EMPLOYER_CREDENTIAL_STORE=bitwarden` in `.env`, leave `BW_SESSION` unset and run `npm run dev -- --build`. Run `npm run vaultwarden:unlock` or open `docker/Unlock-Vault.command` on macOS. Repeat after recreating the container.

## Choosing an account action

For Workday with Vaultwarden enabled, **Auto** signs in when a saved login exists. Otherwise it starts registration using the profile email and a generated password. **Log in** skips registration even if a password is missing. **Sign up** also checks for a saved login to prevent duplicate registration. Without the vault, Auto keeps the existing sign-up default.

Complete verification in the employer browser and keep the session open until the signed-in application step. Use **Resume autofill** to retry a failed save. Review answers before submitting.

The CLI connects to the Compose service over the private Docker network using HTTP. Use this setup only on a trusted local machine. Closing the browser before successful verification and saving can lose the generated password and require an employer password reset.

## Workday preferences and existing accounts

In **Application preferences**, create a Workday preference and select it for the saved job. Set the exact employer hostname. Cookie acceptance and the Accenture communications checkbox are separate opt-ins. Enter the referral source exactly as it appears in Workday. Contact information comes from the contact linked to the assigned résumé.

For automatic submission, enter the matching Workday requisition ID in **Automatically apply and submit for this requisition only**. Starting or resuming that job may submit it when the Review step is reached. Leave the field empty for manual submission. The runner pauses for missing answers, verification, or an unrecognized step. After a submission attempt, check Candidate Home before retrying. The runner writes a duplicate-submission marker next to the SQLite database.

To import an existing login, use `npm run vaultwarden:save-workday -- PROFILE_ID JOB_ID` in an interactive terminal. The command uses the email linked to the job’s assigned résumé and prompts for the Workday password with input hidden. Never put the vault master password in `.env`. For an HTTPS Compose override, set `MOYA_COMPOSE_OVERRIDE` to its path for the dev launcher and configure `MOYA_VAULT_SERVER` and `NODE_EXTRA_CA_CERTS` inside the API service.

## Using environment credentials without Vaultwarden

Set `WORKDAY_USERNAME` and `WORKDAY_PASSWORD` in the ignored root `.env` file.
`WORKDAY_USER_EMAIL` is accepted as a username alias. The legacy
`RESUME_SITE_EMAIL` and `RESUME_SITE_PASSWORD` aliases remain supported.
The employer host comes from the saved job URL; no separate host variable is needed.

Choose **Sign up** or **Log in** on the application card. The automation
uses the configured credentials on that job's Workday employer website, fills
account fields, and continues signup/login. Verification and unrelated consent
remain in the employer browser. Credentials are not stored in resume data or
returned to the dashboard.

Recreate the API after editing credentials, using both Compose files for local
development: `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --force-recreate api`.
The browser viewer uses its separate `WEB_VNC_PASSWORD`.
