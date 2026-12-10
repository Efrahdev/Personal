# Personal — Financial Tracker V2

Independent V2 repository. V1 production remains exclusively at [Budget](https://efrahdev.github.io/budget/). The intended V2 site is https://efrahdev.github.io/Personal/.

- [V2 source and implementation guide](v2/README.md)
- [Copy-ready Code.gs](v2/deploy/apps-script/Code.gs) ([raw](https://raw.githubusercontent.com/Efrahdev/Personal/main/v2/deploy/apps-script/Code.gs))
- [Apps Script manifest](v2/deploy/apps-script/appsscript.json)
- [Frontend deployment guide](v2/DEPLOY-FRONTEND.md)
- [Original architecture](docs/BUDGET-V2-ARCHITECTURE.md)

Migration baseline: `Efrahdev/budget@a64ba32bc869b03e83a8de224246e932fcdae34c`. The V2 subtree, CI workflow, architecture and baseline tests are migrated; V1 application files and history are excluded. Existing V2 staging Apps Script and workbook stay in place; 19 live acceptance checks already passed. Do not rerun setup or acceptance. Live browser synchronisation is not yet verified.

Builds run on GitHub Actions, not on the user's laptop. GitHub Pages must be enabled on **this repository only** using GitHub Actions. The old V1 repository is not a deployment target.
