"""Read JSON from ledger-116.sql on stdin. Compare the audit base and current tree."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

root = Path("supabase/migrations")
base = {Path(p).name for p in subprocess.check_output(
    ["git", "ls-tree", "-r", "--name-only", "1b1bee5b", str(root)], text=True
).splitlines() if p.endswith(".sql")}
files = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in root.glob("*.sql")}
rows = json.load(sys.stdin)
logged = {row["version"]: row["checksum"] for row in rows}
assert len(rows) == len(logged), "duplicate filenames"
print("base", len(base), "local", len(files), "registered", len(logged))
print("matching checksums", sum(files.get(k) == v for k,v in logged.items() if k in files))
print("unknown", len(logged.keys()-files.keys()))
print("changed", sorted(k for k in files.keys() & logged.keys() if files[k] != logged[k]))
print("missing from base ledger", sorted(base - logged.keys()))
print("unregistered additions since base", len(files.keys() - base - logged.keys()))
