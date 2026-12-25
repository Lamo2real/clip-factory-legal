## Instagram

About 25 minutes · Free · Steps checked on 19 Nov 2026. Uses Meta's Instagram API with Facebook Login.

Instagram and Facebook each get **their own** Meta app. Some steps look the same twice. That is on purpose: it keeps
the two from getting in each other's way.

| # | Step | Part |
|---|---|---|
| 1 | Make Instagram a pro account | Get ready |
| 2 | Link Instagram to a Facebook Page | Get ready |
| 3 | Use a computer | Get ready |
| 4 | Business portfolio, if Meta asks (only if you need it) | Get ready |
| 5 | Become a Meta developer | Make your Instagram key |
| 6 | Create the app | Make your Instagram key |
| 7 | Fill in Basic settings | Make your Instagram key |
| 8 | Make the Instagram login setup | Make your Instagram key |
| 9 | Double-check the return address (only if you need it) | Make your Instagram key |
| 10 | Paste the 3 values | Make your Instagram key |
| 11 | Connect Instagram | Connect |
| 12 | Make the app Live | Go public |
| 13 | Post one test clip | Go public |

### Part 1: Get ready

#### 1. Make Instagram a pro account
- On your phone, open Instagram. Tap your picture, then the three lines.
- **Account type and tools** › **Switch to professional account** › **Creator** or **Business**.

#### 2. Link Instagram to a Facebook Page
- In the Instagram app, press **Edit profile**, then **Page** (under Public business information).
- Pick your Facebook Page, or press **Create a Facebook Page**.
- No Page yet? Make one first in the [Facebook setup, step 1](#1-have-a-facebook-page).
- Facebook shows a banner asking you to confirm who runs the Page? Do it now. Instagram will not post until you do.
- If you see no **Page** line in Edit profile: on Facebook, open your Page, then **Settings**, then **Linked
  accounts**, then **Instagram**. Press **Connect account**.
- If you see **Manage connection** on Facebook (on your Page, after **Edit profile**): your Instagram is already
  linked. Check the Instagram name, close it, and press **I did this**. Never press **Disconnect**.
- If **Manage connection** shows the wrong Instagram: press **Disconnect**, then **Connect account** and log in to
  your clip Instagram.
- "People who help manage your Page" on that sheet: leave those choices as they are. They only matter if other
  people help run the Page.

#### 3. Use a computer
- The developer websites work best on a computer. Use the same browser for every step.
- Log in to facebook.com with the Facebook account that will own the app.
- Wrong account? Log out first.

#### 4. Business portfolio, if Meta asks
- Skip this now. Come back only if Meta asks for a business portfolio.
- business.facebook.com › **Create a business portfolio**: a name, your name and email.
- **Settings** › **Accounts** › **Instagram accounts** › **Add**, and log in. Already in a portfolio? Use it.

### Part 2: Make your Instagram key

#### 5. Become a Meta developer
- Done this for Facebook? Press **I did this**.
- **Open Meta for Developers**, **Next**, then type the code from your phone or email.
- Asked who you are? **Creator**. You should see **My Apps**.

#### 6. Create the app
- Skip **App Review**. You don't need it for your own account.
- Press **Open My Apps**, then **Create app**. App name: paste it. Add your email. **Next**.
- Use case: **Manage messaging & content on Instagram**. **Next**.
- Pick your portfolio, or skip it. **Next**, then **Go to dashboard**.

#### 7. Fill in Basic settings
- Open **App settings**, then **Basic**.
- Paste **App domains**, **Privacy Policy URL**, **Terms of Service URL** and **Data deletion instructions URL** into
  the boxes with the same names.
- Pick a **Category**. **App icon**: press **Download the icon** and upload it.
- Asked for a **Data Protection Officer**? Type your name and email.
- Press **Save changes**. Meta needs all of this to make the app Live.

#### 8. Make the Instagram login setup
- **Use cases** › **Customize** next to Instagram › **API setup with Facebook login**.
- Press **Create new configuration** (under Facebook Login for Business › Configurations).
- **User access token**, the longest expiry. Assets: your Page and Instagram account.
- **Edit permissions**. Tick instagram_basic, **instagram_manage_insights** (not ticked by itself),
  instagram_content_publish, pages_show_list, pages_read_engagement.
- Press **Use this configuration**. Paste the Redirect URL. Press **Save**.
- instagram_manage_messages: leave it ticked. Page in a business portfolio? Also tick ads_management and ads_read.

#### 9. Double-check the return address
- Only if you need it.
- If you see **Facebook Login for Business**, then **Settings**: put the Redirect URI in **Valid OAuth Redirect URIs**.
- Turn **Enforce HTTPS** on. Press **Save changes**.
- No such page? Skip this step.

#### 10. Paste the 3 values
- Open **App settings**, then **Basic**.
- Paste the **App ID** and the **App secret** (press **Show**; Facebook may ask your password).
- Paste the **Configuration ID** from **Configurations**. The whole **Login URL** works too.
- Press **Save keys**.

### Part 3: Connect

#### 11. Connect Instagram
- Press the big **Connect Instagram** button.
- Log in with the same Facebook account. Pick your portfolio if asked, then your Instagram. Confirm.
- Several accounts? Pick the right one in Clip Factory.
- Your Instagram is not in the list? It is still personal (step 1), not linked to a Page (step 2), or in another
  portfolio (step 4).

### Part 4: Go public

#### 12. Make the app Live
- Until the app is Live, only you can see your Reels.
- In the left menu, press **Publish**. Check the list. Press **Go live** at the bottom right.
- No **Publish** in the menu? Turn the **App Mode** switch to **Live**.
- Press **I did this** when the top bar says **Live**.
- If you see **App Review** or **Advanced access**: you do not need it for your own account. Skip it. Press **Go
  live**. Meta still says no? It lists what is missing. Go back to step 7.
- Status before this step: "Works now, but only you can see your Instagram Reels until the app is Live."

#### 13. Post one test clip
- Everyone can see this test clip.
- Open **Review**, pick one clip, tap **Upload**. Wait a few minutes and look on Instagram.
- Numbers can take 2 days.
- Facebook asks who runs the Page? Do it, or Instagram will not post.

### If Instagram says something went wrong

| You see | Do this |
|---|---|
| "You pressed cancel. Press Connect Instagram to try again." | Press **Connect Instagram**. |
| "That took too long. Press Connect Instagram again." | Press **Connect Instagram** again. |
| "The key does not work. Copy the App ID, App secret and Configuration ID again (step 10)." | Do step 10 again. |
| "The return address does not match. Copy it again in step 8." | Do step 8 again with the **Copy** button. |
| "A permission box was not ticked. Connect again and tick every box." | Do step 8, then connect again. |
| "Instagram did not show a pro account. Do steps 1 and 2, then connect again." | Do steps 1 and 2, then connect again. |
| "Instagram did not answer. Try again in a few minutes." | Wait, then press **Connect Instagram**. |

---
