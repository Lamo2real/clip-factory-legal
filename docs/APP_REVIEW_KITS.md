# App review kits (for the owner)

Clip Factory shares one developer app per platform (yours). Until a platform approves that app for everyone, only
people you list by hand can finish **Connect** (or, for TikTok, only people using their own Mac). These kits make the
three reviews quick: the exact text to paste per permission, a screencast script, and short numbered steps. Only you
can submit them (they need your logins and, for Meta, business documents). Track each one in the app at
**Settings › People › Let anyone connect** (To do, Sent, Approved).
[CONTRACTS §110](CONTRACTS.md#110-self-serve-invited-people-connect-and-post-without-the-owner-owner-request-2026-12-17).

**Before any of them.**

- Use the live app address (the CloudFront one) wherever a form asks for a website. The privacy page is
  `/legal/privacy.html`, the terms are `/legal/terms.html`, and the data-deletion instructions are
  `/legal/privacy.html#delete`. The same pages are public on GitHub Pages at the repo root (`privacy.html`, `terms.html`).
- Make a **review login**: add a test person in Settings › People with a mailbox you control, sign in once, and give
  the reviewers that email only if the platform asks (never your own login). Pause the person afterwards.
- Screencasts: 1 to 3 minutes, English, 1080p, no sound needed (add captions if you can). Record the real app, not
  the mock. Show each permission being used on screen. Demo videos made from the mock app (for the shape only) are
  in your scratch folder, not in this repo.
- Never say the app is "for me only" any more: it is for you and the creators you invite, each posting to their own accounts.

## Meta (Instagram and Facebook)

Needs: **App Review** for each permission below, then **Business Verification** (your business's documents), then
switch the app from Development to **Live**. Until then only people under **App roles › Testers** can connect.

Steps:

1. developers.facebook.com › your app › **App settings › Basic**: set the privacy policy URL, terms URL and data
   deletion instructions URL (above), an app icon, the category **Business and pages** and your contact email.
2. **Business Verification**: Meta Business Settings › Security center › **Start verification**. Give your legal
   name, address and a document. This is yours alone and takes days.
3. **App Review › Permissions and features**: for each permission below press **Request advanced access**, paste the
   text, and attach the screencast.
4. Answer the **Data handling** questions: data is kept in AWS in Europe, each person's apart, deleted on request.
5. When every permission says Approved, set **App mode** to **Live**. Then mark **Meta** Approved in the app.

Paste per permission ("How will your app use this?"). Every answer starts: "Clip Factory lets a creator turn their
long videos into short clips and post the ones they approve to their own account."

| Permission | Paste |
|---|---|
| `instagram_basic` | Shows which Instagram professional account the creator connected (username and picture) so they know where clips will go. |
| `instagram_content_publish` | Publishes a clip the creator reviewed and approved to their own Instagram account as a Reel, when they press Upload or switch auto-posting on. Nothing is posted without their approval. |
| `instagram_manage_insights` | Shows the creator how their own posted Reels did (views, likes, comments) on the Numbers page, so they can learn which clips work. |
| `pages_show_list` | Lists the Facebook Pages the creator manages, so they can choose the Page their linked Instagram account and clips belong to. |
| `pages_read_engagement` | Reads the connected Page's and linked Instagram account's basic profile, needed to find the Instagram account and show the Page's name. |
| `pages_manage_posts` | Publishes a clip the creator approved to their own Facebook Page as a video or Reel. Nothing is posted without their approval. |
| `pages_manage_engagement` | Reads comments on the creator's own posted clips so they can see the replies on the Numbers page. The app does not reply or delete. |
| `read_insights` | Shows how the creator's own Page posts did (views, reactions). |
| `business_management` | Needed to read the Pages the creator manages through a Business portfolio, so they can pick the right Page. |

Screencast script (one video, reuse it for every permission, with on-screen captions naming each permission as it is used):

1. Show the sign-in, then **Settings › Posting › Set up posting**. Tap **Connect Instagram**. Meta's own dialog
   appears: show the permissions and press Continue. (Captions: `instagram_basic`, `pages_show_list`.)
2. Back in the app, show the connected name and picture, then repeat for **Facebook** and pick a Page.
3. On **Home** paste a video link and press **Make clips**. Open **Review**, watch a clip and press **Use my settings**
   then **Upload** to Instagram and Facebook. (Captions: `instagram_content_publish`, `pages_manage_posts`.)
4. Open the posted Reel on Instagram and the post on the Page to show it is live.
5. Open **Numbers** and show views and comments. (Captions: `instagram_manage_insights`, `read_insights`,
   `pages_manage_engagement`, `pages_read_engagement`.)
6. Open **Settings › Posting › Set up posting** and press **Disconnect** to show the creator can remove access.

Meta's deauthorize callback is already per person in the app; for **Data deletion** paste the instructions URL.
If Meta asks for a callback URL instead, tell me, and it needs a small route.

## Google and YouTube

Google's app is already in **production**, so no tester list is needed. Unverified apps are capped at about 100
people and show a "Google has not verified this app" screen they click past. **Verification** removes both. The
restricted-style scopes need a demo video; `youtube.upload` is sensitive, so Google asks for the video plus a
domain check.

Steps:

1. console.cloud.google.com › your project › **APIs & Services › OAuth consent screen › Branding**: app name, logo,
   home page (the live app address), privacy policy and terms links (above), authorized domain (the app's domain).
2. **Search Console**: add the app's domain and verify it (a DNS record, or the HTML file option). The owner of the
   domain is you.
3. **Data access**: confirm the three scopes below and paste each justification.
4. Press **Prepare for verification** (or **Verify**), add a link to the screencast (an unlisted YouTube video),
   and submit. Answer Google's replies by email.
5. Also open **YouTube API Services › Quota and audit** and request an **audit** if you need more than the default
   10,000 units a day (an upload costs about 1,600).
6. When it says Verified, mark **Google** Approved in the app.

| Scope | Paste |
|---|---|
| `youtube.upload` | Uploads a clip the creator reviewed and approved to their own YouTube channel as a Short, when they press Upload or switch auto-posting on. |
| `youtube.readonly` | Reads the creator's own channel name and picture, and the status of videos Clip Factory uploaded, to show which channel is connected and whether a post went live. |
| `yt-analytics.readonly` | Shows the creator how their own uploaded clips did (views, watch time) on the Numbers page. |

Optional, only if you ever ask people for money reading: `yt-analytics-monetary.readonly` ("shows the creator the
revenue YouTube reports for their own channel, only after they press Allow money reading").

Screencast script (Google needs the full consent screen shown, with the URL bar visible):

1. Open the app's address, show the sign-in, then **Settings › Posting › Set up posting**.
2. Tap **Connect YouTube**. Show Google's consent screen in full, with the app name and each permission, and the
   address bar with the client id. Press Allow.
3. Show the connected channel name and picture. (`youtube.readonly`)
4. Make clips from a link on **Home**, open **Review**, press **Upload** to YouTube, then open the video on
   YouTube Studio. (`youtube.upload`)
5. Open **Numbers** and show views for the clip. (`yt-analytics.readonly`)
6. Press **Disconnect**, then show Google's own `myaccount.google.com/permissions` page with the app listed.

## TikTok (Content Posting API)

App review for the shared app has been pending since 21 Nov 2026. It is for **Login Kit**, **Content Posting API**
(`video.publish`) and the scopes `user.info.basic` and `video.list`, then the **Direct Post audit**. Until both pass
posts from the API are private and only sandbox users can connect. **People you invite do not need to wait**: they
post from their own Mac through the helper, which uses their own TikTok login.

Steps:

1. developers.tiktok.com › your app › **Basic information**: icon, description, the live address, privacy and terms
   URLs (above), and the platform **Web**.
2. **Products**: Login Kit and Content Posting API (Direct Post on). **Scopes**: `user.info.basic`, `video.publish`,
   `video.list`. Paste the reason for each (below).
3. Add the demo video and press **Submit for review** (the app's TikTok setup page has the same steps and
   the exact answers: [SETUP_POSTING.md](SETUP_POSTING.md#tiktok)).
4. When App review says Live, apply for the **Direct Post audit** with the answers in SETUP_POSTING (they now say
   invited creators, each posting to their own account).
5. Mark **TikTok** Approved in the app. Then the Mac helper stays as the fallback only.

| Scope | Paste |
|---|---|
| `user.info.basic` | Shows the creator's TikTok name and picture so they know which account clips go to. |
| `video.publish` | Posts a clip the creator reviewed and approved to their own TikTok account using Direct Post. The creator picks who can see it, and Comments, Duet and Stitch start off, per TikTok's Content Sharing Guidelines. Nothing posts without their approval. |
| `video.list` | Shows the creator how their own posted clips did (views, likes). |

Screencast script (TikTok wants the exact Post to TikTok screen):

1. Sign in, then **Connect TikTok**. Show TikTok's own consent screen and press Authorize.
2. Make a clip, open **Review**, and press **Upload** on TikTok. Show the **Post to TikTok** sheet: the creator's
   name and picture, **Who can see this** with no default, Comments, Duet and Stitch off, the commercial content
   switch, the Music Usage Confirmation, and the caption box.
3. Pick a privacy level, press **Upload**, and show the status moving to Posted. Open TikTok to show the post.
4. Open **Numbers** to show views (`video.list`). Press **Disconnect**.

## X

X has no app review. It only needs the **Pay per use** plan on your developer app, which charges per post, and the
one shared balance is yours. Each invited person connects their own X account and posts to it, and each post spends
your credits. There is no per-person cap yet: set the app's spend limit in the X developer console, and keep a
reminder to look at the balance. Nothing else to paste or record.

1. console.x.com › your app › **Billing**: check the balance and set the spend limit.
2. Tell people to connect X only if they want it (it is the one place that costs you money per post).

## After a review is approved

1. Set its word to **Approved** in **Settings › People › Let anyone connect**.
2. Remove the matching tester entries you added by hand; they are no longer needed.
3. Open the live app as a test person and run Connect once for that platform to be sure.
