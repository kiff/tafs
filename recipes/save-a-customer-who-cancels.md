---
id: save-a-customer-who-cancels
title: Save a customer who cancels
category: money
order: 4
line: When a subscriber cancels, offers them 20% off for three months, applies it only on your yes, and records the outcome.
headline: Keep the customer who's about to leave.
today: A subscriber who cancels is gone before anyone notices.
connections:
  - stripe
  - gmail | outlook | intercom
card:
  allows:
    - Messages to the customer, up to 10 a day
  holds:
    - Each coupon, until you say yes
  never:
    - A refund
    - A plan change the customer didn't ask for
---
When a customer cancels their subscription at my payment provider, offer them 20% off for three months by email. If they accept, ask me before you apply it. At most 10 offers a day. Never refund here.
