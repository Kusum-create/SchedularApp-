# AI Scheduler & Task Manager (100% free version)

This version needs **no paid plan**. The AI assistant calls Google's free Gemini API straight from the browser, so Cloud Functions, the Blaze plan and OpenAI are no longer used.

## Free setup (5 steps)
1. Create a Firebase project (free Spark plan). Add a Web App and paste its config into `firebase-config.js` AND `firebase-messaging-sw.js`.
2. Authentication > Sign-in method: enable Email/Password. Add `localhost` under Authentication > Settings > Authorized domains.
3. Create a Firestore database, then deploy rules: `firebase deploy --only firestore:rules`.
4. Get a free API key at https://aistudio.google.com (Get API key).
5. Run the app: `python -m http.server 5500`, open http://localhost:5500, sign in, go to **Settings**, paste the key, click **Save AI settings**. Now use the AI assistant tab.

## Notes
- The key is saved only in your browser's localStorage. Anyone with access to your browser/computer can read it, so use this for personal use and do not share the page with others.
- If you see "model not found", open Settings and change the model name to a current one listed in Google AI Studio.
- Free tier has rate/daily limits; a 429 message means wait and retry.
- Background push notifications need Cloud Functions (paid) and are not available in this free version. In-tab reminders still work while the app is open.
- Hosting on the free Spark plan works: `firebase deploy --only hosting`.

---
(Original README below, now only relevant if you later want the paid server-side version.)

# AI Scheduler & Task Manager

A no-build HTML/CSS/JavaScript app using React CDN for dynamic lists and Firebase modular SDK.

## Requirements
- Node.js 20+
- Firebase CLI: `npm install -g firebase-tools`
- A Firebase project with Authentication, Firestore, Cloud Messaging and Hosting enabled
- For scheduled Cloud Functions and server-side AI: Firebase Blaze plan

## 1. Configure Firebase
1. Create a Firebase project at https://console.firebase.google.com/.
2. Add a Web App and copy its Firebase config into `firebase-config.js`.
3. Enable Authentication > Sign-in method > Email/Password. Enable Google if desired.
4. Create Firestore Database.
5. In Project settings > Cloud Messaging, generate a Web Push certificate (VAPID key).
6. Paste the public VAPID key into `firebase-config.js`.
7. Copy the same Firebase config values into `firebase-messaging-sw.js`.

## 2. Run locally
Service workers and Firebase Authentication generally require localhost or HTTPS. Do not open `index.html` directly using `file://`.

From the project root, run one of:
- VS Code: install the Live Server extension, right-click `index.html`, choose "Open with Live Server".
- Python: `python -m http.server 5500`, then open http://localhost:5500.
- Node: `npx serve .`

Add `http://localhost:5500` (or your Live Server port) to Firebase Console > Authentication > Settings > Authorized domains.

## 3. Deploy Firestore rules and Hosting
```bash
firebase login
firebase use --add
firebase deploy --only firestore:rules
firebase deploy --only hosting
```

## 4. Deploy Cloud Functions
Cloud Functions scheduled jobs and secrets require the Blaze plan and billing account.
```bash
cd functions
npm install
cd ..
firebase functions:secrets:set OPENAI_API_KEY
# Paste your OpenAI API key when prompted.
firebase deploy --only functions
```
The deployed callable function is named `suggestSchedule`; the scheduled function `processTaskReminders` runs every minute.

## 5. Notifications
1. Serve the site over localhost or HTTPS.
2. Sign in and open Settings.
3. Click Enable notifications and allow permission.
4. Ensure the VAPID public key is configured.
5. Deploy the hosting site and functions for background push notifications.

The app also has a lightweight in-tab reminder timer. Browser timers are throttled when tabs are inactive and do not work after the browser is closed. FCM push delivery depends on browser support, permission, service-worker registration, and network availability.

## Important notes
- The app marks tasks missed after their scheduled end time, not immediately at the start time.
- Daily logs are recalculated when a task is changed, when the app opens, and by the scheduled function when it marks tasks missed.
- The daily streak uses 80% completion as its threshold.
- The AI assistant sends the prompt and a limited summary of existing task titles/times to your callable Cloud Function. The OpenAI key stays server-side.
- AI suggestions are not saved until you accept them.
- Recurring task selection is stored as metadata in this starter implementation; automatic generation of future recurring instances is not yet implemented.
- The optional five-minute reminder is implemented for the open tab. The scheduled FCM function currently sends the start-time push. A separate scheduled early-push workflow can be added if you want server-side five-minute pushes.
- For production, add App Check, stricter field validation, rate limiting for the AI callable, and a privacy policy.

## 6. AI suggestions troubleshooting (important)
Firebase's `apiKey` in `firebase-config.js` is **not** the OpenAI API key. AI suggestions use a separate OpenAI API key stored only on the server as a Firebase Functions secret.

From the project root, run:

```bash
firebase login
firebase use --add
firebase functions:secrets:set OPENAI_API_KEY
```

Paste an API key created in your OpenAI Platform account when prompted. Do not put this key in `app.js`, `index.html`, or `firebase-config.js`. Then deploy the function:

```bash
firebase deploy --only functions
```

The browser calls `suggestSchedule` in the `us-central1` region. The Firebase project must have the Cloud Functions billing plan enabled, and the OpenAI API project must have available API billing/usage. A ChatGPT subscription is separate from OpenAI API billing.

If suggestions still fail, open the browser developer console (F12 → Console) and the Firebase Console → Functions → Logs. The updated app displays more specific messages for a missing function, rejected OpenAI key, quota/rate limit, or model access problem.

## 7. Login and sign-up settings
In Firebase Console → Authentication → Sign-in method, enable **Email/Password**. Enable **Google** too if you want the Google sign-in button. Under Authentication → Settings → Authorized domains, add `localhost` and `127.0.0.1` for local testing, plus your deployed Hosting domain. Sign-up requires a password of at least six characters and matching confirmation. The login form includes a password reset action.
