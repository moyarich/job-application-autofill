# Job Application Autofill

Track applications, tailor résumés and fill job forms in a local browser. Supports Greenhouse, Lever, Ashby, Workday and SmartRecruiters.

## Quick start

Install Node.js 22.13+, Python 3.12–3.14 and Docker with Compose v2. Start Docker, then run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the [dashboard](http://localhost:5173) and create an account. Import a résumé, add a job URL, select the résumé and click **Apply**. Review the filled form on the employer’s website.

Press Ctrl+C to stop. Docker stores résumés and applications in `./sqlite-data/`. Keep this folder private and back it up. Each account has one profile. [Schema 22 starts with a new database](docs/local-setup.md#accounts-and-storage).

## Guides

- [Résumés and applications](docs/applications.md)
- [Workday sign-in and Vaultwarden](docs/workday.md)
- [Airtable sync](docs/airtable.md)
- [Local setup, accounts and backups](docs/local-setup.md)
- [Development and tests](docs/development.md)
