import type { Words } from "./en.js";

/** tafs cloud's words in Bengali: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const bn: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read.
  ai_consent_title: "আপনার ডেটা ও AI",
  ai_consent_lines: ["tafs, Coach ও আপনার tafs-এর জন্য Anthropic-এর Claude AI ব্যবহার করে।","Anthropic, অথবা আমাদের সাবপ্রসেসর পৃষ্ঠায় থাকা ক্লাউড প্রদানকারীদের একটি, আমাদের জন্য এটি চালায়। সেই পৃষ্ঠায় লেখা আছে কোনটি এবং কোথায়।","Coach ও আপনার tafs হলো AI এজেন্ট: তারা যা লেখে তা AI তৈরি করে এবং তা ভুল হতে পারে। কোনো taf আপনার কোম্পানির বাইরে যে বার্তা পাঠায়, তাতে বলা থাকে যে এটি একটি AI এজেন্ট লিখেছে।","এতে যা পাঠানো হয়: আপনি Coach ও আপনার tafs-কে যা লেখেন, আপনার সংযুক্ত করা ফাইল, কাজ চলার সময় আপনার সংযুক্ত অ্যাপগুলো taf-কে যা ফেরত দেয়, এবং অ্যাপে Coach আপনাকে সাহায্য করার সময় আপনার স্ক্রিনে যা থাকে।","যা কখনও পাঠানো হয় না: আপনার সংযুক্ত অ্যাপগুলো যে পাসওয়ার্ড ও কী ব্যবহার করে, অথবা আপনার আঙুলের ছাপ।","যে কোম্পানিই এটি চালাক, উত্তর দিতে পাঠানো জিনিসগুলো ব্যবহার করে এবং ৩০ দিনের মধ্যে মুছে ফেলে, যদি না সেগুলো সেই কোম্পানির ব্যবহারের নিয়ম ভঙ্গ হিসেবে চিহ্নিত হয় বা আইন সেগুলো রেখে দিতে বলে।","আপনি অনুমতি না দেওয়া পর্যন্ত কিছুই পাঠানো হয় না। আপনি অ্যাকাউন্টে অনুমতি প্রত্যাহার করতে পারেন।"],
  ai_consent_now_anthropic: "এখন: Anthropic নিজেই, মার্কিন যুক্তরাষ্ট্র ও অন্যান্য দেশে।",
  ai_consent_now_bedrock: "এখন: Amazon Web Services, EU-তে।",
  ai_consent_now_vertex: "এখন: Google Cloud, EU-তে, যা অপব্যবহার যাচাইয়ের জন্য এগুলো Anthropic-এর সঙ্গে শেয়ার করতে পারে।",
  ai_consent_now_foundry: "এখন: Microsoft Azure, EU-তে, Anthropic এগুলো প্রক্রিয়া করে।",
  ai_consent_allow: "অনুমতি দিন",
  ai_consent_not_now: "এখন নয়",
  ai_consent_withdraw: "প্রত্যাহার করুন",
  ai_consent_given: "AI ব্যবহার: অনুমোদিত",
  ai_consent_needed: "আগে AI ব্যবহারের অনুমতি দিন: উত্তর দিতে Coach ও আপনার tafs-এর এটি দরকার।",
  ai_consent_paused_no_one: "বিরতিতে আছে: এই taf-এর রানগুলোর জন্য এখনও কেউ AI ব্যবহারের অনুমতি দেয়নি। tafs পরিচালনা করেন এমন কেউ অ্যাকাউন্টে অনুমতি দিলেই এটি চলবে।",
  ai_consent_paused_not_given: "বিরতিতে আছে: এই taf-এর রানগুলোর জন্য AI ব্যবহারের অনুমতি প্রত্যাহার করা হয়েছে। আবার অনুমতি দেওয়া হলে, অথবা tafs পরিচালনা করেন এমন কেউ এর দায়িত্ব নিলে এটি চলবে।",
  ai_consent_paused_left: "বিরতিতে আছে: যাঁর AI সম্মতি এর রানগুলো ব্যবহার করত, তিনি আর অ্যাকাউন্টে নেই। tafs পরিচালনা করেন এমন কেউ এর দায়িত্ব নিলে এটি চলবে।",
};
