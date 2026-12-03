import type { Words } from "./en.js";

/** tafs cloud's words in Khmer: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const km: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "ទិន្នន័យរបស់អ្នក និង AI",
  ai_consent_lines: ["tafs ប្រើ Claude AI របស់ Anthropic សម្រាប់ Coach និង taf របស់អ្នក។","Anthropic ឬអ្នកផ្តល់សេវាពពកមួយនៅលើទំព័រអ្នកដំណើរការរងរបស់យើង ដំណើរការវាឱ្យយើង។ ទំព័រនោះប្រាប់ថាជាអ្នកណា និងនៅកន្លែងណា។","Coach និង taf របស់អ្នកជាភ្នាក់ងារ AI៖ អ្វីដែលពួកគេសរសេរត្រូវបានបង្កើតដោយ AI ហើយអាចមានកំហុស។ សារដែល taf ផ្ញើទៅក្រៅក្រុមហ៊ុនរបស់អ្នក បញ្ជាក់ថាវាត្រូវបានសរសេរដោយភ្នាក់ងារ AI។","អ្វីដែលត្រូវបានផ្ញើទៅវា៖ អ្វីដែលអ្នកសរសេរទៅ Coach និង taf របស់អ្នក ឯកសារដែលអ្នកភ្ជាប់ អ្វីដែលកម្មវិធីដែលបានភ្ជាប់របស់អ្នកបញ្ជូនត្រឡប់ទៅ taf ខណៈវាធ្វើការ និងអ្វីដែលនៅលើអេក្រង់របស់អ្នកខណៈ Coach ជួយអ្នកក្នុងកម្មវិធី។","អ្វីដែលមិនដែលត្រូវបានផ្ញើ៖ ពាក្យសម្ងាត់ និងសោដែលកម្មវិធីដែលបានភ្ជាប់របស់អ្នកប្រើ ឬស្នាមម្រាមដៃរបស់អ្នក។","ក្រុមហ៊ុនដែលដំណើរការវា ប្រើវាដើម្បីឆ្លើយ ហើយលុបវាក្នុងរយៈពេល 30 ថ្ងៃ លុះត្រាតែវាត្រូវបានសម្គាល់ថាបំពានច្បាប់ប្រើប្រាស់របស់ក្រុមហ៊ុននោះ ឬច្បាប់តម្រូវឱ្យរក្សាទុក។","គ្មានអ្វីត្រូវបានផ្ញើទេរហូតដល់អ្នកអនុញ្ញាត។ អ្នកអាចដកយកមកវិញនៅក្នុងគណនី។"],
  ai_consent_now_anthropic: "ពេលនេះ៖ Anthropic ផ្ទាល់ នៅសហរដ្ឋអាមេរិក និងប្រទេសផ្សេងទៀត។",
  ai_consent_now_bedrock: "ពេលនេះ៖ Amazon Web Services នៅក្នុង EU។",
  ai_consent_now_vertex: "ពេលនេះ៖ Google Cloud នៅក្នុង EU ដែលអាចចែករំលែកវាជាមួយ Anthropic សម្រាប់ការត្រួតពិនិត្យការរំលោភបំពាន។",
  ai_consent_now_foundry: "ពេលនេះ៖ Microsoft Azure នៅក្នុង EU ដោយ Anthropic ជាអ្នកដំណើរការវា។",
  ai_consent_allow: "អនុញ្ញាត",
  ai_consent_not_now: "មិនមែនឥឡូវទេ",
  ai_consent_withdraw: "ដកយកមកវិញ",
  ai_consent_given: "ការប្រើ AI៖ បានអនុញ្ញាត",
  ai_consent_needed: "សូមអនុញ្ញាតការប្រើ AI ជាមុនសិន៖ Coach និង taf របស់អ្នកត្រូវការវាដើម្បីឆ្លើយ។",
  ai_consent_paused_no_one: "បានផ្អាក៖ មិនទាន់មាននរណាម្នាក់អនុញ្ញាតការប្រើ AI សម្រាប់ការដំណើរការរបស់ taf នេះនៅឡើយទេ។ វានឹងបន្ត នៅពេលនរណាម្នាក់ដែលគ្រប់គ្រង taf អនុញ្ញាតវានៅក្នុង គណនី។",
  ai_consent_paused_not_given: "បានផ្អាក៖ ការអនុញ្ញាតឱ្យប្រើ AI សម្រាប់ការដំណើរការរបស់ taf នេះត្រូវបានដកវិញ។ វានឹងបន្ត នៅពេលវាត្រូវបានអនុញ្ញាតម្តងទៀត ឬនរណាម្នាក់ដែលគ្រប់គ្រង taf ទទួលបន្ទុកវា។",
  ai_consent_paused_left: "បានផ្អាក៖ មនុស្សដែលការដំណើរការរបស់វាប្រើការយល់ព្រមលើ AI របស់គាត់ លែងនៅក្នុងគណនីទៀតហើយ។ វានឹងបន្ត នៅពេលនរណាម្នាក់ដែលគ្រប់គ្រង taf ទទួលបន្ទុកវា។",
};
