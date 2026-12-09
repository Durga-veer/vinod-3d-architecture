# Turn on the free Google AI (about 2 minutes)

The site's AI uses Google's free Gemini AI: the WhatsApp replies, supervisor voice notes, post captions, the website assistant and the admin writing helpers. It needs one free key.

## 1. Get the key from Google
1. Open **aistudio.google.com** and sign in with any Google (Gmail) account.
2. Click **Get API key**, then **Create API key**.
3. Copy the key (a long code starting with `AIza`).

No card or payment is needed for the free tier.

## 2. Put it in Cloudflare
In Cloudflare, open **Workers & Pages → vinod-constructions → Settings → Variables and Secrets → Add**, choose type **Secret**, and add:
- **Name:** `GEMINI_API_KEY`
- **Value:** the key you copied

## 3. Check it
Open your admin, go to **Automations**. The card **Free AI (Google)** turns green.

## Good to know
- **Free limit:** Google's free tier allows a limited number of AI requests per day, which is plenty for one builder's chats and posts. If it runs out on a busy day, nothing breaks: chats go to you, supervisor notes are saved as typed, and the AI comes back the next day.
- **Privacy:** on the free tier Google may use what is sent to its AI to improve its products. Don't put anything very private into the admin AI helpers.
- **Model:** the site uses Google's latest Flash model and moves to another free model by itself if one is retired or its free limit is used up. To pick a model yourself, add a secret `GEMINI_MODEL` with its name.
