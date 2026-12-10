"""Run the four cold app-fixture checks on the same two available CPUs."""
import ctypes
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def pin_two_cpus():
    if sys.platform == "win32":
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        process = ctypes.c_void_p(-1)  # GetCurrentProcess pseudo-handle
        allowed, system = ctypes.c_size_t(), ctypes.c_size_t()
        if not kernel.GetProcessAffinityMask(process, ctypes.byref(allowed), ctypes.byref(system)):
            raise ctypes.WinError(ctypes.get_last_error())
        cpus = [i for i in range(allowed.value.bit_length()) if allowed.value & (1 << i)]
        if len(cpus) < 2:
            raise SystemExit("The historical workload needs two available CPUs.")
        mask = sum(1 << i for i in cpus[:2])
        if not kernel.SetProcessAffinityMask(process, ctypes.c_size_t(mask)):
            raise ctypes.WinError(ctypes.get_last_error())
    elif hasattr(os, "sched_getaffinity"):
        cpus = sorted(os.sched_getaffinity(0))
        if len(cpus) < 2:
            raise SystemExit("The historical workload needs two available CPUs.")
        os.sched_setaffinity(0, cpus[:2])
    else:
        raise SystemExit("Run this replay on Windows or Linux with CPU affinity support.")


def main():
    pin_two_cpus()
    jest = Path("node_modules/jest/bin/jest.js")
    if not jest.is_file():
        raise SystemExit("Run from a Fortudo worktree with npm dependencies installed.")
    logs = Path(tempfile.mkdtemp(prefix="fortudo-cold-jest-"))
    print(f"Worker logs: {logs}", flush=True)
    workers = []
    for i in range(4):
        with (logs / f"worker-{i}.log").open("wb") as log:
            workers.append(subprocess.Popen([
                "node", str(jest), "--runInBand", "--no-cache", "--coverage",
                "--coverageReporters=none", "--coverageThreshold={}",
                f"--coverageDirectory={logs / str(i)}", "--runTestsByPath",
                "__tests__/app.test.js", "-t", "copyright footer|one named-action",
            ], stdout=log, stderr=subprocess.STDOUT))
    codes = [worker.wait() for worker in workers]
    print(f"Worker exit codes: {codes}")
    return int(any(codes))


if __name__ == "__main__":
    sys.exit(main())
