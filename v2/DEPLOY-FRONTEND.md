# Budget V2 — publish and connect the browser application

The Apps Script backend is already deployed and its health endpoint has returned:

```json
{"ok":true,"service":"budget-v2-staging","status":"available"}
```

The live synthetic Google Sheets acceptance suite also passed 19/19 tests.

This guide publishes the browser application using GitHub Actions and GitHub Pages. No local installation, download, terminal, Node.js or Python is required.

## 1. Enable GitHub Pages once

1. Open [Budget repository → Settings → Pages](https://github.com/Efrahdev/budget/settings/pages).
2. Find **Build and deployment**.
3. Under **Source**, select **GitHub Actions**.
4. Save if GitHub presents a Save button.

This is a one-time repository setting. The workflow builds the browser app from `v2/site` and `v2/src/browser`, verifies it, then publishes the generated static files.

## 2. Wait for the automated deployment

The frontend deployment is part of the existing V2 CI workflow.

1. Open [Budget V2 GitHub Actions](https://github.com/Efrahdev/budget/actions/workflows/budget-v2-ci.yml).
2. Open the newest run for branch `architecture/v2`.
3. Wait for both jobs to finish successfully:
   - `financial`
   - `deploy-site`
4. Open the `deploy-site` job and click the published `github-pages` environment URL.

The expected site address is:

https://efrahdev.github.io/budget/

Do not use the link until the `deploy-site` job reports success. If the job fails because Pages is not enabled, complete Step 1 and rerun the failed workflow.

## 3. Connect the browser app to the Apps Script backend

1. Open the published Budget V2 site.
2. On the connection screen, find **Staging Apps Script web-app URL**.
3. Paste the Apps Script deployment URL ending in `/exec` — the same URL you opened to see the health response.
4. Click **Connect staging service**.
5. Enter the owner email address configured when `setupBudgetV2Staging` was run.
6. Click **Email me a sign-in code**.
7. Open that email, copy the 64-character code, return to Budget V2 and paste it.
8. Click **Verify and open tracker**.

The app stores the endpoint as a browser preference and the session in session storage. The financial replica and pending offline operations use IndexedDB in this browser.

## 4. Verify the real browser-to-Sheets connection

After sign-in, confirm that the application opens and displays the staging data. The data is synthetic; it is not your V1 household data.

Check the following:

- The connection reaches the deployed staging backend.
- The app loads the server snapshot and displays the synthetic account catalogue.
- The Overview, Transactions, Cards, Wealth and Setup views render.
- The Setup view reports a successful synchronised state.
- Refreshing the browser restores the local replica and synchronises it with the server.

The app uses a simple text/plain POST body and follows the Apps Script ContentService redirect. This is intentional for browser-to-Apps-Script transport.

Do not add real household transactions or import V1 data. The next validation step is a controlled synthetic browser write and confirmation that it appears in the staging Google Sheet and survives a reload.

## 5. What this completes

- Apps Script backend: deployed and health-checked.
- Live Google Sheets acceptance: 19/19 passed.
- Browser application: built and automatically published by GitHub Actions.
- Browser-to-Apps-Script-to-Sheets vertical slice: still requires live verification from the browser.
- V1 migration, parity and cutover: not started; V1 remains unchanged.

For future frontend changes, push to `architecture/v2`. The same workflow rebuilds, verifies and republishes the browser application automatically.
