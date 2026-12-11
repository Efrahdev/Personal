# Personal — Financial Tracker V2

[Open Budget V2](https://efrahdev.github.io/Personal/).

The [V2 app](v2/) contains the finance frontend and Apps Script backend. The [deployment script](v2/deploy/apps-script/Code.gs) and its [manifest](v2/deploy/apps-script/appsscript.json) are included. The existing deployment uses synthetic data. End-to-end Vault verification is pending owner sign-in.

## Build and test

From `v2/` with Node.js 22 or later, run `npm install`, then `npm test`. Run `npm run build:site` to build the frontend and `npm run bundle:apps-script` to build the Apps Script bundle. This repository has no automatic deployment workflow.
