"""Unpacks the LingoTrack transfer bundle.

Put part-01.txt, part-02.txt ... and this file in one folder, then run, from that folder:

    python unpack.py "C:\path\to\the\project\root"

The project root is the folder that contains backend/ and frontend/. Existing files with the same name are overwritten with the newer version.
Nothing is deleted, and nothing outside the project root is written. Every file is checked against its SHA-256 afterwards.
"""
import base64, glob, hashlib, io, os, sys, tarfile

if len(sys.argv) != 2:
    sys.exit(__doc__)
root = os.path.abspath(sys.argv[1])
here = os.path.dirname(os.path.abspath(__file__))
parts = sorted(glob.glob(os.path.join(here, "part-*.txt")))
if not parts:
    sys.exit("No part-*.txt files next to unpack.py")

body, total = [], None
for i, path in enumerate(parts, 1):
    head, _, text = open(path, encoding="ascii").read().partition("\n")
    tag, nums, digest = head.split()
    n, of = (int(x) for x in nums.split("/"))
    if n != i:
        sys.exit(f"Part {i} is missing or out of order (found {path})")
    total = of
    text = text.strip("\n")
    if hashlib.sha256(text.encode()).hexdigest()[:16] != digest:
        sys.exit(f"{os.path.basename(path)} was changed while copying (checksum mismatch). Copy it again.")
    body.append(text)
if total != len(parts):
    sys.exit(f"Expected {total} parts, found {len(parts)}")

data = base64.b64decode("".join(body).replace("\n", ""))
written = bad = 0
with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
    manifest = tar.extractfile("MANIFEST.sha256").read().decode().splitlines()
    for member in tar.getmembers():
        if member.name == "MANIFEST.sha256":
            continue
        target = os.path.abspath(os.path.join(root, member.name))
        if not target.startswith(root + os.sep):
            sys.exit("Refusing to write outside the project folder: " + member.name)
        content = tar.extractfile(member).read()
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, "wb") as f:
            f.write(content)
        written += 1
for line in manifest:
    digest, name = line.split("  ", 1)
    with open(os.path.join(root, name), "rb") as f:
        if hashlib.sha256(f.read()).hexdigest() != digest:
            bad += 1
            print("CHECKSUM MISMATCH:", name)
print(f"Wrote {written} files into {root}. Checksum problems: {bad}")
sys.exit(1 if bad else 0)
