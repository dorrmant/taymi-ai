# Building TAYMI AI for Android & iOS

Your Cloudflare Workers backend (`https://ibn-taymiyya-api.sujalffss4.workers.dev`) already exposes a mobile-ready JSON & SSE API (`/api/books`, `/api/search`, `/api/ask`, `/api/translate`, `/api/passage/:id`) with CORS enabled.

## Option 1B: Unsigned iOS `.ipa` for KSign / Sideloading (No Mac or Paid Apple Dev Needed)
The `web/ios/` Xcode project (with your `neofetch` `1024×1024` app icon) and `.github/workflows/build-ios-ipa.yml` are already configured.

1. Push this repository to GitHub (`github.com/dorrmant/taymi-ai` — `.gitignore` automatically excludes `.dev.vars`, `data/`, and `corpus/`).
2. Open your repo on GitHub → **Actions** tab → **Build Unsigned iOS IPA (KSign Ready)** → **Run workflow** (or wait for the automatic push run).
3. Download the **`TAYMI-AI-unsigned-ipa`** artifact (unzip to get `TAYMI-AI-unsigned.ipa`).
4. Sign `TAYMI-AI-unsigned.ipa` with your `.p12` + `.mobileprovision` certificate inside **KSign** and install on your iPhone!

## Option 1: Fastest Android & iOS App via Capacitor (Reuses `web/out/`)
`web/capacitor.config.json` is already pre-configured (`appId: "ai.taymi.app"`, `webDir: "out"`).

```bash
cd web

# 1. Build the static bundle pointing to your live cloud Worker
NEXT_PUBLIC_API_URL="https://ibn-taymiyya-api.sujalffss4.workers.dev" npm run build

# 2. Install Capacitor (one-time)
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios

# 3. Generate native Android & iOS projects
npx cap add android
npx cap add ios
npx cap sync

# 4. Open in Android Studio (build APK / AAB) or Xcode (on macOS for iOS App Store)
npx cap open android
npx cap open ios
```

> **Note for iOS:** Building and submitting an iOS `.ipa` to the Apple App Store requires Xcode on macOS (or a cloud CI service like Codemagic / EAS Build) plus an Apple Developer account. Until then, Safari's **Share → Add to Home Screen** on `https://taymi-ai.pages.dev` gives you an instant standalone iPhone app for \$0.

## Option 2: Fully Native UI via Expo (React Native)
If you later want native navigation/offline SQLite volume caching in React Native:
1. Create an Expo app (`npx create-expo-app@latest mobile`).
2. Call the exact same endpoints on `https://ibn-taymiyya-api.sujalffss4.workers.dev`:
   - `GET /api/books`
   - `GET /api/search?q=...&limit=10&offset=0` (paginated)
   - `POST /api/ask` (`{ query, book_id, depth: "fast" | "deep" }`)
   - `POST /api/translate` (`{ id }`)
   - `GET /api/passage/:id`
