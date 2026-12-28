# Aurels Community operations

## Choose the installation profile

The quickstart is a loopback-only development installation. It deliberately uses the Supabase CLI's local development keys, locally captured mail, and a fixture account. Use a private Supabase instance you operate for a persistent deployment. Deploy Postgres, Auth, PostgREST and the gateway with real secrets. Serve both Aurels and the public Auth gateway over HTTPS. Keep Postgres and internal service endpoints private. [Supabase self-hosting with Docker](https://supabase.com/docs/guides/self-hosting/docker)

Build the Aurels container from a pinned source revision. Pass the public Auth URL and public browser key as Docker build arguments. Set matching runtime public values, the server-only `SUPABASE_INTERNAL_URL` if needed, and `SUPABASE_SERVICE_ROLE_KEY` from your runtime secret manager. Configure distinct high-entropy `AURELS_SECRET`, `DASHBOARD_SESSION_SECRET`, `AURELS_PERMIT_SIGNING_SECRET`, `AUDIT_SIGNING_SECRET`, `MANDATE_SIGNING_SECRET`, and `CRON_SECRET`. Keep `ALLOWED_ORIGINS` restricted to actual browser origins. The browser policy admits the configured HTTPS Auth origin. The HTTP loopback build flag is reserved for local development.

The container runs as an unprivileged user. Its healthcheck calls `/api/health`; your ingress or monitoring should also call `/api/readiness` with the cron bearer. Use `AURELS_READINESS_PROFILE=permit-runtime` for deterministic authorization without hosted inference. Expect operational warnings for unconfigured optional services. Configure first-party Auth enrollment, mail delivery, production session security and ingress request limits for user sign-in. Keep workspace creation disabled until explicitly enrolling verified addresses.

Core workspace identity, policy, permits, approvals and audit use the same application and SQL migrations. Model APIs, plugin-specific inference, external support routing, Sentry, billing, SIEM, GitHub or other tools are optional integrations with separate credentials and operating requirements. This image alone does not enforce network egress restrictions or verify data location. Service isolation and provider credential custody are installation responsibilities.

## Verify a candidate from a clean checkout

Run these checks from the candidate commit with Node.js 22 and PostgreSQL client and server tools available. Set `AURELS_TEST_POSTGRES_BIN` to the PostgreSQL binaries directory when it is outside the runner's default path.

```sh
npm ci
npm run type-check
npm run verify:supabase-migrations
node scripts/test-platform-postgres.mjs
node scripts/test-authorization-postgres.mjs
npm run build
git diff --exit-code
```

The Community release acceptance job builds the Docker image with `npm run community:up` on a fresh loopback Supabase stack. Startup requires HTTP 200 from readiness using the `permit-runtime` profile, which allows the optional support-routing warning. The Community candidate runs `npm run test:e2e:community-surface` to verify the sign-in gate, API contract and route scope. It then runs `npm run test:e2e:control-plane` with the local Auth keys and a fresh enrolled owner. The [Control Plane runbook](CONTROL_PLANE.md) lists the browser test inputs and expected behavior.

## Upgrade and back up

1. Record the Aurels commit, CLI/database image versions, applied migration set, Auth configuration, and the signing-key generations. Back up these records and secrets separately from source control. Keep database backups encrypted and access-controlled because they contain Auth and action evidence.
2. Pause dispatch and reconcile pending or claimed work. Take an online database backup with your PostgreSQL backup tooling, or shut down the loopback installation before taking a physical copy of its database volume. Use a storage-level snapshot on an operator installation where appropriate. For the quickstart, `npm run community:down` stops services and preserves storage. Back up the named volume `supabase_db_<installation.id>` and the private installation directory. Verify that the volume exists and record its source image and major version before archiving.
3. Test the backup on an isolated instance. For a physical volume restore use the same database image, major version, data directory layout and matching Auth/signing configuration. Recreate an empty destination volume and unpack the archive before starting the database. Preserve ownership and permissions during restore. For a logical backup, use your Supabase/Postgres restore procedure and preserve roles, Auth identities, application rows and migration history.
4. Apply pending migrations in version order. The local launcher uses `supabase migration up --local`; an operator installation applies the same files through a reviewed migration job pointed at the correct database. Inspect the migration plan before running it, especially when changing database or extension versions. Upgrade the database and application in the approved order. Keep the old image and the protected backup until checks pass.
5. Verify application and database readiness, independent approval, one allow and one blocked dispatch, and audit-chain verification. Record any gap between the restored database state and provider records. Resume protected dispatch only after reconciliation. A restore can resurrect an older permit row, and local database state cannot establish whether an external side effect already happened.

Avoid restoring over active data or reversing an irreversible migration. A failed application upgrade can return to the previous image only if it supports the new schema. Use a tested snapshot and an explicit recovery decision for incompatible database changes.

For a stopped loopback installation, this is the cold-volume copy and restore pattern. Fill in the source volume and a new recovery volume name. `BACKUP_DIR` must be an existing absolute path on encrypted storage. Use the database image recorded before shutdown to open the restored volume.

```sh
docker volume inspect "$SOURCE_VOLUME"
docker ps --filter "volume=$SOURCE_VOLUME"
docker run --rm --network none \
  --mount "type=volume,source=$SOURCE_VOLUME,target=/source,readonly" \
  --mount "type=bind,source=$BACKUP_DIR,target=/backup" \
  node:22.23.4-bookworm-slim@sha256:5ec23b7c622b00547753bc6ffd78085dd868a68aeb41c8e0a1418f033e13d96d \
  tar -C /source -cf /backup/pgdata.tar .
docker volume create "$RECOVERY_VOLUME"
docker run --rm --network none \
  --mount "type=volume,source=$RECOVERY_VOLUME,target=/restored" \
  --mount "type=bind,source=$BACKUP_DIR,target=/backup,readonly" \
  node:22.23.4-bookworm-slim@sha256:5ec23b7c622b00547753bc6ffd78085dd868a68aeb41c8e0a1418f033e13d96d \
  tar -C /restored -xf /backup/pgdata.tar
```

## Backup validation scope

The quickstart checks its on-disk output and database audit records. A cold database archive from a stopped local installation was restored into a separate Docker volume with the same Postgres image and no network. The restored two-event audit chain verified. The rehearsal covered database recovery. Production secrets rotation, provider reconciliation, independent audit checkpoints and durable provider execution receipts require separate validation.

## Corresponding source

When operating a modified AGPL-covered Community server, give remote users a prominent way to obtain the corresponding source of the running version. Point users to the exact revision or source archive, including any changes and the applicable build and installation scripts. Keep the offer accessible while that version is deployed.
