# Cloud: GitHub connection and repository picker

## UI milestone
- Workspace cards are restored. Existing local workspaces and their files remain unchanged.
- The new-workspace dialog has a blank-workspace path and a GitHub repository picker. It no longer accepts pasted repository URLs.
- The picker receives a typed, account-specific connection state, GitHub login and authorized repositories. Search and selection are tested; production defaults to "unavailable" until authorization is actually configured. Import is not enabled yet. No fake repositories or GitHub credentials are persisted in browser storage.

## Next integration milestone
Register a Fathom GitHub App under the Fathom organization. Prefer a GitHub App over a broad OAuth repo scope: request read-only metadata at first, and let users authorize only repositories they choose. Add read-only content permission when real repository import is implemented.

Use the existing Neon account JWT boundary for connect, list, disconnect and import endpoints. OAuth state and PKCE verifiers must be single-use, short-lived and bound to the Fathom account. Persist GitHub user access and refresh tokens encrypted server-side per account. Never return credentials to the browser or store them in localStorage. List installations accessible to the authenticated GitHub user and repositories accessible within each installation, with pagination, rate limits and error handling. See [GitHub's installation API](https://docs.github.com/en/rest/apps/installations) and [GitHub App user token flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app).

Wire the existing typed `GitHubConnection` view state to authenticated server endpoints; after an authorized repository is selected, re-check access on the backend by repository ID rather than trusting names or URLs. Implement persisted account-scoped workspace records before enabling real import. On disconnect or account change clear the in-memory repository list; never expose one user's repositories to another. Tests should cover authorization denial, empty lists, pagination, token expiration/revocation, account isolation, and repository access changes. Cloud execution, repository cloning, and commits are separate work and are not enabled by this UI milestone.
