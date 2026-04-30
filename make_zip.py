import zipfile, os

src = os.path.join(os.path.dirname(__file__), "chrome-extension")
dst = os.path.join(os.path.dirname(__file__), "fitza-extension.zip")

files = [
    "manifest.json",
    "content.js",
    "popup.html",
    "popup.js",
    "icons/icon16.png",
    "icons/icon48.png",
    "icons/icon128.png",
]

with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
    for f in files:
        full = os.path.join(src, f)
        z.write(full, f)
        print("Added:", f)

print("\nCreated:", dst)
print("manifest.json is at root of zip - ready to upload to Chrome Web Store")
