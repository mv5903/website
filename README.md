# mattvandenberg.com

A scroll-driven flight through my desk, homelab, projects and work, in plain Three.js. No build step.

- `world.js`: the scene and all the text. `SECTIONS` holds the copy, `FLEET` and `SLEEPERS` hold the rack, one cabinet per Proxmox guest, matched by id.
- `logos/`: product logos, from [dashboard-icons](https://github.com/homarr-labs/dashboard-icons). They belong to their owners. (Not `icons/`: Apache reserves that path.)
- `server/`: the live CPU and RAM numbers. `lab-status.py` runs on the Proxmox host as `lab-status.service` and rewrites `live/status.json` in the webroot every 5 seconds. Visitors only fetch that file, so they all see the same numbers and never reach Proxmox. `deploy.sh` does not install it: copy the script to `/usr/local/bin` and the unit to `/etc/systemd/system`, then `systemctl restart lab-status`.
- Preview: `python3 -m http.server`, then open http://localhost:8000
- Publish: commit, then `./deploy.sh`. It pushes to GitHub and updates the live site.
