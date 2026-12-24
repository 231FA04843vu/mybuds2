# MyBuds2

Windows desktop companion app and download website for **OnePlus Nord Buds 2**.

- **Website:** https://mybuds2.netlify.app (app details, live UI preview, and `MyBuds2-Setup.exe` download)
- **Desktop app:** Offline native Windows app (`.NET 8` WinForms + WebView2) communicating directly over Classic Bluetooth RFCOMM

## Structure
- `desktop/` — Native Windows app (`MyBuds2.csproj`, `Program.cs`)
- `installer/MyBuds2.iss` — Inno Setup installer script (`release/MyBuds2-Setup.exe`)
- `index.html`, `app.js`, `styles.css`, `protocol.js`, `assets/` — Shared app UI & OnePlus Nord Buds 2 assets
- `netlify-deploy/` — Production website (`index.html` landing/download page, `app.html` UI preview, `downloads/MyBuds2-Setup.exe`, `downloads/version.json`)

## Build & Package (Windows)
```powershell
dotnet publish desktop\MyBuds2.csproj -c Release -o release\MyBuds2
Remove-Item release\MyBuds2\www -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path release\MyBuds2\www\assets -Force | Out-Null
Copy-Item index.html,app.js,styles.css,protocol.js release\MyBuds2\www\ -Force
Copy-Item assets\* release\MyBuds2\www\assets\ -Force
& "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" installer\MyBuds2.iss
```
