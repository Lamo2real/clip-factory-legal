## 109. Many users: the owner adds people (owner request, 2026-12-17)

The owner offers the app to other people.

The owner: "I want you to implement multi-tenancy, so I can offer this product to any other new user, but I need to
add them myself ... I can do full CRUD on the user ... they're going to log in with the email, and they're going to
get a password on their email, and that email is going to be more pleasant to look at ... Even an 8-year-old should be
able to navigate it and be able to log in by just clicking the link that they get on email."

* **M1. Who is who.** The owner is the one person named by the item `TENANT` / `OWNER` (seeded by Terraform from the
  pool's first user, hidden in the plan log; no email is in code, in the repo or in a Cognito group). Everyone else is
  a member. A member has `USER#{sub}` / `PROFILE` `{role, status, jobLimit, features, createdAt}`. Name and email live
  only in Cognito. Only the owner sees the People page; only the owner may call `/v1/users*`.
* **M2. What a member gets.** Clip Factory's own pages: jobs, clips, review, posting to their own accounts, skills,
  settings, Ask. Not Clips Funded, Money, Content Rewards, Get paid, follow keys or the developer app keys: those stay
  the owner's (`features` holds a switch for each, all off).
* **M3. Separate accounts.** A member's platform tokens live under their own secret names; their clips post only to
  accounts they connected. The same-account check (§17) runs per person: one platform account belongs to one person
  (`ACCTOWNER`), and a second person connecting it is refused with one plain sentence.
* **M4. Money.** Every member's jobs cost the owner's AWS money, so each member has a monthly job limit the owner sets
  (default 20). Past it, a new job is refused with a calm sentence; the owner is never blocked. The People page shows
  "7 of 20 jobs" per person, and a member sees their own count.
* **M5. The invite email.** Sent by Cognito (no domain to verify) with the custom message in
  `api/src/clipfactory_api/invite_email/`: Bottle Green card, a big Vermilion button "Open Clip Factory", the secret
  code in large type, the plain link under it and "This works for 7 days". The button opens
  `{app}/welcome#e={email}&c={code}`. Email and code ride in the URL fragment (after `#`), which never reaches a
  server or a log; the page reads them and clears the address at once. Nothing personal is ever in a query string.
  Cognito sends the message as HTML only, so every fact is also real text (the greeting, the code, the raw link).
  If the custom message ever fails, Cognito sends the pool's own plain invite, which stays in Terraform.
* **M6. First sign-in.** `/welcome` is public. One big button signs in with the code, then asks for a password of
  their own with a live checklist and a "Make one for me" button, then a celebration and Home.
* **M7. People page.** Settings › People (owner only): one card per person, one word of status (Invited, Active,
  Paused), "Add person" as the one main button (name, email, jobs per month, Send invite), and an edit sheet: rename,
  job limit, send the invite again or a new password, pause or resume, delete. Email can't be edited (delete and add
  again). Delete asks once, names the person and says it can't be undone: their clips, accounts and settings are gone
  for good; the sign-in, the data, the files, the vectors and their secrets are removed (resumable, safe to run twice).
  The owner can't pause, delete or edit themselves here.
* **M8. Limits.** At most 20 invites a day (Cognito's own mail allows about 50 a day in all). A paused person is
  signed out at once and refused for up to 15 minutes more by the API itself.
* **M9. Not done.** Clips Funded for members (the secret path would collide: needs its own path first); money and
  Content Rewards for members; SES with a real From address (needs the owner to verify a domain; better later).
