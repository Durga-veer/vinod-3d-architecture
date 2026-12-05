# WhatsApp message templates to submit to Meta

Create each one in Meta Business Manager → WhatsApp Manager → Message templates. Use exactly this **name**, **category** and **language: English**. The body text must match character for character (the app fills in {{1}}, {{2}}, …). Meta asks for an example value for each variable; use the descriptions below.

## lead_welcome
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = project type

```
Hello {{1}}, thank you for contacting Vinod Constructions about your {{2}} project. We will get back to you shortly. To help us prepare, could you share your plot location and size?
```

## lead_followup
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = project type

```
Hello {{1}}, following up on your {{2}} enquiry with Vinod Constructions. Would you like a free site visit or a call? Just reply here.
```

## preliminary_estimate
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = estimate number, {{3}} = project type, {{4}} = amount, {{5}} = link

```
Hello {{1}}, here is your preliminary estimate {{2}} for your {{3}} project: {{4}}. It is indicative; the final quotation follows a free site visit. View it here: {{5}}
```

## quote_ready
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = quote number, {{3}} = total, {{4}} = link

```
Hello {{1}}, your quotation {{2}} from Vinod Constructions is ready. Total: {{3}}. You can view, download and accept it here: {{4}}
```

## quote_reminder
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = quote number, {{3}} = link

```
Hello {{1}}, a reminder about quotation {{2}} from Vinod Constructions. You can view it here: {{3}}. Reply here with any questions.
```

## quote_expiring
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = quote number, {{3}} = valid until, {{4}} = link

```
Hello {{1}}, quotation {{2}} is valid until {{3}}. View or accept it here: {{4}}
```

## payment_upcoming
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = instalment, {{3}} = amount, {{4}} = project, {{5}} = due date, {{6}} = link

```
Hello {{1}}, the instalment "{{2}}" of {{3}} for {{4}} is due on {{5}}. Details: {{6}}
```

## payment_overdue
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = instalment, {{3}} = amount, {{4}} = project, {{5}} = due date, {{6}} = link

```
Hello {{1}}, a gentle reminder that the instalment "{{2}}" of {{3}} for {{4}} was due on {{5}}. Please share the payment reference once done. Details: {{6}}
```

## payment_received
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = amount, {{3}} = instalment, {{4}} = project

```
Hello {{1}}, we have received {{2}} for "{{3}}" ({{4}}). Thank you!
```

## progress_update
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = project, {{3}} = this week's summary, {{4}} = link

```
Hello {{1}}, this week at {{2}}: {{3}} See the photos and details: {{4}}
```

## milestone_done
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = milestone, {{3}} = project, {{4}} = link

```
Hello {{1}}, good news: {{2}} is complete at {{3}}. See the photos: {{4}}
```

## owner_daily
- Category: UTILITY
- Variables: {{1}} = new leads, {{2}} = hot leads, {{3}} = quotes viewed, {{4}} = payments due, {{5}} = sites behind, {{6}} = chats waiting, {{7}} = link

```
Good morning. Today: {{1}} new leads, {{2}} hot leads, {{3}} quotes viewed, {{4}} payments due or overdue, {{5}} sites behind plan, {{6}} chats need you. Open: {{7}}
```

## owner_alert
- Category: UTILITY
- Variables: {{1}} = who, {{2}} = message, {{3}} = link

```
{{1}} needs you on WhatsApp: "{{2}}". Open: {{3}}
```

## review_request
- Category: MARKETING
- Variables: {{1}} = name, {{2}} = review link

```
Hello {{1}}, congratulations on your new home! If you are happy with our work, a Google review would mean a lot to us: {{2}}
```

## referral_offer
- Category: MARKETING
- Variables: {{1}} = name, {{2}} = project

```
Hello {{1}}, we hope you are enjoying {{2}}. If a friend or relative is planning to build, we would be grateful for an introduction. Just reply here.
```

## warranty_checkin
- Category: UTILITY
- Variables: {{1}} = name, {{2}} = time since handover, {{3}} = project

```
Hello {{1}}, it has been {{2}} since the handover of {{3}}. Is everything in order? Reply here if anything needs attention; it is covered under your warranty.
```


