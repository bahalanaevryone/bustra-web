# Setup and safe terminal migration

## Existing project

1. Review the schema, relationships, existing records and migration diff. Keep a protected backup outside the public repository. A pre-change data/schema backup was captured locally under `.artifacts/`; it contains private legacy data and must not be published.
2. Apply prior migrations in chronological order, then `20261203102609_terminal_arrival_system.sql`. The migration is transactional. Do not seed fake terminals, trips or arrivals into production.
3. Deploy the revised Edge Function and frontend together. The previous pickup client is incompatible with the retired APIs.

```powershell
supabase.cmd db push --linked --dry-run
supabase.cmd db push --linked --yes
supabase.cmd functions deploy predict-eta --project-ref gfpremoiypartyvchwzm --use-api --no-verify-jwt
```

The migration preserves original rows and their IDs. It moves requests and old target-specific samples into `private`, copies the legacy route-stop JSON into a private archive before removing that obsolete public column, and removes old mutation/lookup functions after reviewing their dependencies. Existing Auth records and credentials are untouched. Finished history remains available to staff.

## Register real terminal information

Admin → Terminal Management → Add terminal: enter its real name/address, choose a geocoder result or click the Leaflet map, adjust the marker, confirm the actual location and save. Failed address search does not prevent manual map selection.

Admin → Bus Management: edit each flagged legacy bus and choose its actual registered Home Terminal. Do not choose a random terminal merely to remove a warning. Under Terminal Management, expand the legacy review section to map actual old route endpoints and review the road geometry. A provider-generated driving suggestion is not proof of the roads an operator uses.

Admins can use Create Schedule. Employee → Bus Schedules: review unfinished legacy schedules or create new ones from registered bus/terminal dropdowns. Enter departure date/time and scheduled arrival in Philippine time. Driver assignment may remain empty until start. The creating Admin can edit/cancel its own unstarted records. Creating or assigned Employees retain their existing permissions; assigned Employees operate the trips. Completed/cancelled records are retained, without invented historical arrival times.

## Environment

Frontend public configuration in `.env.local` or GitHub repository variables:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY` (public key only)
- `VITE_ROUTING_URL` (configured road provider, e.g. the existing OSRM-compatible endpoint)
- `VITE_GEOCODING_URL` (configured interactive geocoder; manual map remains usable if unavailable)
- GitHub Pages build uses `VITE_BASE_PATH=/bustra-web/`.

The Edge Function needs server-side `ETA_ROUTING_URL`. Supabase supplies its own server API environment. Keep the service-role key server-side. Public prediction calls do not require login; staff actions are explicitly authenticated and authorized inside the handler.

For a new project, apply all versioned migrations and use the existing bootstrap-Admin script only after reviewing the intended existing account. Do not rerun bootstrap scripts to reset credentials or grant ordinary users Admin access. Registration has no role selector.

If an upgrade fails, the transaction rolls back. If a later rollback is necessary, preserve any new terminal data and review the protected backup with the project owner; do not blindly delete the upgraded tables or overwrite current Auth data.
