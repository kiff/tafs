import type { Words } from "./en.js";

/** tafs cloud's words in Bengali: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const bn: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "আপনার ডেটা ও AI",
  ai_consent_lines: ["tafs Coach ও আপনার taf-এর জন্য Anthropic-এর Claude AI ব্যবহার করে।", "Anthropic, অথবা আমাদের সাবপ্রসেসর পেজে থাকা কোনো ক্লাউড প্রোভাইডার, এটি আমাদের জন্য চালায়। কোনটি এবং কোথায়, সেটি ওই পেজে লেখা আছে।", "Coach ও আপনার taf হলো AI এজেন্ট: তারা যা লেখে তা AI দিয়ে তৈরি এবং ভুল হতে পারে। একটি taf আপনার কোম্পানির বাইরে যে বার্তা পাঠায় তা জানায় যে একটি AI এজেন্ট লিখেছে।", "এতে কী পাঠানো হয়: আপনি Coach ও আপনার taf-কে যা লেখেন, যে ফাইল সংযুক্ত করেন, আপনার সংযুক্ত অ্যাপ কাজ চলাকালীন taf-কে যা ফেরত দেয়, এবং Coach অ্যাপে আপনাকে সাহায্য করার সময় আপনার স্ক্রিনে যা থাকে, এবং কোনো taf বা Coach আপনার জন্য যে ওয়েবসাইট খোলে তার ছবি।", "কী কখনো পাঠানো হয় না: আপনার সংযুক্ত অ্যাপ ও ওয়েবসাইট যে পাসওয়ার্ড, কোড ও কী ব্যবহার করে, কার্ড নম্বর ও নিরাপত্তা কোড, বা আপনার আঙুলের ছাপ। ছবিতে এই ঘরগুলো ঢাকা থাকে, নইলে ছবি তোলা হয় না, আর যে পেজে টাকা নেওয়া হয় তার ছবি কখনো তোলা হয় না।", "যে কোম্পানি এটি চালায় সেটি উত্তর দিতে এটি ব্যবহার করে এবং 30 দিনের মধ্যে মুছে ফেলে, যদি না এটিকে সেই কোম্পানির ব্যবহারের নিয়ম ভাঙা হিসেবে চিহ্নিত করা হয় বা আইন তা রাখতে বলে।", "আপনি অনুমতি না দেওয়া পর্যন্ত কিছু পাঠানো হয় না। অ্যাকাউন্টে আপনি প্রত্যাহার করতে পারেন।"],
  // The lines a yes at version 2 agreed to, shown to whoever gave it until they answer version 3.
  ai_consent_lines_v2: ["tafs Coach ও আপনার taf-এর জন্য Anthropic-এর Claude AI ব্যবহার করে।","Anthropic, অথবা আমাদের সাবপ্রসেসর পেজে থাকা কোনো ক্লাউড প্রোভাইডার, এটি আমাদের জন্য চালায়। কোনটি এবং কোথায়, সেটি ওই পেজে লেখা আছে।","Coach ও আপনার taf হলো AI এজেন্ট: তারা যা লেখে তা AI দিয়ে তৈরি এবং ভুল হতে পারে। একটি taf আপনার কোম্পানির বাইরে যে বার্তা পাঠায় তা জানায় যে একটি AI এজেন্ট লিখেছে।","এতে কী পাঠানো হয়: আপনি Coach ও আপনার taf-কে যা লেখেন, যে ফাইল সংযুক্ত করেন, আপনার সংযুক্ত অ্যাপ কাজ চলাকালীন taf-কে যা ফেরত দেয়, এবং Coach অ্যাপে আপনাকে সাহায্য করার সময় আপনার স্ক্রিনে যা থাকে।","কী কখনো পাঠানো হয় না: আপনার সংযুক্ত অ্যাপ যে পাসওয়ার্ড ও কী ব্যবহার করে, বা আপনার আঙুলের ছাপ।","যে কোম্পানি এটি চালায় সেটি উত্তর দিতে এটি ব্যবহার করে এবং 30 দিনের মধ্যে মুছে ফেলে, যদি না এটিকে সেই কোম্পানির ব্যবহারের নিয়ম ভাঙা হিসেবে চিহ্নিত করা হয় বা আইন তা রাখতে বলে।","আপনি অনুমতি না দেওয়া পর্যন্ত কিছু পাঠানো হয় না। অ্যাকাউন্টে আপনি প্রত্যাহার করতে পারেন।"],
  // Shown once to whoever gave a yes at version 2, with Allow and Not now: Not now keeps their yes at 2.
  ai_consent_whats_new: "নতুন: tafs AI-কে ওয়েবসাইটের ছবি পাঠাতে পারে, যাতে সে আপনার মতো করে পেজটি দেখে। ‘এখন নয়’ বেছে নিলে আপনার taf ছবি ছাড়াই কাজ চালিয়ে যাবে।",
  ai_consent_now_anthropic: "এখন: Anthropic নিজেই, মার্কিন যুক্তরাষ্ট্র ও অন্যান্য দেশে।",
  ai_consent_now_bedrock: "এখন: Amazon Web Services, EU-তে।",
  ai_consent_now_vertex: "এখন: Google Cloud, EU-তে, যা অপব্যবহার যাচাইয়ের জন্য এগুলো Anthropic-এর সঙ্গে শেয়ার করতে পারে।",
  ai_consent_now_foundry: "এখন: Microsoft Azure, EU-তে, Anthropic এগুলো প্রক্রিয়া করে।",
  ai_consent_allow: "অনুমতি দিন",
  ai_consent_not_now: "এখন নয়",
  ai_consent_withdraw: "প্রত্যাহার করুন",
  ai_consent_given: "AI ব্যবহার: অনুমোদিত",
  approval_look_not_consented: "এই সংযোগ AI-কে ওয়েবসাইটের ছবি পাঠাবে, আর আপনার অ্যাকাউন্ট তা অনুমতি দেয়নি। অ্যাকাউন্ট › আপনার ডেটা ও AI-তে অনুমতি দিন, তারপর আবার অনুমোদন করুন।",
  ai_consent_needed: "আগে AI ব্যবহারের অনুমতি দিন: উত্তর দিতে Coach ও আপনার tafs-এর এটি দরকার।",
  ai_consent_paused_no_one: "বিরতিতে আছে: এই taf-এর রানগুলোর জন্য এখনও কেউ AI ব্যবহারের অনুমতি দেয়নি। tafs পরিচালনা করেন এমন কেউ অ্যাকাউন্টে অনুমতি দিলেই এটি চলবে।",
  ai_consent_paused_not_given: "বিরতিতে আছে: এই taf-এর রানগুলোর জন্য AI ব্যবহারের অনুমতি প্রত্যাহার করা হয়েছে। আবার অনুমতি দেওয়া হলে, অথবা tafs পরিচালনা করেন এমন কেউ এর দায়িত্ব নিলে এটি চলবে।",
  ai_consent_paused_left: "বিরতিতে আছে: যাঁর AI সম্মতি এর রানগুলো ব্যবহার করত, তিনি আর অ্যাকাউন্টে নেই। tafs পরিচালনা করেন এমন কেউ এর দায়িত্ব নিলে এটি চলবে।",
};
