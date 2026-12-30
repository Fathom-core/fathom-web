# Profile and account deployment

Apply migration `010-account-profile.sql` with the migration owner before deploying.
The function owner needs SELECT on `neon_auth."user"` so authenticated requests
can reject already-deleted subjects. Grant the runtime only the additional
capabilities listed below (adjust role names to this specific deployment):

```sql
GRANT SELECT,INSERT,UPDATE,DELETE ON fathom_app.account_profiles TO fathom_runtime;
GRANT SELECT,INSERT,DELETE ON fathom_app.image_deletions TO fathom_runtime;
GRANT EXECUTE ON FUNCTION fathom_app.account_exists(uuid) TO fathom_runtime;
```

The profile image is a 256×256 re-encoded WebP capped at 128 KiB of base64/text;
no original file, remote URL, metadata, or new R2 configuration is stored.
The chosen photo previews immediately in the profile and sidebar while the server
saves it; the saved image replaces the preview only after confirmation, and failure
restores the previous photo. Large conventional JPEGs are cropped and compressed
locally before upload when supported; the server still validates and re-encodes
the uploaded bytes. PNG/WebP retain server animation validation.
Theme changes apply immediately on the device and sync automatically for signed-in
accounts. Display name uses Save account settings. Member-since is the actual Neon
Auth user creation date.

Account deletion uses the managed Neon Auth SDK's `deleteUser` endpoint and a
fresh session checked against the mounted account, after typing DELETE. Neon
Auth controls the reauthentication and email-confirmation behavior. Its live
OpenAPI advertises the endpoint, but this does not prove the self-service
deletion option is enabled. Verify managed Auth configuration and use only a
disposable test account for live destructive testing. A 404 is reported as
unavailable; email verification is reported as pending, never as deletion.

Database cascade removes identity-owned app rows. Trigger functions queue
image/document object deletion durably. A 5-minute cleanup job retries private
R2 objects after transient errors. No new R2 permissions are needed. The
existing R2 configuration already supports delete. External providers may
retain requests according to their own policies. An in-progress project chat
can block a cascade until it finishes; retry when no task is active.

Tests use isolated synthetic identities, restricted fake migration/runtime
roles, locally signed JWTs and mocked storage. No real user account is deleted.
