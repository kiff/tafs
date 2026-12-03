import type { Words } from "./en.js";

/** tafs cloud's words in Georgian: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const ka: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "თქვენი მონაცემები და AI",
  ai_consent_lines: ["tafs იყენებს Anthropic-ის Claude AI-ს Coach-ისა და თქვენი taf-ებისთვის.","მას ჩვენთვის Anthropic ან ჩვენს ქვედამმუშავებლების გვერდზე ჩამოთვლილი ღრუბლოვანი პროვაიდერებიდან ერთ-ერთი მართავს. იმ გვერდზე წერია, რომელი და სად.","Coach და თქვენი taf-ები არიან AI აგენტები: რასაც წერენ, AI-ით გენერირდება და შეიძლება არასწორი იყოს. შეტყობინება, რომელსაც taf თქვენი კომპანიის გარეთ აგზავნის, ამბობს, რომ დაწერილია AI აგენტის მიერ.","რა იგზავნება: რასაც Coach-სა და თქვენს taf-ებს წერთ, ფაილები, რომლებსაც ურთავთ, რასაც თქვენი დაკავშირებული აპები taf-ს უბრუნებენ, სანამ ის მუშაობს, და რაც თქვენს ეკრანზეა, სანამ Coach აპში გეხმარებათ.","რა არასოდეს იგზავნება: პაროლები და გასაღებები, რომლებსაც თქვენი დაკავშირებული აპები იყენებენ, ან თქვენი თითის ანაბეჭდი.","კომპანია, რომელიც მას მართავს, იყენებს მას პასუხისთვის და შლის 30 დღის განმავლობაში, თუ ის არ არის მონიშნული მისი გამოყენების წესების დარღვევად ან კანონი არ მოითხოვს მის შენახვას.","არაფერი იგზავნება, სანამ ნებას არ დართავთ. თანხმობის გაუქმება შეგიძლიათ ანგარიშში."],
  ai_consent_now_anthropic: "ამჟამად: თავად Anthropic, შეერთებულ შტატებსა და სხვა ქვეყნებში.",
  ai_consent_now_bedrock: "ამჟამად: Amazon Web Services, ევროკავშირში.",
  ai_consent_now_vertex: "ამჟამად: Google Cloud, ევროკავშირში, რომელმაც შეიძლება ბოროტად გამოყენების შესამოწმებლად ის Anthropic-ს გაუზიაროს.",
  ai_consent_now_foundry: "ამჟამად: Microsoft Azure, ევროკავშირში, მონაცემებს კი Anthropic ამუშავებს.",
  ai_consent_allow: "დაუშვით",
  ai_consent_not_now: "ახლა არა",
  ai_consent_withdraw: "გააუქმეთ",
  ai_consent_given: "AI-ის გამოყენება: დაშვებულია",
  ai_consent_needed: "ჯერ დაუშვით AI-ის გამოყენება: Coach-სა და თქვენს tafs-ს ის პასუხის გასაცემად სჭირდებათ.",
  ai_consent_paused_no_one: "დაპაუზებულია: ამ taf-ის გაშვებებისთვის AI-ის გამოყენება ჯერ არავის დაუშვია. გაგრძელდება, როგორც კი tafs-ის მმართველი ვინმე ანგარიშში დაუშვებს.",
  ai_consent_paused_not_given: "დაპაუზებულია: ამ taf-ის გაშვებებისთვის AI-ის გამოყენების ნებართვა გაუქმდა. გაგრძელდება, როგორც კი ისევ დაიშვება, ან მას tafs-ის მმართველი ვინმე აიღებს.",
  ai_consent_paused_left: "დაპაუზებულია: ადამიანი, რომლის AI-ის თანხმობასაც მისი გაშვებები იყენებდა, აღარ არის ანგარიშზე. გაგრძელდება, როგორც კი მას tafs-ის მმართველი ვინმე აიღებს.",
};
