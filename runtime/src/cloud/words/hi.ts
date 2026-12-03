import type { Words } from "./en.js";

/** tafs cloud's words in Hindi: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const hi: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "आपका डेटा और AI",
  ai_consent_lines: ["tafs, Coach और आपके tafs के लिए Anthropic के Claude AI का उपयोग करता है।", "इसे हमारे लिए Anthropic या हमारे सबप्रोसेसर पेज पर दिए क्लाउड प्रदाताओं में से कोई एक चलाता है। वह पेज बताता है कि कौन और कहाँ।", "Coach और आपके tafs AI एजेंट हैं: वे जो लिखते हैं वह AI से बना होता है और गलत हो सकता है। taf आपकी कंपनी के बाहर जो संदेश भेजता है, उसमें बताया जाता है कि उसे एक AI एजेंट ने लिखा है।", "उसे क्या भेजा जाता है: आप Coach और अपने tafs को जो लिखते हैं, आपकी जोड़ी फ़ाइलें, काम करते समय आपके जुड़े ऐप्स taf को जो लौटाते हैं, और ऐप में Coach आपकी मदद करते समय आपकी स्क्रीन पर क्या है, और उन वेबसाइटों की तस्वीरें जो कोई taf या Coach आपके लिए खोलता है।", "जो कभी नहीं भेजा जाता: आपके जुड़े ऐप्स और वेबसाइटों के उपयोग किए पासवर्ड, कोड और कुंजियाँ, कार्ड नंबर और सुरक्षा कोड, या आपका फ़िंगरप्रिंट। तस्वीर में ये फ़ील्ड ढके होते हैं, वरना तस्वीर नहीं ली जाती, और भुगतान लेने वाले पेज की तस्वीर कभी नहीं ली जाती।", "इसे चलाने वाली कंपनी इसका उपयोग जवाब देने के लिए करती है और इसे 30 दिनों के भीतर मिटा देती है, जब तक कि इसे उस कंपनी के उपयोग नियमों के उल्लंघन के रूप में चिह्नित न किया जाए या कानून इसे रखने को न कहे।", "आपके अनुमति देने तक कुछ नहीं भेजा जाता। आप खाता में वापस ले सकते हैं।"],
  // The lines a yes at version 2 agreed to, shown to whoever gave it until they answer version 3.
  ai_consent_lines_v2: ["tafs, Coach और आपके tafs के लिए Anthropic के Claude AI का उपयोग करता है।","इसे हमारे लिए Anthropic या हमारे सबप्रोसेसर पेज पर दिए क्लाउड प्रदाताओं में से कोई एक चलाता है। वह पेज बताता है कि कौन और कहाँ।","Coach और आपके tafs AI एजेंट हैं: वे जो लिखते हैं वह AI से बना होता है और गलत हो सकता है। taf आपकी कंपनी के बाहर जो संदेश भेजता है, उसमें बताया जाता है कि उसे एक AI एजेंट ने लिखा है।","उसे क्या भेजा जाता है: आप Coach और अपने tafs को जो लिखते हैं, आपकी जोड़ी फ़ाइलें, काम करते समय आपके जुड़े ऐप्स taf को जो लौटाते हैं, और ऐप में Coach आपकी मदद करते समय आपकी स्क्रीन पर क्या है।","जो कभी नहीं भेजा जाता: आपके जुड़े ऐप्स के उपयोग किए पासवर्ड और कुंजियाँ, या आपका फ़िंगरप्रिंट।","इसे चलाने वाली कंपनी इसका उपयोग जवाब देने के लिए करती है और इसे 30 दिनों के भीतर मिटा देती है, जब तक कि इसे उस कंपनी के उपयोग नियमों के उल्लंघन के रूप में चिह्नित न किया जाए या कानून इसे रखने को न कहे।","आपके अनुमति देने तक कुछ नहीं भेजा जाता। आप खाता में वापस ले सकते हैं।"],
  // Shown once to whoever gave a yes at version 2, with Allow and Not now: Not now keeps their yes at 2.
  ai_consent_whats_new: "नया: tafs AI को वेबसाइटों की तस्वीरें भेज सकता है, ताकि वह पेज को आपकी तरह देख सके। अगर आप ‘अभी नहीं’ चुनते हैं, तो आपके tafs उनके बिना काम करते रहेंगे।",
  ai_consent_now_anthropic: "अभी: खुद Anthropic, संयुक्त राज्य अमेरिका और दूसरे देशों में।",
  ai_consent_now_bedrock: "अभी: Amazon Web Services, EU में।",
  ai_consent_now_vertex: "अभी: Google Cloud, EU में, जो दुरुपयोग की जाँच के लिए इसे Anthropic के साथ साझा कर सकता है।",
  ai_consent_now_foundry: "अभी: Microsoft Azure, EU में, और Anthropic इसे प्रोसेस करता है।",
  ai_consent_allow: "अनुमति दें",
  ai_consent_not_now: "अभी नहीं",
  ai_consent_withdraw: "वापस लें",
  ai_consent_given: "AI का उपयोग: अनुमति है",
  approval_look_not_consented: "यह कनेक्शन AI को वेबसाइटों की तस्वीरें भेजेगा, और आपके खाते ने इसकी अनुमति नहीं दी है। खाता › आपका डेटा और AI में इसकी अनुमति दें, फिर दोबारा स्वीकृत करें।",
  ai_consent_needed: "पहले AI के उपयोग की अनुमति दें: Coach और आपके taf को जवाब देने के लिए इसकी ज़रूरत है।",
  ai_consent_paused_no_one: "थमा हुआ: अभी तक किसी ने इस taf के रन के लिए AI के उपयोग की अनुमति नहीं दी है। जैसे ही taf का प्रबंधन करने वाला कोई व्यक्ति खाता में अनुमति देगा, यह फिर चलेगा।",
  ai_consent_paused_not_given: "थमा हुआ: इस taf के रन के लिए AI के उपयोग की अनुमति वापस ले ली गई। जैसे ही दोबारा अनुमति दी जाएगी, या taf का प्रबंधन करने वाला कोई व्यक्ति इसे सँभाल लेगा, यह फिर चलेगा।",
  ai_consent_paused_left: "थमा हुआ: जिस व्यक्ति की AI सहमति इसके रन इस्तेमाल करते थे, वह अब खाते में नहीं है। जैसे ही taf का प्रबंधन करने वाला कोई व्यक्ति इसे सँभाल लेगा, यह फिर चलेगा।",
};
