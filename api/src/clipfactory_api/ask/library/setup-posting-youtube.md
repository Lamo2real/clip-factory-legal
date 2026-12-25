## YouTube

About 20 minutes · Free · Steps checked on 19 Nov 2026.

| # | Step | Part |
|---|---|---|
| 1 | Have a YouTube channel | Get ready |
| 2 | Use a computer | Get ready |
| 3 | Open Google Cloud | Make your YouTube key |
| 4 | Make a project | Make your YouTube key |
| 5 | Turn on YouTube Data API v3 | Make your YouTube key |
| 6 | Turn on YouTube Analytics API | Make your YouTube key |
| 7 | Start Google Auth Platform | Make your YouTube key |
| 8 | Fill in Branding | Make your YouTube key |
| 9 | Add the 3 permissions | Make your YouTube key |
| 10 | Publish the app | Make your YouTube key |
| 11 | Make the key | Make your YouTube key |
| 12 | Paste the key here | Make your YouTube key |
| 13 | Connect YouTube | Connect |
| 14 | Pick who can see your clips | Go public |
| 15 | Post at least every 6 months (only if you need it) | Go public |
| 16 | Only if you post over 100 a day (only if you need it) | Go public |

### Part 1: Get ready

#### 1. Have a YouTube channel
- Press **Open YouTube**. See your channel name? Press **I did this**.
- No channel? Click your picture, then **Create a channel**.
- Shorts are tall videos up to 3 minutes. With music, keep them under 1 minute or they get blocked.

#### 2. Use a computer
- The developer websites work best on a computer. Use the same browser for every step.
- Sign in to Google with the account that owns the channel.

### Part 2: Make your YouTube key

#### 3. Open Google Cloud
- Press **Open Google Cloud** (console.cloud.google.com).
- First time? Pick your country, tick the box, press **Agree and continue**.
- You do not need a card. Skip any free-trial offer.

#### 4. Make a project
- Open the new project page. Paste the App name into **Project name**. Location: **No organization**.
- Press **Create**. Wait until the bell says it is done.
- Pick **Clip Factory** at the top.

#### 5. Turn on YouTube Data API v3
- Press **Open** (…/apis/library/youtube.googleapis.com). Press **Enable**.
- If you see **Manage**, it is already on. Press **I did this**.

#### 6. Turn on YouTube Analytics API
- Press **Open** (…/apis/library/youtubeanalytics.googleapis.com). Press **Enable**.
- If you see **Manage**, it is already on.

#### 7. Start Google Auth Platform
- Press **Get started**. Paste the app name, pick your email, press **Next**.
- Audience: **External**, **Next**. Contact email: paste it, **Next**.
- Tick the User Data Policy box. **Continue**, then **Create**. You should see an overview page.

#### 8. Fill in Branding
- Paste each link into the **App domain** box with the same name.
- Under **Authorized domains**, press **Add domain** and paste Domain 1. Do it again for Domain 2.
- Developer contact: your email. Leave the logo empty. Press **Save**.
- An error about a domain? Check you pasted only the domain. Still refused? Stop and ask for help.

#### 9. Add the 3 permissions
- Press **Open** (…/auth/scopes). Press **Add or remove scopes**.
- Scroll down to **Manually add scopes**. Copy the 3 permissions and paste them, one per line.
- Press **Add to table**, then **Update**, then **Save**.
- "Your sensitive scopes" is normal. Do not worry.

#### 10. Publish the app
- Do NOT press **Prepare for verification**.
- Press **Publish app**, then **Confirm**.
- You should see **In production**. In **Testing**, YouTube stops after 7 days.

#### 11. Make the key
- Keep the last window open. The secret shows only once.
- **Create client**, type **Web application**, name: the App name.
- **Authorized redirect URIs** › **Add URI**: paste the return address. **Create**.
- Press **Download JSON**, or copy BOTH values.

#### 12. Paste the key here
- Paste the **Client ID** and the **Client secret** in the two boxes.
- Or drop the key file Google gave you here: both boxes fill in. (Or press **Use the key file from Google**.)
- Press **Save keys**. This step ticks itself.
- Lost the secret? Open the client, press **Add secret**, use the new one. Then **Disable** the old one.

### Part 3: Connect

#### 13. Connect YouTube
- Press **Connect YouTube**. Pick your account, then your channel.
- "Google hasn't verified this app"? **Advanced**, then **Go to … (unsafe)**. It is your own app, so it is safe.
- Tick every box (or **Select all**). Press **Continue**.
- You see **Connected as** your channel.
- `redirect_uri_mismatch`? Wait 5 minutes and try again. Still wrong? Do step 11 again with **Copy**.

### Part 4: Go public

#### 14. Pick who can see your clips
- Pick one inside the card: **Everyone**, **Only people with the link** or **Only me**.
- It starts on **Everyone**. YouTube asks every app to let you choose.
- Status: "Works now. Your clips go up for everyone."

#### 15. Post at least every 6 months
- Only if you need it. Google deletes keys that are not used for 6 months.
- Google emails you 30 days before. Pressing **Connect again** keeps them alive.

#### 16. Only if you post over 100 a day
- Only if you need it. Most people never post that many.
- For more, press **Open Google's ask-for-more form** (YouTube's **Audit and Quota Extension Form**). You do not need it to start.

### If YouTube says something went wrong

| You see | Do this |
|---|---|
| "You pressed cancel. Press Connect YouTube to try again." | Press **Connect YouTube**. |
| "That took too long. Press Connect YouTube again." | Press **Connect YouTube** again. You have 10 minutes each time. |
| "The key does not work. Copy the Client ID and secret again (step 11)." | Do step 11 and step 12 again. |
| "The return address does not match. Copy it again in step 11." | Do step 11 again with the **Copy** button. |
| "A permission box was not ticked. Connect again and tick every box." | Press **Connect YouTube** and tick every box. |
| "This Google account has no YouTube channel. Make one first (step 1)." | Do step 1, then connect again. |
| "YouTube did not answer. Try again in a few minutes." | Wait, then press **Connect YouTube**. |

---
