import type { Words } from "./en.js";

/** tafs cloud's words in Hindi: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const hi: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read.
  ai_consent_title: "आपका डेटा और AI",
  ai_consent_lines: ["tafs, Coach और आपके taf के लिए Anthropic के Claude AI का उपयोग करता है।","Anthropic, या हमारे सबप्रोसेसर पेज पर मौजूद क्लाउड प्रदाताओं में से कोई एक, इसे हमारे लिए चलाता है। वह पेज बताता है कि कौन, और कहाँ।","Coach और आपके taf AI एजेंट हैं: वे जो लिखते हैं वह AI से बनता है और गलत हो सकता है। कोई taf आपकी कंपनी के बाहर जो संदेश भेजता है, उसमें लिखा होता है कि उसे एक AI एजेंट ने लिखा है।","इसे क्या भेजा जाता है: जो आप Coach और अपने taf को लिखते हैं, जो फ़ाइलें आप अटैच करते हैं, काम के दौरान आपके कनेक्ट किए गए ऐप taf को जो लौटाते हैं, और ऐप में Coach की मदद के दौरान आपकी स्क्रीन पर जो होता है।","क्या कभी नहीं भेजा जाता: वे पासवर्ड और कुंजियाँ जो आपके कनेक्ट किए गए ऐप इस्तेमाल करते हैं, या आपका फ़िंगरप्रिंट।","जो भी कंपनी इसे चलाती है, वह भेजी गई चीज़ों को जवाब देने के लिए इस्तेमाल करती है और 30 दिनों के अंदर हटा देती है, जब तक कि उन्हें उस कंपनी के उपयोग नियमों के उल्लंघन के रूप में चिह्नित न किया जाए या कानून उन्हें रखने की माँग न करे।","आपकी अनुमति तक कुछ भी नहीं भेजा जाता। आप खाता में अनुमति वापस ले सकते हैं।"],
  ai_consent_now_anthropic: "अभी: खुद Anthropic, संयुक्त राज्य अमेरिका और दूसरे देशों में।",
  ai_consent_now_bedrock: "अभी: Amazon Web Services, EU में।",
  ai_consent_now_vertex: "अभी: Google Cloud, EU में, जो दुरुपयोग की जाँच के लिए इसे Anthropic के साथ साझा कर सकता है।",
  ai_consent_now_foundry: "अभी: Microsoft Azure, EU में, और Anthropic इसे प्रोसेस करता है।",
  ai_consent_allow: "अनुमति दें",
  ai_consent_not_now: "अभी नहीं",
  ai_consent_withdraw: "रद्द करें",
  ai_consent_given: "AI का उपयोग: अनुमति है",
  ai_consent_needed: "पहले AI के उपयोग की अनुमति दें: Coach और आपके taf को जवाब देने के लिए इसकी ज़रूरत है।",
  ai_consent_paused_no_one: "थमा हुआ: अभी तक किसी ने इस taf के रन के लिए AI के उपयोग की अनुमति नहीं दी है। जैसे ही taf का प्रबंधन करने वाला कोई व्यक्ति खाता में अनुमति देगा, यह फिर चलेगा।",
  ai_consent_paused_not_given: "थमा हुआ: इस taf के रन के लिए AI के उपयोग की अनुमति वापस ले ली गई। जैसे ही दोबारा अनुमति दी जाएगी, या taf का प्रबंधन करने वाला कोई व्यक्ति इसे सँभाल लेगा, यह फिर चलेगा।",
  ai_consent_paused_left: "थमा हुआ: जिस व्यक्ति की AI सहमति इसके रन इस्तेमाल करते थे, वह अब खाते में नहीं है। जैसे ही taf का प्रबंधन करने वाला कोई व्यक्ति इसे सँभाल लेगा, यह फिर चलेगा।",
};
