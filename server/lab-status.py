#!/usr/bin/python3 -I
"""Write live/status.json every 5 seconds for mattvandenberg.com.

Runs on the Proxmox host. It reads kernel counters and the stats pvestatd has
already collected, never the API, and visitors only ever see the static file.
Guests appear by id only; the site decides which ids it knows.
"""
import json, os, sys, time

OUT = sys.argv[1]
EVERY = 5
LXC, VM = "/sys/fs/cgroup/lxc/{}", "/sys/fs/cgroup/qemu.slice/{}.scope"


def read(path):
    with open(path) as f:
        return f.read()


def guests():
    """{id: (running, cores, max_bytes, mem_bytes)} from pmxcfs."""
    out = {}
    for line in read("/etc/pve/.rrd").replace("\0", "").splitlines():
        if line.startswith("pve2.3-vm/"):
            f = line.split("/", 1)[1].split(":")
            mem = int(f[9]) if f[9].isdigit() else 0
            out[f[0]] = (f[3] == "running", int(f[6]), int(f[8]), mem)
    return out


def cgroup(gid):
    for pattern in (LXC, VM):
        if os.path.isdir(pattern.format(gid)):
            return pattern.format(gid)


def host_ticks():
    t = [int(x) for x in read("/proc/stat").split("\n", 1)[0].split()[1:9]]
    return sum(t), t[3] + t[4]          # total, idle + iowait


def meminfo():
    m = {k: int(v.split()[0]) for k, v in
         (l.split(":") for l in read("/proc/meminfo").splitlines() if ":" in l)}
    total = -(-m["MemTotal"] // 4194304) * 4    # installed size; the kernel keeps some for itself
    return (m["MemTotal"] - m["MemAvailable"]) / 1048576, total


def snapshot(prev, prev_t, prev_host):
    now, cpu, g = time.monotonic(), {}, {}
    for gid, (up, cores, cap, mem) in guests().items():
        if not up:
            g[gid] = [0]
            continue
        pct, cg = 0.0, cgroup(gid)
        try:
            cpu[gid] = int(read(cg + "/cpu.stat").split()[1])
            if gid in prev and cpu[gid] >= prev[gid]:
                pct = (cpu[gid] - prev[gid]) / ((now - prev_t) * 1e4 * cores)
            if cg.startswith("/sys/fs/cgroup/lxc"):   # fresher than pvestatd
                cached = next(int(l.split()[1]) for l in
                              read(cg + "/memory.stat").splitlines() if l.startswith("file "))
                mem = int(read(cg + "/memory.current")) - cached
        except (OSError, TypeError, StopIteration):
            pass                                      # guest is starting or stopping
        g[gid] = [1, round(min(pct, 100), 1), round(mem / 1048576), round(cap / 1048576)]
    host = host_ticks()
    busy = 100 * (1 - (host[1] - prev_host[1]) / max(1, host[0] - prev_host[0]))
    used, total = meminfo()
    data = {"t": int(time.time()),
            "host": {"cpu": round(busy, 1), "mem": round(used, 1), "max": total,
                     "up": sum(v[0] for v in g.values())},
            "g": g}
    return data, cpu, now, host


def main():
    _, cpu, t, host = snapshot({}, time.monotonic(), (0, 0))
    while True:
        time.sleep(EVERY - time.time() % EVERY)
        try:
            data, cpu, t, host = snapshot(cpu, t, host)
            with open(OUT + ".tmp", "w") as f:
                json.dump(data, f, separators=(",", ":"))
            os.chmod(OUT + ".tmp", 0o644)
            os.replace(OUT + ".tmp", OUT)
        except (OSError, ValueError, IndexError) as e:
            print("skipped a tick:", e, flush=True)


main()
