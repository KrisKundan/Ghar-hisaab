# Setting up Ghar Hisab on GitHub Pages + Firebase (free)

Time needed: about 25 minutes, once. Everything is done in a web browser on your laptop; no coding.
When you finish, you'll have your own private website address, `https://YOUR-USERNAME.github.io/ghar-hisab/`, which works on your laptop and phone from anywhere.

You need:
- a Google account (for Firebase)
- a GitHub account (free, from github.com)
- the unzipped **ghar-hisab-cloud** folder

---

## Part A — Firebase (your database and login), about 10 minutes

### 1. Create the Firebase project
1. Go to **console.firebase.google.com** and sign in with your Google account.
2. Click **Create a project**. Name it `ghar-hisab` and continue.
3. When asked about **Google Analytics**, switch it **off**. It isn't needed.
4. Click **Create project**, wait, then click **Continue**.

### 2. Register the website and copy its settings
1. On the project overview page, click the **Web** icon (`</>`). It might be under "Add app".
2. App nickname: `ghar-hisab`. Do **not** tick "Firebase Hosting". Click **Register app**.
3. Firebase shows a code box containing `const firebaseConfig = { apiKey: "...", ... };`.
4. Copy the whole `firebaseConfig = { ... }` part, from `{` to `}`, into Notepad. You'll paste it into GitHub in step 9.
   - This isn't a password. It only tells the website which Firebase project to use. Your data is protected by your login and by the rules in step 6.
5. Click **Continue to console**.

### 3. Turn on email and password sign-in
1. In the left menu, open **Build → Authentication** and click **Get started**.
2. Under **Sign-in method**, click **Email/Password**.
3. Switch on the **first** toggle only, and click **Save**.

### 4. Create your login
1. Still in Authentication, open the **Users** tab and click **Add user**.
2. Enter your email and a strong password. This is what you'll type to sign in to the app.

### 5. Allow your website address
1. In Authentication, open **Settings → Authorized domains** and click **Add domain**.
2. Enter `YOUR-GITHUB-USERNAME.github.io`, for example `nitish-kumar.github.io`, and click **Add**.

### 6. Create the database and lock it to your email
1. Open **Build → Firestore Database** and click **Create database**.
2. Location: choose **asia-south1 (Mumbai)**. This can't be changed later. Click **Next**.
3. Choose **Start in production mode**, then click **Create**.
4. When the database is ready, open the **Rules** tab.
5. Delete everything in the box. Open the file `firestore.rules` from the app folder in Notepad, copy all of it, and paste it in.
6. Find `'you@example.com'` and replace it with **your own email** from step 4, in small letters and keeping the quotes. For example:
   ```
   request.auth.token.email.lower() in ['nitish@gmail.com'];
   ```
7. Click **Publish**.

---

## Part B — GitHub (your website), about 10 minutes

### 7. Create the repository
1. Sign in at **github.com**. Click **+** (top right) → **New repository**.
2. Repository name: `ghar-hisab`. Choose **Public**, because GitHub Pages is free for public repositories. Click **Create repository**.
   - Public means anyone can see the app's **code**. Your **records** stay private in Firebase, behind your login and the rules from step 6.

### 8. Upload the app's files
GitHub accepts at most 100 files per upload and the app has about 103, so upload in **two rounds**.

1. Before you start, make hidden folders visible so the `.github` folder gets included:
   - Windows: in File Explorer, turn on **View → Show → Hidden items**.
   - Mac: in Finder, press **Cmd + Shift + .**
2. **Round 1:** On the new repository's page, click **uploading an existing file**. From the unzipped `ghar-hisab-cloud` folder, drag **only the `src` folder** onto the page. Wait for it to finish, then click **Commit changes**.
3. **Round 2:** Click **Add file → Upload files**. Select **everything else** inside `ghar-hisab-cloud`, meaning all the other files and folders including `.github`, and drag them onto the page. Click **Commit changes**.
   - GitHub will try to publish straight away and the attempt may fail at this point. That's expected; you'll run it again in step 11.
4. Check that the repository now shows `src`, `public`, `.github` and `package.json`. If `.github` is missing:
   1. Click **Add file → Create new file**.
   2. Type the name `.github/workflows/deploy.yml`.
   3. Paste the contents of that file from the app folder.
   4. Click **Commit changes**.

### 9. Add your Firebase settings as a secret
1. In the repository, open **Settings → Secrets and variables → Actions** and click **New repository secret**.
2. Name: `FIREBASE_CONFIG`
3. Secret: paste the `{ apiKey: ..., appId: ... }` block you saved in step 2.
4. Click **Add secret**.

### 10. Turn on GitHub Pages
1. In the repository, open **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.

### 11. Publish
1. Open the **Actions** tab. Click **Deploy to GitHub Pages** on the left, then **Run workflow → Run workflow**.
2. Wait about 3 minutes for a green tick. If the first run failed because Pages wasn't switched on yet, click **Re-run all jobs**.
3. Open **https://YOUR-USERNAME.github.io/ghar-hisab/** and sign in with the email and password from step 4. 🎉

---

## Part C — Your phone
1. Open the same address in Chrome (Android) or Safari (iPhone) and sign in.
2. Add it to your home screen:
   - Android: tap **⋮ → Add to Home screen** (or **Install app**).
   - iPhone: tap **Share → Add to Home Screen**.

After the first sign-in, the app opens and saves expenses even with no signal. Changes sync when you're back online, and the badge at the top shows **Offline** or **Syncing…** while that happens.

## Part D — Moving data from the laptop version (optional)
1. In the laptop version: **Settings & Backup → Download full backup**.
2. In the cloud version: **Settings & Backup → Restore from backup** → choose that file.

Large receipt photos are shrunk automatically. Any PDF over 0.9 MB is skipped, and you'll see a list of which ones.

---

## Good to know

**Free limits**
Firebase's free plan allows 1 GB of data, 50,000 reads and 20,000 writes a day, and the limits reset around 12:30–1:30 pm IST. Opening the app reads every record of the open project once. For example, 2,000 expenses and payments costs about 2,000 reads, so normal family use stays far below the limit. Firebase never pauses a project for being unused.

**Receipts**
- Photos are shrunk to about 300 KB each and stay readable. PDFs must be under 0.9 MB.
- On iPhone, if a photo is refused as HEIC, set **Settings → Camera → Formats → Most Compatible**.

**Backups**
The free plan doesn't keep backups. Use **Settings & Backup → Download full backup** every week, and keep the file on Google Drive or a pen drive.

**Adding a family member**
Add their login under Authentication → Users first, *then* add their email to the rules list (step 6) and click Publish.

**Editing on two devices at once**
Each device saves its own changes. If two people edit the *same* expense at the same moment, the last save wins.

**"Sync problem: permission denied"**
The email you signed in with isn't in the rules exactly. Check step 6 for typos, and make sure it's in small letters.

**Updating the app later**
Upload the changed files to the repository the same way. GitHub rebuilds the site automatically in about 3 minutes.
