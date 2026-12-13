"""Read public release and registry artifacts without installing or executing them."""
import base64
import hashlib
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor


def get(url):
    with urllib.request.urlopen(url, timeout=30) as response:
        return response.read()


def audit(release):
    version = release["tag_name"].removeprefix("v")
    assets = {}
    for item in release["assets"]:
        content = get(item["browser_download_url"])
        digest = hashlib.sha256(content).hexdigest()
        if item.get("digest") and item["digest"] != "sha256:" + digest:
            raise ValueError(item["name"])
        assets[item["name"]] = content
    row = {"tag": release["tag_name"], "assets": len(assets)}
    tarball = next((key for key in assets if key.endswith(".tgz")), None)
    if tarball:
        row["sha256"] = hashlib.sha256(assets[tarball]).hexdigest()
        row["checksumMatches"] = assets[tarball + ".sha256"].decode().split()[0] == row["sha256"]
        sbom = next(key for key in assets if key.endswith(".cdx.json"))
        row["sbomVersion"] = json.loads(assets[sbom])["metadata"]["component"]["version"]
    row["onScopedNpm"] = version in npm["versions"]
    if row["onScopedNpm"]:
        dist = npm["versions"][version]["dist"]
        data = get(dist["tarball"])
        alg, value = dist["integrity"].split("-", 1)
        row["npmIntegrityMatches"] = hashlib.new(alg, data).digest() == base64.b64decode(value)
        row["npmSha256"] = hashlib.sha256(data).hexdigest()
        if tarball:
            row["sameArchive"] = assets[tarball] == data
    return row


if __name__ == "__main__":
    root = "https://api.github.com/repos/cesaremcasa/tokenpilot/releases"
    npm = json.loads(get("https://registry.npmjs.org/@cesaremcasa%2ftokenpilot"))
    releases = json.loads(get(root + "?per_page=100"))
    with ThreadPoolExecutor(max_workers=4) as pool:
        result = {"githubLatest": json.loads(get(root + "/latest"))["tag_name"],
                  "npmLatest": npm["dist-tags"]["latest"],
                  "releases": list(pool.map(audit, releases))}
    print(json.dumps(result, indent=2))
