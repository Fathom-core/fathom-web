# Skills

Explore → Skills provides private, account-scoped reusable instructions. A user can create a skill manually or import UTF-8 plain text or Markdown (.txt, .md, .markdown). The name is editable; its unique slash command is derived from the name (e.g. Code review → /code-review). In a normal signed-in text chat, typing / lists matching skills, with click or touch to choose (Enter or Tab on desktop); the user then enters their task and sends normally. A standalone leading command invokes one skill for that turn. Unknown commands return an error rather than silently loading unrelated information; paths such as /usr/bin do not match. Use backticks when discussing literal commands.

Skills are plain instructions, not executable plugins, and no uploaded file is executed. Individual content is limited to 12,000 characters, file import is limited to 48 KB, and each account is capped at 30 skills / 300 KB total. The server loads only the matching skill belonging to the verified caller, injects it as user-level task data (never as system instructions), and persists only the ordinary prompt and an opaque skill id/version on the generated reply. Provider responses are still saved in ordinary chat history; they may include skill-related details. A skill applies only when explicitly invoked, including regeneration if the original command still exists. Old skill-assisted pairs are not replayed unless the same version is explicitly invoked. Web tools are unavailable in skill-assisted conversations to protect private content, and private skill-assisted replies can only be read aloud locally. Skills are not applied in image generation or temporary chat.

## Deployment

Apply additive migration `migrations/009-account-skills.sql` using the database owner. The existing app runtime role needs only:

```sql
REVOKE DELETE ON fathom_app.account_skills FROM fathom_runtime;
GRANT SELECT, INSERT, UPDATE ON fathom_app.account_skills TO fathom_runtime;
```

Use the actual existing role name, if different. Do not grant privileges to PUBLIC. The application health check queries the new table. The authenticated endpoint is `GET /api/skills` and revision-checked `POST /api/skills`; it rejects unauthenticated callers. No new provider credentials or environment variables required.
