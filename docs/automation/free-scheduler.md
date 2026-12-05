# Optional: exact 10-minute timing with a free scheduler

**You don't need this.** Timed messages already run by themselves: whenever anyone opens the website (a visitor, or you opening admin), the site checks what is due, at most every 10 minutes. This guide is only for exact timing even when nobody opens the site, for example the 8 AM summary arriving at 8 AM sharp on a quiet day.

Timed messages are lead follow-ups, quote reminders, payment reminders, weekly progress, the 8 AM summary and after-handover messages. They are sent by a job at `/api/cron/tick`. Something has to call that address every 10 minutes. These steps use **cron-job.org**, which is free.

Quiet hours are handled by the site itself (no messages 9 PM–8 AM by default), so the scheduler can run all day.

## 1. Make a secret key

Run this in PowerShell on your computer. It prints a long random key; copy it.

```powershell
$b = New-Object byte[] 36; [Security.Cryptography.RNGCryptoServiceProvider]::Create().GetBytes($b); [Convert]::ToBase64String($b) -replace '[+/=]',''
```

Keep it private. Don't paste it into chats, the code or GitHub.

## 2. Add the key to your hosting

In Cloudflare, open **Workers & Pages → vinod-constructions → Settings → Variables and Secrets → Add**, choose type **Secret**, and add:

- Name: `AUTOMATION_CRON_KEY`
- Value: the key from step 1 (at least 32 characters)

## 3. Create the job on cron-job.org

1. Sign up at cron-job.org (free) and choose **Create cronjob**.
2. **Title:** Vinod automations.
3. **URL:** the address you open your website with, followed by `/api/cron/tick`, for example `https://<your-site>/api/cron/tick`. The Automations tab shows this address on its "Quote links" card.
4. **Schedule:** every 10 minutes.
5. Open the **Advanced** section:
   - **Request method:** `POST`
   - **Headers:** add one header. Key `Authorization`, value `Bearer ` followed by your key (one space after *Bearer*).
   - **Timeout:** the longest it allows.
6. Turn on **failure notifications** so you get an email if it stops working, then **Create**.

## 4. Check it

- On cron-job.org, use **Test run** or wait 10 minutes and open the job's history.
  - **200:** working. The reply looks like `{"queued":0,"expired":0,"sent":0,"simulated":0}`.
  - **401:** the key in the header doesn't match the secret in Cloudflare. Check for missing `Bearer ` or extra spaces.
  - **500:** the `AUTOMATION_CRON_KEY` secret isn't there yet, or the site hasn't been republished since you added it.
- In the admin, open **Automations**. The card "Every-10-minute job" turns green once the key is set.

Messages still only go out when the main switch in Automations is on. Until WhatsApp is connected, they appear in the log as "test".
