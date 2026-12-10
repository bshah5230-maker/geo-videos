"""17 — Openverse: search and download free (Creative Commons) images or music.

Usage:
  python tools/openverse.py audio "calm ambient" out/music.mp3
  python tools/openverse.py image "desert dunes" out/dunes.jpg
Writes a .credit.txt file next to the download (paste it in the video description).
"""
import json, sys, requests

API = "https://api.openverse.org/v1"
HEADERS = {"User-Agent": "geo-videos-toolkit/1.0"}

def search(kind, query):
    params = {"q": query, "license_type": "commercial", "page_size": 20}
    if kind == "audio":
        params["extension"] = "mp3"
    r = requests.get(f"{API}/{'audio' if kind == 'audio' else 'images'}/", params=params, headers=HEADERS, timeout=30)
    r.raise_for_status()
    return r.json()["results"]

def main():
    kind, query, out = sys.argv[1], sys.argv[2], sys.argv[3]
    results = search(kind, query)
    if not results:
        sys.exit(f"No {kind} results for '{query}'")
    pick = max(results, key=lambda x: x.get("duration") or 0) if kind == "audio" else results[0]
    data = requests.get(pick["url"], headers=HEADERS, timeout=120).content
    open(out, "wb").write(data)
    credit = f'"{pick.get("title")}" by {pick.get("creator")} — {pick.get("license","").upper()} {pick.get("license_version","")} — {pick.get("foreign_landing_url")}'
    open(out + ".credit.txt", "w").write(credit + "\n")
    print(json.dumps({"saved": out, "credit": credit}))

if __name__ == "__main__":
    main()
