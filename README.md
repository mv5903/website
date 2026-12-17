# mattvandenberg.com

A scroll-driven flight through my desk, homelab, projects and work, in plain Three.js. No build step.

- `world.js`: the scene and all the text. `SECTIONS` holds the copy, `FLEET` and `SLEEPERS` hold the rack (22 cabinets).
- `logos/`: product logos, from [dashboard-icons](https://github.com/homarr-labs/dashboard-icons). They belong to their owners. (Not `icons/`: Apache reserves that path.)
- Preview: `python3 -m http.server`, then open http://localhost:8000
- Publish: commit, then `./deploy.sh`. It pushes to GitHub and updates the live site.
